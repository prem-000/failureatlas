import { z } from 'zod';
import {
  aiEvidenceNoteSchema,
  ragEvidenceItemSchema,
  verificationResultSchema,
} from './diagnosis-agentic';

export type DiagnosisStageV2 =
  | 'routing'
  | 'reading'
  | 'classify'
  | 'searching'
  | 'graph'
  | 'writing'
  // Controlled Agentic Workflow stages
  | 'plan'
  | 'retrieve'
  | 'grade'
  | 'correct'
  | 'generate'
  | 'verify'
  | 'accept';

export const STAGE_LABELS_V2: Record<DiagnosisStageV2, string> = {
  routing: 'Understanding your question',
  reading: 'Checking your coding history',
  classify: 'Evaluating decision routing',
  searching: 'Retrieving verified evidence',
  graph: 'Tracing the failure graph',
  writing: 'Synthesizing grounded answer',
  plan: 'Planning targeted retrieval',
  retrieve: 'Retrieving failure evidence & concepts',
  grade: 'Grading evidence relevance and support',
  correct: 'Applying corrective retrieval for gaps',
  generate: 'Synthesizing evidence-grounded diagnosis',
  verify: 'Verifying claims and factual grounding',
  accept: 'Diagnosis accepted and finalized',
};

// Word counter utility
export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

// Word clamping utility (truncates cleanly on word boundary)
export function clampWords(text: string, maxWords: number): string {
  if (!text) return '';
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return text.trim();
  return words.slice(0, maxWords).join(' ');
}

// ─── 1. CODE REVIEW SCHEMA & CONTRACT ──────────────────────────────────────────

export const codeReviewTestSchema = z.object({
  input: z.string(),
  expected: z.string(),
  got: z.string(),
  verified: z.boolean(),
});

export const codeReviewConceptSchema = z.object({
  name: z.string(),
  points: z
    .array(
      z.string().refine((val) => countWords(val) <= 12, {
        message: 'Concept point must be at most 12 words',
      })
    )
    .max(3, 'At most 3 concept points allowed'),
});

export const codeReviewSchema = z
  .object({
    kind: z.literal('code_review'),
    hasHistory: z.boolean(),
    verdict: z.string(),
    rootCause: z.object({
      id: z.string(),
      name: z.string(),
      confidence: z.number().min(0).max(100),
    }),
    location: z.object({
      line: z.number().int().positive(),
      code: z.string(),
      issue: z.string().refine((val) => countWords(val) <= 15, {
        message: 'Issue description must be at most 15 words',
      }),
    }),
    tests: z.array(codeReviewTestSchema).max(2, 'At most 2 tests allowed'),
    concept: codeReviewConceptSchema.optional(),
    historyIds: z.array(z.string()).default([]),
    headerText: z.string().optional(),
    aiEvidence: z.array(aiEvidenceNoteSchema).optional(),
    ragEvidence: z.array(ragEvidenceItemSchema).optional(),
    retrievalMetadata: z.any().optional(),
    verificationMetadata: verificationResultSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.hasHistory && data.concept !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'concept must be absent when hasHistory is false',
        path: ['concept'],
      });
    }
  });

export type CodeReviewDiagnosis = z.infer<typeof codeReviewSchema>;

// ─── 2. SUBMISSION REVIEW SCHEMAS (LOOSE LLM + STRICT CLIENT PAYLOAD) ──────────

export const llmReviewTestSchema = z.object({
  input: z.string(),
  expected: z.string(),
  got: z.string(),
  whyItBreaks: z.string().optional().default(''),
});

export const llmReviewWalkthroughItemSchema = z.object({
  label: z.string(),
  text: z.string(),
});

export const llmReviewSchema = z.object({
  verdict: z.string(),
  location: z
    .object({
      line: z.number().int(),
      code: z.string(),
      issue: z.string(),
    })
    .optional(),
  tests: z.array(llmReviewTestSchema).min(1).max(2),
  walkthrough: z.array(llmReviewWalkthroughItemSchema).max(5).optional().default([]),
  invariant: z
    .object({
      name: z.string(),
      statement: z.string(),
    })
    .optional(),
  checklist: z.array(z.string()).max(3).optional().default([]),
});

export type LlmReview = z.infer<typeof llmReviewSchema>;

