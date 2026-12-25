/**
 * src/lib/diagnosis/problem-resolver.ts
 *
 * Reliable Problem Entity Resolution Engine for Praxis (Phase 1 Section 4.5).
 * Identifies target problems deterministically (never relying solely on vector similarity) using:
 * 1. Platform-specific problem ID (#322, LC 322, leetcode 11, problem 2)
 * 2. Canonical problem slug (coin-change, add-two-numbers, container-with-most-water)
 * 3. Normalized & exact title matching
 * 4. Controlled fuzzy matching (Levenshtein + token overlap) with ambiguity detection
 * 5. Conversation context anaphora resolution ("that problem", "it", "this problem")
 *
 * Enforces strict separation between student-attempted problems (SubmissionEvent owned by userId)
 * and external/reference problem catalogs.
 */

import { prisma } from '@/lib/db/prisma';
import type { SubmissionEvent as PrismaSubmissionEvent, Problem } from '@prisma/client';
import { recordDbQuery } from './telemetry';

export interface ResolvedProblemEntity {
  id: string;
  slug: string;
  title: string;
  difficulty: string;
  topics: string[];
  url: string | null;
  leetcodeId?: number;
  source: 'student_history' | 'problem_table' | 'leetcode_catalog' | 'external_dataset' | 'canonical_reference';
}

export interface ProblemResolutionResult {
  targetProblem: ResolvedProblemEntity | null;
  targetProblemConfidence: number; // 0.0 to 1.0
  matchMethod: 'platform_id' | 'exact_slug' | 'exact_title' | 'fuzzy_title' | 'conversation_context' | 'none';
  problemMentioned: boolean;
  mentionIntent: 'submission_or_problem' | 'conceptual' | 'none';
  userHasAttempted: boolean;
  ownership: 'student_attempted' | 'external_unattempted' | 'none';
  isAmbiguous: boolean;
  ambiguousCandidates: Array<{ slug: string; title: string; score: number }>;
  attempts: (PrismaSubmissionEvent & { problem: Problem })[];
  attemptCount: number;
  acceptedCount: number;
  failedCount: number;
  latestAttempt: (PrismaSubmissionEvent & { problem: Problem }) | null;
  latestFailedAttempt: (PrismaSubmissionEvent & { problem: Problem }) | null;
  latestAcceptedAttempt: (PrismaSubmissionEvent & { problem: Problem }) | null;
}

interface CatalogEntry {
  id: string;
  slug: string;
  title: string;
  cleanTitle: string;
  normalizedTitle: string;
  problemNumber?: number;
  difficulty: string;
  topics: string[];
  url: string | null;
  source: ResolvedProblemEntity['source'];
}

