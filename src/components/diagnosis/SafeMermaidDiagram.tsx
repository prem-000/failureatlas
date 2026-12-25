'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy } from 'lucide-react';
import { sanitizeMermaid } from '@/lib/learning-sheet/mermaidSanitizer';

export interface SafeMermaidDiagramProps {
  code: string;
  title?: string;
  description?: string;
  className?: string;
}

const UNSAFE_DIRECTIVE_RE = /%%\{[\s\S]*?\}%%/g;
const INTERACTIVE_LINE_RE = /^\s*(?:click|href|callback)\b.*$/gim;
const UNSAFE_URI_CHECK_RE = /(?:javascript|vbscript|data)\s*:/i;
const UNSAFE_URI_REPLACE_RE = /(?:javascript|vbscript|data)\s*:/gi;
const BR_TAG_RE = /<br\s*\/?>/gi;
// Match real HTML/XML tags and comments without eating math "<=" / "<" comparisons across Mermaid "-->" arrows
const HTML_TAG_RE = /<!--[\s\S]*?-->|<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s+[^<>]*)?\/?>/g;

/**
 * Strips Mermaid directive overrides, interactive click/href directives,
 * unsafe URIs, and untrusted HTML tags before passing text to Mermaid.
 */
export function sanitizeMermaidSource(raw: string): {
  code: string;
  blockedConstructs: string[];
} {
  const blockedConstructs: string[] = [];
  if (!raw) return { code: '', blockedConstructs };

  let text = raw
    .replace(/\r\n?/g, '\n')
    .replace(/^```mermaid\s*/i, '')
    .replace(/^```\s*/, '')
    .replace(/```\s*$/, '')
    .trim();

  if (/%%\{[\s\S]*?\}%%/.test(text)) {
    blockedConstructs.push('init-directive');
    text = text.replace(UNSAFE_DIRECTIVE_RE, '');
  }

  if (/^\s*(?:click|href|callback)\b/im.test(text)) {
    blockedConstructs.push('interactive-link');
    text = text.replace(INTERACTIVE_LINE_RE, '');
  }

  if (UNSAFE_URI_CHECK_RE.test(text)) {
    blockedConstructs.push('unsafe-uri');
    text = text.replace(UNSAFE_URI_REPLACE_RE, '');
  }

  // Convert line-break tags to spaces inside plain SVG labels when htmlLabels is disabled
  text = text.replace(BR_TAG_RE, ' ');

  // Strip HTML tags iteratively to prevent nested-tag bypasses
  let prevText = '';
  while (prevText !== text) {
    prevText = text;
    if (HTML_TAG_RE.test(text)) {
      HTML_TAG_RE.lastIndex = 0;
      if (!blockedConstructs.includes('html-tag')) {
        blockedConstructs.push('html-tag');
      }
      text = text.replace(HTML_TAG_RE, '');
    }
    HTML_TAG_RE.lastIndex = 0;
  }

  const normalized = text
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0)
    .join('\n')
    .trim();

  return { code: normalized, blockedConstructs };
}

/**
 * Sanitizes Mermaid-rendered SVG output by stripping scripts, foreignObject HTML,
 * interactive anchor/link attributes, and inline event handlers.
 */
export function sanitizeRenderedMermaidSvg(rawSvg: string): string | null {
  if (!rawSvg || !rawSvg.trim()) return null;

  if (typeof DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(rawSvg, 'image/svg+xml');
      const parserError = doc.querySelector('parsererror');
      const root = doc.documentElement;

      if (parserError || !root || root.tagName.toLowerCase() !== 'svg') {
        return null;
      }

      // Remove dangerous embedded containers
      const blockedTags = ['script', 'foreignObject', 'iframe', 'object', 'embed', 'link', 'meta'];
      for (const tag of blockedTags) {
        doc.querySelectorAll(tag).forEach((node) => node.remove());
      }

      // Neutralize interactive anchor elements while keeping visible label children
      doc.querySelectorAll('a').forEach((anchor) => {
        const parent = anchor.parentNode;
        if (!parent) {
          anchor.remove();
          return;
        }
        const replacement = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
        while (anchor.firstChild) {
          replacement.appendChild(anchor.firstChild);
        }
        parent.replaceChild(replacement, anchor);
      });

      // Strip event handlers, link attributes, and unsafe CSS references across all nodes
      doc.querySelectorAll('*').forEach((el) => {
        const attrs = Array.from(el.attributes);
        for (const attr of attrs) {
          const name = attr.name.toLowerCase();
          const val = attr.value;
          if (
            name.startsWith('on') ||
            name === 'href' ||
            name === 'xlink:href' ||
            name === 'src' ||
            name === 'action' ||
            name === 'formaction' ||
            UNSAFE_URI_CHECK_RE.test(val)
          ) {
            el.removeAttribute(attr.name);
          }
        }
      });

      // Sanitize <style> blocks: allow local #id markers (e.g. arrowheads), block external/script URLs
      doc.querySelectorAll('style').forEach((styleEl) => {
        const css = styleEl.textContent || '';
        styleEl.textContent = css
          .replace(/@import[^;]*;/gi, '')
          .replace(/expression\s*\(/gi, '')
          .replace(/url\s*\(\s*(['"]?)(?!#)[^)]*\)/gi, 'none');
      });

      return new XMLSerializer().serializeToString(root);
    } catch {
      return null;
    }
  }

  // Deterministic regex fallback for non-DOM environments (SSR / Node tests)
  let cleaned = rawSvg.trim();
  if (!/^<svg[\s>]/i.test(cleaned) || /<parsererror/i.test(cleaned)) {
    return null;
  }
  cleaned = cleaned
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<(?:iframe|object|embed|link|meta)\b[^>]*>[\s\S]*?<\/(?:iframe|object|embed)>/gi, '')
    .replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_full, css: string) => {
      const safeCss = css
        .replace(/@import[^;]*;/gi, '')
        .replace(/expression\s*\(/gi, '')
        .replace(/url\s*\(\s*(['"]?)(?!#)[^)]*\)/gi, 'none');
      return `<style>${safeCss}</style>`;
    })
    .replace(/<a\b[^>]*>/gi, '<g>')
    .replace(/<\/a>/gi, '</g>')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+(?:xlink:)?href\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  return cleaned;
}

function cleanupStrayMermaidElements(elementId: string) {
  if (typeof document === 'undefined') return;
  for (const id of [elementId, `d${elementId}`]) {
    const stray = document.getElementById(id);
    if (stray && stray.parentNode) {
      stray.parentNode.removeChild(stray);
    }
  }
}

export const SafeMermaidDiagram: React.FC<SafeMermaidDiagramProps> = ({
  code,
  title,
  description,
  className = '',
}) => {
  const reactId = useId();
  const safeBaseId = `diag-mmd-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const renderSeqRef = useRef(0);
  const [svg, setSvg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    renderSeqRef.current += 1;
    const renderId = `${safeBaseId}-${renderSeqRef.current}`;

    async function renderDiagram() {
      const { code: initialSanitized } = sanitizeMermaidSource(code);
      if (!initialSanitized) {
        if (active) {
          setSvg(null);
          setErrorMsg('Empty diagram specification.');
          setLoading(false);
        }
        return;
      }

      setLoading(true);
      setErrorMsg(null);

      try {
        const { default: mermaid } = await import('mermaid');
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          suppressErrorRendering: true,
          htmlLabels: false,
          theme: 'dark',
          flowchart: {
            htmlLabels: false,
            useMaxWidth: true,
            wrappingWidth: 220,
          },
          sequence: {
            useMaxWidth: true,
          },
          themeVariables: {
            background: '#101014',
            primaryColor: '#1e1e26',
            primaryTextColor: '#f4f4f5',
            primaryBorderColor: '#3f3f46',
            lineColor: '#94a3b8',
            secondaryColor: '#18181b',
            tertiaryColor: '#141418',
            clusterBkg: '#15151b',
            clusterBorder: '#2e2e38',
            titleColor: '#e4e4e7',
            nodeTextColor: '#f4f4f5',
            edgeLabelBackground: '#101014',
            fontFamily: 'Inter, system-ui, sans-serif',
          },
        });

        let candidateCode = initialSanitized;
        let isValid = false;
        let lastErr: unknown = null;

        try {
          await mermaid.parse(candidateCode);
          isValid = true;
        } catch (err) {
          lastErr = err;
        }

        if (!isValid) {
          try {
            const repaired = sanitizeMermaidSource(sanitizeMermaid(initialSanitized)).code;
            if (repaired) {
              await mermaid.parse(repaired);
              candidateCode = repaired;
              isValid = true;
            }
          } catch (err2) {
            lastErr = err2;
          }
        }

        if (!isValid) {
          const message =
            lastErr instanceof Error && lastErr.message
              ? lastErr.message.split('\n')[0].slice(0, 140)
              : 'Mermaid syntax could not be parsed.';
          if (active) {
            setSvg(null);
            setErrorMsg(message);
            setLoading(false);
          }
          return;
        }

        const { svg: rawSvg } = await mermaid.render(renderId, candidateCode);
        const safeSvg = sanitizeRenderedMermaidSvg(rawSvg);

        if (!safeSvg) {
          if (active) {
            setSvg(null);
            setErrorMsg('Rendered diagram failed safety validation.');
            setLoading(false);
          }
          return;
        }

        if (active) {
          setSvg(safeSvg);
          setErrorMsg(null);
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          const message =
            err instanceof Error && err.message
              ? err.message.split('\n')[0].slice(0, 140)
              : 'Diagram could not be rendered.';
          setSvg(null);
          setErrorMsg(message);
          setLoading(false);
        }
      } finally {
        cleanupStrayMermaidElements(renderId);
      }
    }

    renderDiagram();
    return () => {
      active = false;
      cleanupStrayMermaidElements(renderId);
    };
  }, [code, safeBaseId]);

  const handleCopy = () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }).catch(() => {});
  };

  return (
    <div
      className={`my-2 w-full max-w-full min-w-0 rounded-xl border border-[#27272a] bg-[#101014] overflow-hidden ${className}`}
      data-testid="safe-mermaid-diagram"
    >
      <div className="px-3 py-2 bg-[#16161b] border-b border-[#222228] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-[#e4e4e7] truncate">
            {title || 'Mermaid Diagram'}
          </div>
          {description && (
            <div className="text-[10px] text-[#71717a] truncate">{description}</div>
          )}
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="compact inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1f1f26] hover:bg-[#27272f] border border-[#2e2e38] text-[10px] text-[#a1a1aa] hover:text-[#f4f4f5] cursor-pointer shrink-0 transition-colors"
          title="Copy Mermaid source"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>

      {loading ? (
        <div className="p-6 text-center text-xs text-[#71717a]">
          Rendering diagram...
        </div>
      ) : svg ? (
        <div
          className="p-3 overflow-x-auto w-full min-w-0 [&_svg]:block [&_svg]:mx-auto [&_svg]:max-w-full [&_svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <div className="p-3 flex flex-col gap-2" data-testid="mermaid-fallback">
          <div className="flex items-start gap-2 rounded-lg border border-amber-900/40 bg-amber-950/20 px-3 py-2 text-[11px] text-amber-200">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="font-semibold">Diagram preview unavailable</div>
              <div className="text-amber-300/80 break-words">
                {errorMsg || 'Invalid Mermaid diagram syntax. Showing source below.'}
              </div>
            </div>
          </div>
          <pre className="m-0 p-3 rounded-lg bg-[#0b0b0e] border border-[#222226] text-[11px] font-mono text-[#a1a1aa] overflow-x-auto whitespace-pre-wrap break-words">
            <code>{code}</code>
          </pre>
        </div>
      )}
    </div>
  );
};