export const submissionReviewSchema = z.object({
  kind: z.literal('submission_review'),
  problem: z.object({ slug: z.string(), title: z.string() }),
  verdict: z.string().refine((s) => countWords(s) <= 12, {
    message: 'Verdict must be at most 12 words',
  }),
  rootCause: z.object({ id: z.string(), name: z.string(), confidence: z.number() }),
  location: z.object({
    line: z.number().int().positive(),
    code: z.string(),
    issue: z.string().refine((s) => countWords(s) <= 15, {
      message: 'Issue must be at most 15 words',
    }),
  }),
  tests: z
    .array(
      z.object({
        input: z.string(),
        expected: z.string(),
        got: z.string(),
        whyItBreaks: z.string().refine((s) => countWords(s) <= 18, {
          message: 'whyItBreaks must be at most 18 words',
        }),
        verified: z.boolean(),
      })
    )
    .min(1)
    .max(2),
  walkthrough: z
    .array(
      z.object({
        label: z.string().refine((s) => countWords(s) <= 4, {
          message: 'label must be at most 4 words',
        }),
        text: z.string().refine((s) => countWords(s) <= 20, {
          message: 'text must be at most 20 words',
        }),
      })
    )
    .max(5),
  invariant: z.object({
    name: z.string().refine((s) => countWords(s) <= 4, {
      message: 'name must be at most 4 words',
    }),
    statement: z.string().refine((s) => countWords(s) <= 20, {
      message: 'statement must be at most 20 words',
    }),
  }),
  checklist: z
    .array(
      z.string().refine((s) => countWords(s) <= 12, {
        message: 'checklist item must be at most 12 words',
      })
    )
    .max(3),
  fixAvailable: z.boolean().default(true),
  submissionId: z.string().optional(),
  aiEvidence: z.array(aiEvidenceNoteSchema).optional(),
  ragEvidence: z.array(ragEvidenceItemSchema).optional(),
  retrievalMetadata: z.any().optional(),
  verificationMetadata: verificationResultSchema.optional(),
});

export type SubmissionReviewDiagnosis = z.infer<typeof submissionReviewSchema>;

// ─── 2B. SUBMISSION ACCEPTED & NO SUBMISSION SCHEMAS ────────────────────────────

export const submissionAcceptedSchema = z.object({
  kind: z.literal('submission_accepted'),
  problem: z.object({ slug: z.string(), title: z.string() }),
  message: z.string(),
  submissionId: z.string().optional(),
  runtime: z.number().nullable().optional(),
  memory: z.number().nullable().optional(),
});

export type SubmissionAcceptedDiagnosis = z.infer<typeof submissionAcceptedSchema>;

export const noSubmissionSchema = z.object({
  kind: z.literal('no_submission'),
  message: z.string(),
});

export type NoSubmissionDiagnosis = z.infer<typeof noSubmissionSchema>;

// ─── 3. PLAN SCHEMA & CONTRACT (Zero PageRank, Topics Required) ───────────────

export const stepRungEnum = z.enum([
  'concept_check',
  'trace',
  'tiny_build',
  'easy_variant',
  'modified_variant',
  'original',
  'transfer',
]);

export type StepRung = z.infer<typeof stepRungEnum>;

export const planStepSchema = z.object({
  id: z.string(),
  day: z.string(),
  topic: z.string(),
  title: z.string(),
  minutes: z.number().int().positive(),
  rung: stepRungEnum,
  completed: z.boolean().default(false),
  resourceIds: z.array(z.string()).default([]),
});

export const planSchema = z.object({
  kind: z.literal('plan'),
  focus: z.object({
    skillId: z.string(),
    name: z.string(),
    priority: z.enum(['high', 'medium', 'low']),
    why: z.string(),
  }),
  topics: z
    .array(
      z.object({
        skillId: z.string(),
        name: z.string(),
      })
    )
    .default([]),
  steps: z.array(planStepSchema).min(1),
});

export type PlanDiagnosis = z.infer<typeof planSchema>;

// ─── 4. EXPLAIN SCHEMA & CONTRACT ─────────────────────────────────────────────

export const explainBulletSchema = z.object({
  label: z.string(),
  text: z.string(),
  evidenceIds: z.array(z.string()).default([]),
});

export const explainSchema = z.object({
  kind: z.literal('explain'),
  topic: z.string(),
  bullets: z.array(explainBulletSchema).min(1),
  historySummary: z.string().optional(),
  rootCauseId: z.string().optional(),
  pastFailures: z
    .array(
      z.object({
        id: z.string(),
        problemTitle: z.string(),
        status: z.string(),
        date: z.string(),
        snippet: z.string().optional(),
      })
    )
    .default([]),
  aiEvidence: z.array(aiEvidenceNoteSchema).optional(),
  ragEvidence: z.array(ragEvidenceItemSchema).optional(),
  retrievalMetadata: z.any().optional(),
  verificationMetadata: verificationResultSchema.optional(),
});

export type ExplainDiagnosis = z.infer<typeof explainSchema>;