// Well-known reference DSA problems so unattempted problem detection works even when
// a problem hasn't been submitted by any user in the local problems table yet.
const CANONICAL_REFERENCE_PROBLEMS: Array<{
  leetcodeId: number;
  slug: string;
  title: string;
  difficulty: string;
  topics: string[];
}> = [
  { leetcodeId: 1, slug: 'two-sum', title: 'Two Sum', difficulty: 'Easy', topics: ['Array', 'Hash Table'] },
  { leetcodeId: 2, slug: 'add-two-numbers', title: 'Add Two Numbers', difficulty: 'Medium', topics: ['Linked List', 'Math', 'Recursion'] },
  { leetcodeId: 3, slug: 'longest-substring-without-repeating-characters', title: 'Longest Substring Without Repeating Characters', difficulty: 'Medium', topics: ['Hash Table', 'String', 'Sliding Window'] },
  { leetcodeId: 11, slug: 'container-with-most-water', title: 'Container With Most Water', difficulty: 'Medium', topics: ['Array', 'Two Pointers', 'Greedy'] },
  { leetcodeId: 20, slug: 'valid-parentheses', title: 'Valid Parentheses', difficulty: 'Easy', topics: ['String', 'Stack'] },
  { leetcodeId: 33, slug: 'search-in-rotated-sorted-array', title: 'Search in Rotated Sorted Array', difficulty: 'Medium', topics: ['Array', 'Binary Search'] },
  { leetcodeId: 42, slug: 'trapping-rain-water', title: 'Trapping Rain Water', difficulty: 'Hard', topics: ['Array', 'Two Pointers', 'Dynamic Programming', 'Stack'] },
  { leetcodeId: 53, slug: 'maximum-subarray', title: 'Maximum Subarray', difficulty: 'Medium', topics: ['Array', 'Divide and Conquer', 'Dynamic Programming'] },
  { leetcodeId: 56, slug: 'merge-intervals', title: 'Merge Intervals', difficulty: 'Medium', topics: ['Array', 'Sorting'] },
  { leetcodeId: 70, slug: 'climbing-stairs', title: 'Climbing Stairs', difficulty: 'Easy', topics: ['Math', 'Dynamic Programming', 'Memoization'] },
  { leetcodeId: 76, slug: 'minimum-window-substring', title: 'Minimum Window Substring', difficulty: 'Hard', topics: ['Hash Table', 'String', 'Sliding Window'] },
  { leetcodeId: 102, slug: 'binary-tree-level-order-traversal', title: 'Binary Tree Level Order Traversal', difficulty: 'Medium', topics: ['Tree', 'Breadth-First Search', 'Binary Tree'] },
  { leetcodeId: 121, slug: 'best-time-to-buy-and-sell-stock', title: 'Best Time to Buy and Sell Stock', difficulty: 'Easy', topics: ['Array', 'Dynamic Programming'] },
  { leetcodeId: 127, slug: 'word-ladder', title: 'Word Ladder', difficulty: 'Hard', topics: ['Hash Table', 'String', 'Breadth-First Search'] },
  { leetcodeId: 200, slug: 'number-of-islands', title: 'Number of Islands', difficulty: 'Medium', topics: ['Array', 'Depth-First Search', 'Breadth-First Search', 'Union Find'] },
  { leetcodeId: 206, slug: 'reverse-linked-list', title: 'Reverse Linked List', difficulty: 'Easy', topics: ['Linked List', 'Recursion'] },
  { leetcodeId: 207, slug: 'course-schedule', title: 'Course Schedule', difficulty: 'Medium', topics: ['Depth-First Search', 'Breadth-First Search', 'Graph', 'Topological Sort'] },
  { leetcodeId: 215, slug: 'kth-largest-element-in-an-array', title: 'Kth Largest Element in an Array', difficulty: 'Medium', topics: ['Array', 'Divide and Conquer', 'Sorting', 'Heap (Priority Queue)', 'Quickselect'] },
  { leetcodeId: 242, slug: 'valid-anagram', title: 'Valid Anagram', difficulty: 'Easy', topics: ['Hash Table', 'String', 'Sorting'] },
  { leetcodeId: 322, slug: 'coin-change', title: 'Coin Change', difficulty: 'Medium', topics: ['Array', 'Dynamic Programming', 'Breadth-First Search'] },
  { leetcodeId: 704, slug: 'binary-search', title: 'Binary Search', difficulty: 'Easy', topics: ['Array', 'Binary Search'] },
];

// Titles that double as standard algorithmic concepts (must distinguish "Explain binary search" vs "Why did I fail Binary Search?")
const DUAL_CONCEPT_TITLES = new Set([
  'binary-search',
  'sliding-window',
  'two-pointers',
  'merge-intervals',
  'topological-sort',
]);

let cachedCatalog: CatalogEntry[] | null = null;
let cacheTimestamp = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;

export function normalizeProblemText(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/^\d+\.\s*/, '')
    .replace(/[^\w\s-]/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholePhrase(haystack: string, phrase: string): boolean {
  if (!haystack || !phrase) return false;
  const regex = new RegExp(`(?:^|\\s)${escapeRegExp(phrase)}(?:$|\\s)`, 'i');
  return regex.test(haystack);
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i]![0] = i;
  for (let j = 0; j <= n; j++) dp[0]![j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i]![j] = Math.min(dp[i]![j]!, dp[i - 2]![j - 2]! + cost);
      }
    }
  }
  return dp[m]![n]!;
}

