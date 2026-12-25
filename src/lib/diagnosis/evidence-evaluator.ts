/**
 * src/lib/diagnosis/evidence-evaluator.ts
 *
 * Internal Evidence Evaluation Pipeline.
 * Evaluates candidate historical evidence deterministically first;
 * only invokes Groq LLM evaluation when candidate ambiguity warrants it.
 * Never sets needsWebSearch=true to fabricate personal history or for standard internal concepts.
 */

import { z } from 'zod';
import { groqClient } from '@/lib/api/groq-client';
import type { HistoricalEvidenceItem } from '@/types/diagnosis-v2';
import type { InterpretedQuery } from './query-interpreter';

export const evidenceEvaluationSchema = z.object({
  isRelevant: z.boolean(),
  isSufficient: z.boolean(),
  confidence: z.number().min(0).max(100),
  missingInformation: z.array(z.string()).default([]),
  relevantEvidenceIds: z.array(z.string()).default([]),
  reason: z.string(),
  needsWebSearch: z.boolean(),
});

export type EvidenceEvaluation = z.infer<typeof evidenceEvaluationSchema>;

export async function evaluateEvidenceWithGroq(
  query: InterpretedQuery,
  candidates: HistoricalEvidenceItem[],
  options?: { allowLlm?: boolean }
): Promise<EvidenceEvaluation> {
  // General technical queries that don't require personal history
  if (query.route === 'general_technical' && !query.requiresPersonalHistory) {
    return {
      isRelevant: false,
      isSufficient: true,
      confidence: 88,
      missingInformation: [],
      relevantEvidenceIds: [],
      reason: 'General technical concept question answered without personal history.',
      needsWebSearch: Boolean(query.requiresExternalSearch),
    };
  }

  // Personal history was requested, 0 candidates found -> never manufacture personal history from web
  if (candidates.length === 0) {
    return {
      isRelevant: false,
      isSufficient: false,
      confidence: 90,
      missingInformation: ['No matching personal submission history found for this topic/constraint'],
      relevantEvidenceIds: [],
      reason: 'No candidate historical submissions matched the query constraints.',
      needsWebSearch: Boolean(query.requiresExternalSearch && query.route === 'combined'),
    };
  }

  // 1. Deterministic evaluation first to eliminate redundant LLM calls on clear evidence
  const deterministic = evaluateDeterministically(query, candidates);
  if (deterministic.isRelevant && deterministic.isSufficient) {
    return deterministic;
  }

  if (options?.allowLlm === false) {
    return deterministic;
  }

  // 2. Selective Groq evaluation only when candidate set is borderline
  try {
    const groqEval = await callGroqEvidenceEvaluation(query, candidates);
    if (groqEval) {
      return calibrateEvaluation(query, candidates, groqEval);
    }
  } catch (err) {
    console.warn('[EvidenceEvaluator] Groq evaluation failed, using deterministic rules:', err);
  }

  return deterministic;
}

async function callGroqEvidenceEvaluation(
  query: InterpretedQuery,
  candidates: HistoricalEvidenceItem[]
): Promise<EvidenceEvaluation | null> {
  const prompt = `You are the Praxis Evidence Evaluation Engine.
Evaluate whether the retrieved personal historical records are relevant and sufficient to answer the user's query.

ORIGINAL QUERY: "${query.originalQuery}"
INTERPRETED TASKS: ${JSON.stringify(query.requestedTasks)}
MAIN TOPIC: "${query.mainTopic}"
ROUTE: "${query.route}"

RETRIEVED HISTORICAL CANDIDATES:
${JSON.stringify(
  candidates.map((c) => ({
    id: c.id,
    problemTitle: c.problemTitle,
    topic: c.topic,
    status: c.status,
    rootCause: c.rootCauseOrPattern,
    relevanceScore: c.relevanceScore,
    selectionReason: c.selectionReason,
  })),
  null,
  2
)}

RULES:
1. "isRelevant": true if at least one candidate directly relates to the user's topic or requested comparison.
2. "isSufficient": true ONLY if the retrieved items provide enough evidence to fulfill all historical tasks.
3. "confidence": Number between 0 and 100.
4. "relevantEvidenceIds": IDs of candidate items that are genuinely useful.
5. "missingInformation": Specific gaps that cannot be answered from these records.
6. "needsWebSearch": true ONLY if external technical documentation is explicitly required. NEVER use web search to manufacture personal history!

Output strictly valid JSON matching:
{
  "isRelevant": boolean,
  "isSufficient": boolean,
  "confidence": number,
  "missingInformation": string[],
  "relevantEvidenceIds": string[],
  "reason": string,
  "needsWebSearch": boolean
}`;

  const response = await groqClient.getChatCompletion({
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.1,
    response_format: { type: 'json_object' },
  });

  let clean = response.content.trim();
  if (clean.startsWith('```json')) clean = clean.slice(7);
  if (clean.startsWith('```')) clean = clean.slice(3);
  if (clean.endsWith('```')) clean = clean.slice(0, -3);

  const parsed = JSON.parse(clean.trim());
  const validated = evidenceEvaluationSchema.safeParse(parsed);
  return validated.success ? validated.data : null;
}

function calibrateEvaluation(
  query: InterpretedQuery,
  candidates: HistoricalEvidenceItem[],
  groqEval: EvidenceEvaluation
): EvidenceEvaluation {
  const highScoringIds = candidates.filter((c) => c.relevanceScore >= 65).map((c) => c.id);
  const relevantIds = Array.from(new Set([...groqEval.relevantEvidenceIds, ...highScoringIds]));

  let needsWebSearch = groqEval.needsWebSearch;
  if (query.route === 'personal_history' || query.route === 'submission_code') {
    needsWebSearch = false;
  } else if (!query.requiresExternalSearch) {
    needsWebSearch = false;
  }

  const calibratedConfidence = Math.min(96, Math.max(35, groqEval.confidence));

  return {
    ...groqEval,
    relevantEvidenceIds: relevantIds,
    confidence: calibratedConfidence,
    needsWebSearch,
  };
}

export function evaluateDeterministically(
  query: InterpretedQuery,
  candidates: HistoricalEvidenceItem[]
): EvidenceEvaluation {
  const highScoring = candidates.filter((c) => c.relevanceScore >= 50);
  const isRelevant = highScoring.length > 0;
  const isSufficient =
    query.route === 'submission_code'
      ? candidates.length >= 1
      : query.route === 'personal_history'
        ? candidates.length >= 1
        : highScoring.length >= 1;

  const missingInfo: string[] = [];
  if (!isSufficient && query.route === 'personal_history') {
    missingInfo.push('Insufficient historical records matching the query');
  }

  const needsWebSearch = Boolean(query.requiresExternalSearch);

  return {
    isRelevant,
    isSufficient,
    confidence: isRelevant ? 85 : 45,
    missingInformation: missingInfo,
    relevantEvidenceIds: highScoring.map((c) => c.id),
    reason: isRelevant
      ? `Found ${highScoring.length} verified historical attempt(s) matching query.`
      : `Historical attempts did not meet relevance threshold for topic "${query.mainTopic}".`,
    needsWebSearch,
  };
}