// ─── 5. HISTORY SCHEMA & CONTRACT ─────────────────────────────────────────────

export const historyItemSchema = z.object({
  id: z.string(),
  problemTitle: z.string(),
  problemDifficulty: z.string(),
  status: z.string(),
  timestamp: z.string(),
  similarity: z.number(),
  verdict: z.string().optional(),
  diffSnippet: z.string().optional(),
});

export const historySchema = z.object({
  kind: z.literal('history'),
  summary: z.string(),
  count: z.number().int().nonnegative(),
  historyIds: z.array(z.string()),
  topic: z.string().optional(),
  timeline: z.array(historyItemSchema).default([]),
});

export type HistoryDiagnosis = z.infer<typeof historySchema>;

// ─── 6. DYNAMIC QUERY & ADAPTIVE RAG SCHEMA ───────────────────────────────────

export const historicalEvidenceItemSchema = z.object({
  id: z.string(),
  problemTitle: z.string(),
  problemSlug: z.string(),
  platform: z.string().default('leetcode'),
  difficulty: z.string().default('Medium'),
  status: z.string(),
  timestamp: z.string(),
  topic: z.string(),
  rootCauseOrPattern: z.string(),
  relevanceScore: z.number().min(0).max(100),
  selectionReason: z.string(),
  codeSnippet: z.string().optional(),
  provenance: z.object({
    sourceId: z.string(),
    retrievalTimestamp: z.string(),
    queryUsed: z.string(),
  }),
});

export type HistoricalEvidenceItem = z.infer<typeof historicalEvidenceItemSchema>;

export const webEvidenceItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string(),
  domain: z.string(),
  snippet: z.string(),
  extractedFact: z.string().optional(),
  isVerified: z.boolean().default(false),
});

export type WebEvidenceItem = z.infer<typeof webEvidenceItemSchema>;

export const externalEvidenceItemSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  problemTitle: z.string(),
  slug: z.string(),
  difficulty: z.string(),
  topics: z.array(z.string()),
  companies: z.array(z.string()),
  isCompanyVerified: z.boolean(),
  contentSnippet: z.string(),
  sourceUrl: z.string(),
  repository: z.string(),
  filePath: z.string(),
  relevanceScore: z.number(),
  retrievalPath: z.string(),
});

export type ExternalEvidenceItem = z.infer<typeof externalEvidenceItemSchema>;

export const practiceRecommendationSchema = z.object({
  problemTitle: z.string(),
  difficulty: z.string(),
  url: z.string(),
  reason: z.string(),
  company: z.string().optional(),
  isRecommendedExternal: z.boolean().optional(),
});

export type PracticeRecommendation = z.infer<typeof practiceRecommendationSchema>;

export const decisionMetadataSchema = z.object({
  intent: z.string(),
  secondaryIntents: z.array(z.string()).default([]),
  isMixedIntent: z.boolean().default(false),
  action: z.enum(['answer', 'clarify', 'insufficient_evidence', 'no_history', 'db_error']),
  classifiedBy: z.enum(['history_gate', 'deterministic', 'llm_fallback']).default('deterministic'),
  reasoning: z.string(),
  attemptedProblemCount: z.number().int().nonnegative().default(0),
  totalAttempts: z.number().int().nonnegative().default(0),
  permittedSources: z.array(z.string()).default([]),
  skippedExternalRetrieval: z.boolean().default(true),
  skippedWebResearch: z.boolean().default(true),
  clarificationOptions: z.array(z.string()).optional(),
});

export const responseSectionsSchema = z.object({
  verifiedFacts: z.array(z.string()).optional(),
  diagnosticHypotheses: z.array(z.string()).optional(),
  generalExplanation: z.string().optional(),
  recommendationsNotice: z.string().optional(),
});

export const evidenceStatusSchema = z.object({
  personalUsed: z.boolean().default(false),
  externalUsed: z.boolean().default(false),
  webUsed: z.boolean().default(false),
  memoryUsed: z.boolean().optional(),
  reason: z.string().optional(),
});

export const memorySourceItemSchema = z.object({
  id: z.string(),
  memoryType: z.enum(['short_term', 'episodic', 'semantic', 'procedural', 'preference', 'progress']),
  content: z.string(),
  confidence: z.number().min(0).max(1),
  semanticScore: z.number().min(0).max(1),
  recencyScore: z.number().min(0).max(1),
  finalScore: z.number().min(0).max(1),
  source: z.string(),
  evidenceCount: z.number().int().nonnegative().default(0),
  provenanceLabel: z.string(),
  isCurrentEvidence: z.literal(false).default(false),
});

