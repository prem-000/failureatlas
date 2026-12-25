/**
 * src/lib/search/playwright-extractor.ts
 *
 * Playwright Page Content Extractor & Validator.
 * Safely visits web pages, strips navigation menus, advertisements, headers,
 * footers, sidebars, cookie notices, and course promotions in BOTH Playwright
 * and HTTP fallback paths, deduplicates repeated lines, and verifies that the
 * extracted technical content actually supports the query before marking isVerified.
 */

import { isLowValueDirectoryUrl, isSafePublicUrl } from './web-search';
import {
  computeQuerySupportScore,
  detectAndSanitizePromptInjection,
} from '@/lib/rag/retrieval-algorithms';

export interface ExtractedFact {
  url: string;
  title: string;
  extractedText: string;
  sourceDomain: string;
  isExtracted: boolean;
  isVerified: boolean;
  supportScore: number;
  rejectionReason?: string;
}

const PROMO_AND_BOILERPLATE_PATTERNS: RegExp[] = [
  /\b(?:buy\s+course|enroll\s+now|upgrade\s+to\s+premium|unlock\s+pro|subscribe\s+now|start\s+free\s+trial)\b/i,
  /\b(?:accept\s+all\s+cookies|cookie\s+policy|privacy\s+policy|terms\s+of\s+service|all\s+rights\s+reserved)\b/i,
  /\b(?:sign\s+in\s+to\s+continue|create\s+an\s+account|follow\s+us\s+on|share\s+this\s+article)\b/i,
  /\b(?:skip\s+to\s+(?:main\s+)?content|table\s+of\s+contents|recommended\s+courses?|featured\s+bootcamp)\b/i,
];

/**
 * Strips navigation, headers, footers, ads, scripts, and course promotions from raw HTML,
 * deduplicates lines, and checks prompt injection.
 */