async function getReferenceCatalog(): Promise<CatalogEntry[]> {
  const now = Date.now();
  if (cachedCatalog && now - cacheTimestamp < CACHE_TTL_MS) {
    return cachedCatalog;
  }

  const bySlug = new Map<string, CatalogEntry>();

  // 1. Seed canonical reference fallback first (lowest priority if DB has full record)
  for (const ref of CANONICAL_REFERENCE_PROBLEMS) {
    const normTitle = normalizeProblemText(ref.title);
    bySlug.set(ref.slug, {
      id: `ref_${ref.slug}`,
      slug: ref.slug,
      title: ref.title,
      cleanTitle: ref.title,
      normalizedTitle: normTitle,
      problemNumber: ref.leetcodeId,
      difficulty: ref.difficulty,
      topics: ref.topics,
      url: `https://leetcode.com/problems/${ref.slug}/`,
      source: 'canonical_reference',
    });
  }

  try {
    recordDbQuery(2);
    const [dbProblems, leetcodeCatalog, externalDocs] = await Promise.all([
      prisma.problem.findMany({
        select: { id: true, slug: true, title: true, difficulty: true, topics: true, url: true },
      }),
      prisma.leetcodeProblem.findMany({
        select: { id: true, leetcodeId: true, slug: true, title: true, difficulty: true, topics: true },
      }).catch(() => []),
      prisma.externalDocument.findMany({
        select: { id: true, slug: true, problemTitle: true, difficulty: true, topics: true, sourceUrl: true },
        take: 250,
      }).catch(() => []),
    ]);

    for (const ext of externalDocs) {
      const slug = (ext.slug || ext.problemTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')).toLowerCase().trim();
      if (!slug || ext.problemTitle.toLowerCase().includes('guide')) continue;
      const numMatch = ext.problemTitle.match(/^(\d+)\.\s*(.*)$/);
      const cleanTitle = (numMatch ? numMatch[2] : ext.problemTitle).trim();
      const normTitle = normalizeProblemText(cleanTitle);
      if (!normTitle || normTitle.split(' ').length < 2) continue;

      if (!bySlug.has(slug)) {
        bySlug.set(slug, {
          id: ext.id,
          slug,
          title: ext.problemTitle,
          cleanTitle,
          normalizedTitle: normTitle,
          problemNumber: numMatch ? parseInt(numMatch[1]!, 10) : undefined,
          difficulty: ext.difficulty,
          topics: ext.topics,
          url: ext.sourceUrl,
          source: 'external_dataset',
        });
      }
    }

    for (const lc of leetcodeCatalog) {
      const slug = lc.slug.toLowerCase().trim();
      const normTitle = normalizeProblemText(lc.title);
      bySlug.set(slug, {
        id: lc.id,
        slug,
        title: lc.title,
        cleanTitle: lc.title,
        normalizedTitle: normTitle,
        problemNumber: lc.leetcodeId,
        difficulty: lc.difficulty,
        topics: lc.topics,
        url: `https://leetcode.com/problems/${slug}/`,
        source: 'leetcode_catalog',
      });
    }

    for (const p of dbProblems) {
      const slug = p.slug.toLowerCase().trim();
      const numMatch = p.title.match(/^(\d+)\.\s*(.*)$/);
      const problemNumber = numMatch ? parseInt(numMatch[1]!, 10) : bySlug.get(slug)?.problemNumber;
      const cleanTitle = (numMatch ? numMatch[2] : p.title).trim();
      const normTitle = normalizeProblemText(cleanTitle);
      // Skip noisy scraped titles that are paragraph instructions
      if (normTitle.length > 100) continue;

      bySlug.set(slug, {
        id: p.id,
        slug,
        title: p.title,
        cleanTitle,
        normalizedTitle: normTitle,
        problemNumber,
        difficulty: p.difficulty,
        topics: p.topics,
        url: p.url,
        source: 'problem_table',
      });
    }

    cachedCatalog = Array.from(bySlug.values());
    cacheTimestamp = now;
    return cachedCatalog;
  } catch (err) {
    console.warn('[ProblemResolver] Failed to query DB catalog, using fallback catalog:', err);
    return Array.from(bySlug.values());
  }
}

export function clearProblemResolverCache(): void {
  cachedCatalog = null;
  cacheTimestamp = 0;
}

/**
 * Determines whether the query references a problem entity in a submission/problem context
 * vs purely asking a conceptual explanation (e.g. "Explain binary search.").
 */
function inferMentionIntent(query: string, matchedSlug: string): 'submission_or_problem' | 'conceptual' {
  const q = query.toLowerCase();
  const hasPersonalOrProblemSignal =
    /\b(my|i|did i|have i|fail|failed|failing|attempt|attempted|attempts|solved|solve|status|submission|wrong answer|tle|runtime error|accepted|problem|leetcode|lc|#\d+)\b/i.test(q);

  if (DUAL_CONCEPT_TITLES.has(matchedSlug) && !hasPersonalOrProblemSignal) {
    return 'conceptual';
  }
  return 'submission_or_problem';
}

const CONTEXT_ANAPHORA_PATTERN =
  /\b(that\s+problem|this\s+problem|the\s+problem|same\s+problem|previous\s+problem|for\s+it|on\s+it|about\s+it|why\s+did\s+it\s+fail)\b/i;

const QUERY_FILLER_TOKENS = new Set([
  'why', 'did', 'i', 'fail', 'failed', 'failing', 'solve', 'solved', 'attempt',
  'attempted', 'my', 'on', 'in', 'for', 'the', 'a', 'an', 'what', 'is', 'status',
  'of', 'check', 'explain', 'debug', 'code', 'submission', 'wrong', 'answer', 'problem',
  'tell', 'me', 'about', 'how', 'to', 'fix', 'have', 'this', 'that', 'with',
]);

/**
 * Matches a query string against a catalog of problems (ID -> slug -> exact title -> controlled fuzzy).
 */
export function matchProblemInCatalog(
  query: string,
  catalog: CatalogEntry[]
): {
  bestMatch: CatalogEntry | null;
  confidence: number;
  method: ProblemResolutionResult['matchMethod'];
  isAmbiguous: boolean;
  ambiguousCandidates: Array<{ slug: string; title: string; score: number }>;
} {
  const empty = {
    bestMatch: null,
    confidence: 0,
    method: 'none' as const,
    isAmbiguous: false,
    ambiguousCandidates: [],
  };
  if (!query || !query.trim() || catalog.length === 0) return empty;

  const normalizedQuery = normalizeProblemText(query);

  // 1. Platform-specific Problem ID patterns: #322, LC 322, leetcode 11, problem 2
  const numberRegexes = [
    /(?:problem|lc|leetcode|#)\s*(\d+)/i,
    /\b(\d+)\s*(?:st|nd|rd|th)?\s*problem\b/i,
  ];
  for (const regex of numberRegexes) {
    const m = query.match(regex);
    if (m && m[1]) {
      const num = parseInt(m[1], 10);
      const hit = catalog.find((p) => p.problemNumber === num);
      if (hit) {
        return {
          bestMatch: hit,
          confidence: 0.98,
          method: 'platform_id',
          isAmbiguous: false,
          ambiguousCandidates: [],
        };
      }
    }
  }

  // 2. Exact slug containment (word-boundary guarded)
  const slugCandidates: Array<{ entry: CatalogEntry; score: number }> = [];
  for (const p of catalog) {
    const slugSpaced = p.slug.replace(/-/g, ' ');
    if (
      containsWholePhrase(query.toLowerCase(), p.slug) ||
      (slugSpaced.split(' ').length >= 2 && containsWholePhrase(normalizedQuery, slugSpaced))
    ) {
      const specificity = Math.min(0.99, 0.90 + p.slug.length / 200);
      slugCandidates.push({ entry: p, score: specificity });
    }
  }
  if (slugCandidates.length > 0) {
    slugCandidates.sort((a, b) => b.score - a.score);
    return {
      bestMatch: slugCandidates[0]!.entry,
      confidence: slugCandidates[0]!.score,
      method: 'exact_slug',
      isAmbiguous: false,
      ambiguousCandidates: [],
    };
  }

  // 3. Exact normalized title containment (prefer longest specific match)
  const exactTitleCandidates: Array<{ entry: CatalogEntry; score: number }> = [];
  for (const p of catalog) {
    if (p.normalizedTitle.length >= 4 && containsWholePhrase(normalizedQuery, p.normalizedTitle)) {
      const score = Math.min(0.98, 0.88 + p.normalizedTitle.length / 100);
      exactTitleCandidates.push({ entry: p, score });
    }
  }
  if (exactTitleCandidates.length > 0) {
    exactTitleCandidates.sort((a, b) => b.score - a.score);
    return {
      bestMatch: exactTitleCandidates[0]!.entry,
      confidence: exactTitleCandidates[0]!.score,
      method: 'exact_title',
      isAmbiguous: false,
      ambiguousCandidates: [],
    };
  }

  // 4. Controlled fuzzy matching (token overlap + bounded Levenshtein over contiguous n-grams)
  const contentTokens = normalizedQuery
    .split(' ')
    .filter((t) => t.length >= 2 && !QUERY_FILLER_TOKENS.has(t));

  if (contentTokens.length === 0) return empty;

  const fuzzyCandidates: Array<{ entry: CatalogEntry; score: number }> = [];

  for (const p of catalog) {
    const titleTokens = p.normalizedTitle.split(' ').filter((t) => t.length >= 2);
    if (titleTokens.length < 2) continue;

    // 4a. Token overlap + fuzzy token check
    let matchedCount = 0;
    for (const tt of titleTokens) {
      const exactTok = contentTokens.includes(tt);
      const nearTok =
        !exactTok &&
        tt.length >= 4 &&
        contentTokens.some((qt) => Math.abs(qt.length - tt.length) <= 1 && levenshteinDistance(qt, tt) <= 1);
      if (exactTok || nearTok) matchedCount++;
    }

    const tokenCoverage = matchedCount / titleTokens.length;
    const queryPurity = matchedCount / Math.max(contentTokens.length, 1);

    // 4b. Phrase edit distance on sliding window of query tokens
    let bestPhraseSim = 0;
    if (contentTokens.length >= titleTokens.length - 1) {
      const winSize = Math.min(contentTokens.length, titleTokens.length + 1);
      for (let i = 0; i <= Math.max(0, contentTokens.length - winSize); i++) {
        const phrase = contentTokens.slice(i, i + winSize).join(' ');
        const dist = levenshteinDistance(phrase, p.normalizedTitle);
        const maxLen = Math.max(phrase.length, p.normalizedTitle.length, 1);
        const sim = 1 - dist / maxLen;
        if (sim > bestPhraseSim) bestPhraseSim = sim;
      }
    }

    const combinedScore = Math.max(
      tokenCoverage >= 0.75 && matchedCount >= 2 ? 0.74 + 0.14 * tokenCoverage + 0.08 * queryPurity : 0,
      bestPhraseSim >= 0.80 ? bestPhraseSim : 0
    );

    if (combinedScore >= 0.76) {
      fuzzyCandidates.push({ entry: p, score: Number(combinedScore.toFixed(4)) });
    }
  }

  if (fuzzyCandidates.length === 0) return empty;

  fuzzyCandidates.sort((a, b) => b.score - a.score);
  const top = fuzzyCandidates[0]!;
  const closeCompetitors = fuzzyCandidates.filter(
    (c) => c.entry.slug !== top.entry.slug && top.score - c.score <= 0.06
  );

  return {
    bestMatch: top.entry,
    confidence: top.score,
    method: 'fuzzy_title',
    isAmbiguous: closeCompetitors.length > 0 && top.score < 0.90,
    ambiguousCandidates: [top, ...closeCompetitors].slice(0, 4).map((c) => ({
      slug: c.entry.slug,
      title: c.entry.title,
      score: c.score,
    })),
  };
}

/**
 * Resolve target problem from user query (and optional conversation history)
 * and hydrate strictly user-owned submission attempts from PostgreSQL.
 */
export async function resolveProblemTarget(
  query: string,
  userId: string,
  options?: {
    conversationHistory?: Array<{ role: string; content?: string }>;
    preloadedSubmissions?: Array<PrismaSubmissionEvent & { problem: Problem }>;
  }
): Promise<ProblemResolutionResult> {
  const emptyResult: ProblemResolutionResult = {
    targetProblem: null,
    targetProblemConfidence: 0.0,
    matchMethod: 'none',
    problemMentioned: false,
    mentionIntent: 'none',
    userHasAttempted: false,
    ownership: 'none',
    isAmbiguous: false,
    ambiguousCandidates: [],
    attempts: [],
    attemptCount: 0,
    acceptedCount: 0,
    failedCount: 0,
    latestAttempt: null,
    latestFailedAttempt: null,
    latestAcceptedAttempt: null,
  };

  if (!query || !query.trim()) {
    return emptyResult;
  }

  const catalog = await getReferenceCatalog();
  // Also merge any problem titles from preloadedSubmissions (for offline/unit-test fixtures)
  const mergedCatalogMap = new Map(catalog.map((c) => [c.slug, c]));
  if (options?.preloadedSubmissions) {
    for (const sub of options.preloadedSubmissions) {
      const p = sub.problem;
      if (!p) continue;
      const slug = p.slug.toLowerCase().trim();
      const numMatch = p.title.match(/^(\d+)\.\s*(.*)$/);
      const cleanTitle = (numMatch ? numMatch[2] : p.title).trim();
      mergedCatalogMap.set(slug, {
        id: p.id,
        slug,
        title: p.title,
        cleanTitle,
        normalizedTitle: normalizeProblemText(cleanTitle),
        problemNumber: numMatch ? parseInt(numMatch[1]!, 10) : mergedCatalogMap.get(slug)?.problemNumber,
        difficulty: p.difficulty,
        topics: p.topics,
        url: p.url,
        source: 'student_history',
      });
    }
  }
  const fullCatalog = Array.from(mergedCatalogMap.values());

  let match = matchProblemInCatalog(query, fullCatalog);

  // 5. Conversation context resolution if query uses anaphora ("that problem", "it", etc.)
  if (!match.bestMatch && options?.conversationHistory && CONTEXT_ANAPHORA_PATTERN.test(query)) {
    const reversed = [...options.conversationHistory].reverse();
    for (const turn of reversed) {
      if (!turn.content) continue;
      const ctxMatch = matchProblemInCatalog(turn.content, fullCatalog);
      if (ctxMatch.bestMatch && ctxMatch.confidence >= 0.85) {
        match = {
          ...ctxMatch,
          method: 'conversation_context',
          confidence: Number((ctxMatch.confidence * 0.92).toFixed(4)),
        };
        break;
      }
    }
  }

  if (!match.bestMatch || match.confidence < 0.72) {
    return emptyResult;
  }

  const best = match.bestMatch;
  const mentionIntent = inferMentionIntent(query, best.slug);

  // Hydrate strictly authenticated user's submissions matching this problem (by problemId or canonical slug)
  let attempts: Array<PrismaSubmissionEvent & { problem: Problem }> = [];
  if (options?.preloadedSubmissions) {
    attempts = options.preloadedSubmissions
      .filter((s) => s.userId === userId && (s.problemId === best.id || s.problem?.slug?.toLowerCase() === best.slug))
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  } else if (userId) {
    try {
      recordDbQuery(1);
      attempts = await prisma.submissionEvent.findMany({
        where: {
          userId,
          problem: {
            OR: [
              { id: best.id },
              { slug: best.slug },
            ],
          },
        },
        orderBy: { timestamp: 'desc' },
        include: { problem: true },
      });
      // Defense-in-depth ownership check
      attempts = attempts.filter((a) => a.userId === userId);
    } catch (err) {
      console.error('[ProblemResolver] Error fetching user attempts:', err);
      attempts = [];
    }
  }

  const latestAttempt = attempts[0] || null;
  const latestFailedAttempt = attempts.find((a) => a.status !== 'Accepted') || null;
  const latestAcceptedAttempt = attempts.find((a) => a.status === 'Accepted') || null;
  const acceptedCount = attempts.filter((a) => a.status === 'Accepted').length;
  const failedCount = attempts.length - acceptedCount;
  const userHasAttempted = attempts.length > 0;

  return {
    targetProblem: {
      id: best.id,
      slug: best.slug,
      title: best.title,
      difficulty: best.difficulty,
      topics: best.topics,
      url: best.url,
      leetcodeId: best.problemNumber,
      source: userHasAttempted ? 'student_history' : best.source,
    },
    targetProblemConfidence: match.confidence,
    matchMethod: match.method,
    problemMentioned: true,
    mentionIntent,
    userHasAttempted,
    ownership: userHasAttempted ? 'student_attempted' : 'external_unattempted',
    isAmbiguous: match.isAmbiguous,
    ambiguousCandidates: match.ambiguousCandidates,
    attempts,
    attemptCount: attempts.length,
    acceptedCount,
    failedCount,
    latestAttempt,
    latestFailedAttempt,
    latestAcceptedAttempt,
  };
}