export const memoryMetadataSchema = z.object({
  enabled: z.boolean(),
  degraded: z.boolean().default(false),
  provider: z.string(),
  retrievedCount: z.number().int().nonnegative().default(0),
  fallbackReason: z.string().optional(),
  latencyMs: z.number().nonnegative().default(0),
  queryRewritten: z.boolean().optional(),
  rewrittenQuery: z.string().optional(),
  estimatedContextTokens: z.number().int().nonnegative().optional(),
  jobEnqueued: z.boolean().optional(),
});

export const masterySnapshotItemSchema = z.object({
  conceptSlug: z.string(),
  conceptName: z.string(),
  pKnown: z.number().min(0).max(1),
  uncertainty: z.number().min(0).max(1),
  observationCount: z.number().int().nonnegative(),
  nextReviewAt: z.string().nullable().optional(),
  statusLabel: z.enum(['mastered', 'developing', 'needs_review', 'uncertain']),
});

export const executionTelemetrySchema = z.object({
  llmCalls: z.number().int().nonnegative().default(0),
  embeddingCalls: z.number().int().nonnegative().default(0),
  dbQueries: z.number().int().nonnegative().default(0),
  externalDatasetCalls: z.number().int().nonnegative().default(0),
  webResearchCalls: z.number().int().nonnegative().default(0),
  memoryRetrievalCalls: z.number().int().nonnegative().optional(),
  totalTokens: z.number().int().nonnegative().default(0),
  latencyMs: z.number().nonnegative().default(0),
});

export const dynamicQuerySchema = z.object({
  kind: z.literal('dynamic_query'),
  status: z.enum(['OK', 'NO_HISTORY']).optional(),
  code: z.string().optional(),
  practiceUrl: z.string().optional(),
  title: z.string(),
  query: z.string(),
  route: z.enum(['personal_history', 'general_technical', 'combined', 'submission_code', 'follow_up']),
  explanation: z.string(),
  tasksAnswered: z.array(z.string()).default([]),
  keyConcepts: z.array(z.string()).default([]),
  suggestedTestCases: z
    .array(
      z.object({
        input: z.string(),
        expected: z.string(),
        reason: z.string(),
      })
    )
    .optional(),
  correctiveGuidance: z.string().optional(),
  complexityAnalysis: z
    .object({
      time: z.string(),
      space: z.string(),
      explanation: z.string(),
    })
    .optional(),
  historyState: z.enum(['matches_found', 'no_relevant_evidence', 'no_history', 'not_requested']),
  historicalEvidence: z.array(historicalEvidenceItemSchema).default([]),
  webEvidence: z.array(webEvidenceItemSchema).default([]),
  externalEvidence: z.array(externalEvidenceItemSchema).optional(),
  memoryContext: z.array(memorySourceItemSchema).optional(),
  memoryMetadata: memoryMetadataSchema.optional(),
  masterySnapshot: z.array(masterySnapshotItemSchema).optional(),
  diagram: z.any().optional(),
  inferredSkill: z.any().optional(),
  uncertaintyNotice: z.string().optional(),
  practiceRecommendations: z.array(practiceRecommendationSchema).optional(),
  confidence: z.number().min(0).max(100).default(85),
  validationMetadata: z
    .object({
      isValid: z.boolean(),
      failedChecks: z.array(z.string()),
      correctionsApplied: z.number(),
    })
    .optional(),
  decisionMetadata: decisionMetadataSchema.optional(),
  responseSections: responseSectionsSchema.optional(),
  evidenceStatus: evidenceStatusSchema.optional(),
  telemetry: executionTelemetrySchema.optional(),
  aiEvidence: z.array(aiEvidenceNoteSchema).optional(),
  ragEvidence: z.array(ragEvidenceItemSchema).optional(),
});

export type DynamicQueryDiagnosis = z.infer<typeof dynamicQuerySchema>;

// ─── UNIFIED DISCRIMINATED UNION ──────────────────────────────────────────────

export const queryAwareDiagnosisSchema = z.discriminatedUnion('kind', [
  codeReviewSchema,
  submissionReviewSchema,
  submissionAcceptedSchema,
  noSubmissionSchema,
  planSchema,
  explainSchema,
  historySchema,
  dynamicQuerySchema,
]);

export type QueryAwareDiagnosis = z.infer<typeof queryAwareDiagnosisSchema>;

// ─── SESSION ENTRY ─────────────────────────────────────────────────────────────

export interface DiagnosisEntry {
  id: string;
  createdAt: number;
  query: string;
  result?: QueryAwareDiagnosis;
  error?: {
    stage: string;
    message: string;
    requestId?: string;
    retryable?: boolean;
  };
}
