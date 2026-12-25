import { createHash } from 'node:crypto';
import type { MemoryCandidate, MemoryType } from './types';

const GREETING_PATTERNS: RegExp[] = [
  /^(?:hi|hello|hey|yo|hiya|good\s+(?:morning|afternoon|evening)|thanks?|thank\s+you|thx|ok(?:ay)?|cool|great|bye|goodbye)[!.\s]*$/i,
  /^(?:how\s+are\s+you|what'?s\s+up|who\s+are\s+you)[?!.\s]*$/i,
];

const SECRET_OR_PII_PATTERNS: RegExp[] = [
  /\b(?:sk-[a-zA-Z0-9_-]{16,}|gsk_[a-zA-Z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[a-zA-Z0-9]{20,}|postgres(?:ql)?:\/\/[^\s]+)\b/i,
  /\b(?:password|passwd|secret|api[_\s-]?key|access[_\s-]?token|bearer)\s*[:=]\s*\S+/i,
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/,
  /\b(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/,
  /\b(?:\d[ -]*?){13,16}\b/, // credit-card-like digit sequences
];

const LANGUAGE_PREF_REGEX =
  /\b(?:prefer|use|write|explain|code|show|solve)\b[^.!?\n]{0,40}\b(?:in|using)\s+(python|c\+\+|cpp|java|javascript|typescript|go|rust)\b/i;

const EXPLANATION_STYLE_REGEX =
  /\b(?:prefer|want|like)\b[^.!?\n]{0,50}\b(?:concise|brief|detailed|step[\s-]by[\s-]step|visual|trace\s+table|dry\s+run|intuition|hint[\s-]first)\b/i;

const PROCEDURAL_REGEX =
  /\b(?:helped\s+me|works\s+best|my\s+strategy|debugging\s+checklist|trace\s+indices|invariant|dry[\s-]run|edge\s+case\s+test)\b/i;

export function isGreetingOrNoise(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 10) return true;
  if (GREETING_PATTERNS.some((p) => p.test(trimmed))) return true;
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  return wordCount < 3;
}

export function containsSecretOrSensitivePII(text: string): boolean {
  return SECRET_OR_PII_PATTERNS.some((pattern) => pattern.test(text));
}

export function normalizeMemoryKey(memoryType: MemoryType, rawKey: string): string {
  const slug = rawKey
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 72);
  if (!slug) {
    const hash = createHash('sha256').update(`${memoryType}:${rawKey}`).digest('hex').slice(0, 12);
    return `${memoryType}:${hash}`;
  }
  return `${memoryType}:${slug}`;
}

export interface ChatMemoryExtractionInput {
  userId: string;
  sessionId: string;
  message: string;
  problemSlug?: string | null;
  hasVerifiedSubmissionHistory: boolean;
  diagnosticTopic?: string | null;
}

/**
 * Selective memory extractor for student chat messages.
 * Deliberately ignores greetings, secrets/PII, and ungrounded diagnostic claims.
 */
export function extractMemoriesFromChatTurn(input: ChatMemoryExtractionInput): MemoryCandidate[] {
  const text = input.message.trim();
  if (!text || isGreetingOrNoise(text) || containsSecretOrSensitivePII(text)) {
    return [];
  }

  const candidates: MemoryCandidate[] = [];
  const sourceId = `chat:${input.sessionId}:${createHash('sha256').update(text).digest('hex').slice(0, 10)}`;

  const langMatch = text.match(LANGUAGE_PREF_REGEX);
  if (langMatch?.[1]) {
    const lang = langMatch[1].toLowerCase() === 'cpp' ? 'c++' : langMatch[1].toLowerCase();
    candidates.push({
      memoryType: 'preference',
      content: `Student prefers code examples and explanations in ${lang}.`,
      normalizedKey: normalizeMemoryKey('preference', `language_${lang}`),
      confidence: 0.92,
      importance: 0.85,
      source: 'chat',
      sourceId,
      metadata: { preferenceKind: 'programming_language', value: lang, exclusiveGroup: 'programming_language' },
      evidences: [
        {
          evidenceType: 'user_statement',
          sourceId,
          problemSlug: input.problemSlug ?? null,
          summary: `Explicit chat preference stating ${lang}`,
          confidence: 0.92,
        },
      ],
    });
  }

  const styleMatch = text.match(EXPLANATION_STYLE_REGEX);
  if (styleMatch?.[0]) {
    const style = styleMatch[0].toLowerCase().replace(/\s+/g, ' ').trim();
    candidates.push({
      memoryType: 'preference',
      content: `Student explanation style preference: ${style}.`,
      normalizedKey: normalizeMemoryKey('preference', `explanation_style`),
      confidence: 0.88,
      importance: 0.8,
      source: 'chat',
      sourceId,
      metadata: { preferenceKind: 'explanation_style', exclusiveGroup: 'explanation_style' },
      evidences: [
        {
          evidenceType: 'user_statement',
          sourceId,
          problemSlug: input.problemSlug ?? null,
          summary: `Explicit explanation style request: ${style}`,
          confidence: 0.88,
        },
      ],
    });
  }

  if (PROCEDURAL_REGEX.test(text)) {
    const snippet = text.slice(0, 220);
    candidates.push({
      memoryType: 'procedural',
      content: `Useful debugging approach noted by student: ${snippet}`,
      normalizedKey: normalizeMemoryKey('procedural', input.problemSlug || snippet.slice(0, 48)),
      confidence: 0.78,
      importance: 0.7,
      source: 'chat',
      sourceId,
      metadata: { problemSlug: input.problemSlug ?? null },
      evidences: [
        {
          evidenceType: 'user_statement',
          sourceId,
          problemSlug: input.problemSlug ?? null,
          summary: 'Student-reported debugging strategy',
          confidence: 0.78,
        },
      ],
    });
  }

  // Only record bounded short-term context if student has verified submission history and technical query context
  if (input.hasVerifiedSubmissionHistory && text.length >= 18) {
    const topicPart = input.diagnosticTopic || input.problemSlug || 'general_practice';
    const compact = text.replace(/\s+/g, ' ').slice(0, 200);
    candidates.push({
      memoryType: 'short_term',
      content: `Recent question (${topicPart}): ${compact}`,
      normalizedKey: normalizeMemoryKey('short_term', `${topicPart}_${sourceId.slice(-8)}`),
      confidence: 0.72,
      importance: 0.55,
      source: 'chat',
      sourceId,
      metadata: { problemSlug: input.problemSlug ?? null, sessionId: input.sessionId },
      evidences: [
        {
          evidenceType: 'user_statement',
          sourceId,
          problemSlug: input.problemSlug ?? null,
          summary: `Session debugging context for ${topicPart}`,
          confidence: 0.72,
        },
      ],
    });
  }

  return candidates;
}

export interface SubmissionMemoryExtractionInput {
  userId: string;
  submissionId: string;
  problemSlug: string;
  problemTitle?: string;
  topics?: string[];
  language?: string | null;
  verdict: string;
  rootCauseCategory?: string | null;
  rootCauseLabel?: string | null;
  diagnosticSummary?: string | null;
  confidence?: number;
}

/**
 * Extracts verified episodic, semantic, and progress memories from a persisted coding submission.
 */
export function extractMemoriesFromSubmission(
  input: SubmissionMemoryExtractionInput
): MemoryCandidate[] {
  const verdict = input.verdict.toUpperCase();
  const candidates: MemoryCandidate[] = [];
  const label = input.problemTitle || input.problemSlug;
  const conf = typeof input.confidence === 'number' ? Math.max(0.5, Math.min(0.98, input.confidence)) : 0.85;
  const isAccepted = verdict === 'ACCEPTED' || verdict === 'AC';

  if (isAccepted) {
    candidates.push({
      memoryType: 'episodic',
      content: `Solved ${label} (${input.problemSlug}) cleanly with ACCEPTED verdict${input.language ? ` in ${input.language}` : ''}.`,
      normalizedKey: normalizeMemoryKey('episodic', `${input.problemSlug}_outcome`),
      confidence: conf,
      importance: 0.72,
      source: 'submission',
      sourceId: input.submissionId,
      metadata: { problemSlug: input.problemSlug, verdict, topics: input.topics ?? [] },
      evidences: [
        {
          evidenceType: 'submission',
          sourceId: input.submissionId,
          problemSlug: input.problemSlug,
          verdict,
          summary: `Verified ACCEPTED submission for ${label}`,
          confidence: conf,
        },
      ],
    });

    if (input.topics && input.topics.length > 0) {
      const primaryTopic = input.topics[0]!;
      candidates.push({
        memoryType: 'progress',
        content: `Demonstrated working solution on ${primaryTopic} via ACCEPTED submission on ${label}.`,
        normalizedKey: normalizeMemoryKey('progress', `${primaryTopic}_${input.problemSlug}`),
        confidence: conf,
        importance: 0.75,
        source: 'submission',
        sourceId: input.submissionId,
        metadata: { topic: primaryTopic, problemSlug: input.problemSlug, verdict },
        evidences: [
          {
            evidenceType: 'submission',
            sourceId: input.submissionId,
            problemSlug: input.problemSlug,
            verdict,
            summary: `ACCEPTED verification for topic ${primaryTopic}`,
            confidence: conf,
          },
        ],
      });
    }
    return candidates;
  }

  // Non-accepted failure with verified diagnostic evidence
  const failureTag = input.rootCauseLabel || input.rootCauseCategory || verdict;
  const detail = input.diagnosticSummary
    ? ` Detail: ${input.diagnosticSummary.slice(0, 180)}`
    : '';

  candidates.push({
    memoryType: 'episodic',
    content: `Encountered ${verdict} (${failureTag}) on ${label} (${input.problemSlug}).${detail}`,
    normalizedKey: normalizeMemoryKey('episodic', `${input.problemSlug}_outcome`),
    confidence: conf,
    importance: 0.85,
    source: 'diagnosis',
    sourceId: input.submissionId,
    metadata: {
      problemSlug: input.problemSlug,
      verdict,
      rootCauseCategory: input.rootCauseCategory ?? null,
      topics: input.topics ?? [],
    },
    evidences: [
      {
        evidenceType: 'diagnosis',
        sourceId: input.submissionId,
        problemSlug: input.problemSlug,
        verdict,
        summary: `Verified ${verdict} with root cause ${failureTag}`,
        confidence: conf,
      },
    ],
  });

  if (input.rootCauseCategory || (input.topics && input.topics.length > 0)) {
    const concept = input.topics?.[0] || input.rootCauseCategory || 'problem_solving';
    candidates.push({
      memoryType: 'semantic',
      content: `Recurring gap on ${concept}: ${failureTag} observed in ${label}.${detail}`,
      normalizedKey: normalizeMemoryKey('semantic', `${concept}_${input.rootCauseCategory || verdict}`),
      confidence: conf,
      importance: 0.9,
      source: 'diagnosis',
      sourceId: input.submissionId,
      metadata: {
        concept,
        rootCauseCategory: input.rootCauseCategory ?? null,
        problemSlug: input.problemSlug,
      },
      evidences: [
        {
          evidenceType: 'diagnosis',
          sourceId: input.submissionId,
          problemSlug: input.problemSlug,
          verdict,
          summary: `Root cause evidence: ${failureTag}`,
          confidence: conf,
        },
      ],
    });
  }

  return candidates;
}