export function cleanExtractedHtmlToArticleText(html: string): string {
  if (!html) return '';

  // Remove entire boilerplate containers before stripping tags
  let stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, ' ')
    .replace(/<(?:nav|header|footer|aside)\b[^>]*>[\s\S]*?<\/(?:nav|header|footer|aside)>/gi, ' ')
    .replace(
      /<(?:div|section|ul)\b[^>]*(?:class|id)="[^"]*(?:nav|menu|sidebar|footer|header|breadcrumb|cookie|advert|promo|banner|course|signup|newsletter|comment)[^"]*"[^>]*>[\s\S]*?<\/(?:div|section|ul)>/gi,
      ' '
    );

  // Prefer <main> or <article> block if present and substantive
  const mainMatch = stripped.match(/<(?:article|main)\b[^>]*>([\s\S]*?)<\/(?:article|main)>/i);
  if (mainMatch && mainMatch[1] && mainMatch[1].replace(/<[^>]+>/g, '').trim().length > 120) {
    stripped = mainMatch[1];
  }

  // Convert block boundaries into newlines before stripping inline tags
  const withNewlines = stripped
    .replace(/<\/(?:p|li|h[1-6]|pre|div|section|blockquote|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"');

  // Filter out short menu fragments, promo banners, and duplicate lines
  const seenLines = new Set<string>();
  const cleanLines: string[] = [];
  for (const rawLine of withNewlines.split('\n')) {
    const line = rawLine.replace(/\s+/g, ' ').trim();
    if (line.length < 30) continue;
    if (PROMO_AND_BOILERPLATE_PATTERNS.some((p) => p.test(line))) continue;
    const norm = line.toLowerCase();
    if (seenLines.has(norm)) continue;
    seenLines.add(norm);
    cleanLines.push(line);
  }

  return cleanLines.join('\n').trim();
}

export class PlaywrightExtractor {
  private timeoutMs: number;
  private maxChars: number;

  constructor(timeoutMs: number = 8000, maxChars: number = 2500) {
    this.timeoutMs = timeoutMs;
    this.maxChars = maxChars;
  }

  /**
   * Safely extracts clean text from a target URL and validates that it supports the query.
   * Never marks a page isVerified=true merely because Playwright/HTTP succeeded.
   */
  public async extractPageContent(
    url: string,
    fallbackTitle?: string,
    queryHint?: string
  ): Promise<ExtractedFact> {
    const domain = this.getDomain(url);
    if (!isSafePublicUrl(url) || isLowValueDirectoryUrl(url)) {
      return {
        url,
        title: fallbackTitle || url,
        extractedText: '',
        sourceDomain: domain,
        isExtracted: false,
        isVerified: false,
        supportScore: 0,
        rejectionReason: 'Unsafe or non-article directory URL rejected',
      };
    }

    let rawExtracted = '';

    // Try Playwright headless chromium first
    try {
      const browserResult = await this.extractWithPlaywright(url);
      if (browserResult && browserResult.length > 60) {
        rawExtracted = browserResult;
      }
    } catch (browserErr) {
      console.warn(`[PlaywrightExtractor] Browser extract failed for ${url}, trying HTTP fetch:`, browserErr);
    }

    // Fallback: HTTP fetch with structural HTML boilerplate removal
    if (!rawExtracted) {
      try {
        rawExtracted = await this.extractWithHttp(url);
      } catch (httpErr) {
        console.warn(`[PlaywrightExtractor] HTTP extract fallback failed for ${url}:`, httpErr);
        return {
          url,
          title: fallbackTitle || domain,
          extractedText: '',
          sourceDomain: domain,
          isExtracted: false,
          isVerified: false,
          supportScore: 0,
          rejectionReason: 'Failed to retrieve page content',
        };
      }
    }

    const bounded = this.filterExtractedText(rawExtracted).slice(0, this.maxChars);
    const san = detectAndSanitizePromptInjection(bounded);
    if (san.injectionDetected) {
      return {
        url,
        title: fallbackTitle || domain,
        extractedText: '',
        sourceDomain: domain,
        isExtracted: false,
        isVerified: false,
        supportScore: 0,
        rejectionReason: 'Prompt injection detected in extracted web document',
      };
    }

    const isExtracted = san.clean.length >= 60;
    let isVerified = false;
    let supportScore = 0;
    let rejectionReason: string | undefined;

    if (isExtracted) {
      if (queryHint && queryHint.trim()) {
        const support = computeQuerySupportScore(queryHint, `${fallbackTitle || ''} ${san.clean}`);
        supportScore = support.score;
        isVerified = support.supportsQuery;
        if (!isVerified) {
          rejectionReason = `Extracted content does not support query "${queryHint}"`;
        }
      } else {
        // Without a queryHint, verify substantive non-boilerplate technical content exists
        isVerified = san.clean.length >= 100;
        supportScore = isVerified ? 0.6 : 0.1;
      }
    } else {
      rejectionReason = 'Insufficient substantive technical text after removing navigation/ads/boilerplate';
    }

    return {
      url,
      title: fallbackTitle || domain,
      extractedText: san.clean,
      sourceDomain: domain,
      isExtracted,
      isVerified,
      supportScore,
      rejectionReason,
    };
  }

  private async extractWithPlaywright(url: string): Promise<string> {
    const { chromium } = await import('@playwright/test');

    const browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
    });

    const context = await browser.newContext({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    });

    await context.route('**/*.{png,jpg,jpeg,gif,svg,webp,css,woff,woff2,ttf,eot,mp4,mp3}', (route) =>
      route.abort()
    );

    const page = await context.newPage();
    page.setDefaultTimeout(this.timeoutMs);

    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: this.timeoutMs });

      await page.evaluate(() => {
        const removeSelectors = [
          'nav',
          'header',
          'footer',
          'aside',
          'script',
          'style',
          'noscript',
          'iframe',
          'svg',
          '.advertisement',
          '.ad',
          '.ads',
          '.cookie-banner',
          '#cookie-notice',
          '.menu',
          '.sidebar',
          '.breadcrumb',
          '.toc',
          '[class*="promo"]',
          '[class*="course"]',
          '[class*="banner"]',
          '[class*="newsletter"]',
        ];
        for (const sel of removeSelectors) {
          document.querySelectorAll(sel).forEach((el) => el.remove());
        }
      });

      const extracted = await page.evaluate(() => {
        const article = document.querySelector('article, main, #content, .content, .post-content');
        const target = article || document.body;
        if (!target) return '';

        const textNodes = Array.from(target.querySelectorAll('h1, h2, h3, p, li, pre, code'))
          .map((el) => (el.textContent || '').trim())
          .filter((t) => t.length > 25);

        return textNodes.join('\n');
      });

      return extracted;
    } finally {
      await context.close().catch(() => {});
      await browser.close().catch(() => {});
    }
  }

  private async extractWithHttp(url: string): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Accept: 'text/html,text/plain',
        },
        signal: controller.signal,
      });

      if (!res.ok) return '';
      const html = await res.text();
      return cleanExtractedHtmlToArticleText(html);
    } finally {
      clearTimeout(timeout);
    }
  }

  private filterExtractedText(raw: string): string {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const line of raw.split('\n')) {
      const clean = line.replace(/\s+/g, ' ').trim();
      if (clean.length < 25) continue;
      if (PROMO_AND_BOILERPLATE_PATTERNS.some((p) => p.test(clean))) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
    }
    return out.join(' ').trim();
  }

  private getDomain(url: string): string {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return 'external';
    }
  }
}

export const defaultPlaywrightExtractor = new PlaywrightExtractor();
