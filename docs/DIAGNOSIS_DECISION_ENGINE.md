# Praxis Diagnosis Decision Engine & Evidence Validation Architecture

## 1. Overview

This document describes the implemented architecture of the **Praxis Diagnosis Decision Engine** and **Evidence Validation Pipeline** (`src/lib/diagnosis/` and `src/lib/rag/`), replacing the prior unconditional hybrid retrieval pipeline with a gated, ownership-enforced, intent-driven system.

All diagrams corresponding to this design are in:
- [`docs/diagrams/mmd/diagnosis-decision-engine.mmd`](diagrams/mmd/diagnosis-decision-engine.mmd)
- [`docs/diagrams/mmd/evidence-validation-pipeline.mmd`](diagrams/mmd/evidence-validation-pipeline.mmd)

---

## 2. End-to-End Request Lifecycle

1. **API Entry & Authentication** ([`src/app/api/diagnosis/generate/route.ts`](../../src/app/api/diagnosis/generate/route.ts))
   - Resolves the authenticated student (`resolveAuthenticatedUserId(req)` via JWT or NextAuth session, never trusting raw unverified query parameters when an authenticated session is present).
   - Opens an SSE stream (`text/event-stream`) emitting stage progress (`routing` → `reading` → `classify` → `searching` → `graph` → `generate` → `verify` → `accept`).
   - Invokes `generateDiagnosisV2` and catches `DatabaseGateError` to return HTTP `503` distinctly from empty practice history.

2. **Mandatory History Validation Gate** ([`src/lib/diagnosis/history-gate.ts`](../../src/lib/diagnosis/history-gate.ts))
   - Queries Prisma/Neon `SubmissionEvent` scoped strictly to `{ where: { userId } }` **before** invoking any embeddings, vector search, external datasets, web research, or LLM calls.
   - Returns one of three explicit states:
     - `eligible`: Hydrates per-problem summaries (`attemptCount`, `acceptedCount`, `failedCount`, `hasAccepted`, `effectiveStatus`) and full submission records.
     - `no_history`: Halts immediately and returns `NO_HISTORY_GATE_MESSAGE` (*"You do not have any coding practice history yet. Complete a coding problem and submit your solution to unlock AI Diagnosis."*) with zero LLM, embedding, or external calls.
     - `db_error`: Propagates as `DatabaseGateError` (HTTP `503`) so transient Neon connection errors are never misreported as empty history.

3. **Problem Entity Resolution** ([`src/lib/diagnosis/problem-resolver.ts`](../../src/lib/diagnosis/problem-resolver.ts))
   - Resolves problems deterministically rather than relying on vector similarity alone, combining student submissions, `Problem`, `LeetcodeProblem`, `ExternalDocument`, and `CANONICAL_REFERENCE_PROBLEMS`.
   - Matching order:
     1. Platform-specific ID (`#322`, `LC 322`, `leetcode 11`, `problem 2`)
     2. Exact canonical slug (`coin-change`, `container-with-most-water`)
     3. Normalized & exact problem title matching
     4. Controlled fuzzy matching (Damerau-Levenshtein similarity + token overlap, flagging close collisions with `isAmbiguous: true`)
     5. Conversation context anaphora resolution (`"that problem"`, `"it"`)
   - Separates conceptual references (`"Explain binary search"` → `mentionIntent: 'conceptual'`) from personal/submission queries (`"Why did I fail Coin Change?"` → `mentionIntent: 'submission_or_problem'`).
   - Enforces ownership classification: `student_attempted` vs `external_unattempted`.

4. **Diagnosis Decision Engine** ([`src/lib/diagnosis/decision-engine.ts`](../../src/lib/diagnosis/decision-engine.ts))
   - Runs lightweight deterministic rules first; falls back to Groq intent classification only on longer ambiguous utterances without clear pattern signals.
   - Classifies across 10 canonical `DecisionIntent` values and supports `isMixedIntent` combinations:

| Intent | Action | Permitted Sources |
|---|---|---|
| `NO_SUBMISSION_HISTORY` | `no_history` | None (halts immediately) |
| `UNATTEMPTED_PROBLEM_DIAGNOSIS` | `insufficient_evidence` | None (returns refusal; zero fabrication) |
| `AMBIGUOUS_QUESTION` | `clarify` | Candidate clarification options |
| `PERSONAL_CODING_HISTORY` | `answer` | `student_submissions` only |
| `LEARNING_PROGRESS` | `answer` | `student_submissions` only |
| `PERSONAL_FAILURE_DIAGNOSIS` | `answer` | `student_submissions`, `failure_graph`, `verified_failure_history` |
| `PERSONAL_WEAKNESSES` | `answer` | `student_submissions`, `verified_failure_history`, `failure_graph` |
| `GENERAL_TECHNICAL_QUESTION` | `answer` | `internal_technical_knowledge` (plus web only for non-standard concepts or explicit link requests) |
| `PERSONALISED_RECOMMENDATIONS` | `answer` | `student_submissions`, `verified_failure_history`, `failure_graph`, `external_datasets` |
| `EXTERNAL_RESEARCH` | `answer` | `external_datasets` and/or `external_web_research` |

5. **Gated Retrieval & Legacy Graph Preservation** ([`src/lib/diagnosis/generator-v2.ts`](../../src/lib/diagnosis/generator-v2.ts))
   - Personal submissions ([`historical-retrieval.ts`](../../src/lib/diagnosis/historical-retrieval.ts)): combines Okapi BM25, zero-mean signed feature cosine similarity, outcome weighting, recency, and feedback weights while enforcing `ownerUserId === userId` and supporting multiple attempts per problem (`includeMultipleAttemptsPerProblem`).
   - Failure intelligence graph (`computeWeaknessPageRank` in [`src/lib/graph/pagerank.ts`](../../src/lib/graph/pagerank.ts)): preserved intact and executed only when `decision.shouldUseFailureGraph` is true.
   - External datasets ([`external-retrieval.ts`](../../src/lib/rag/external-retrieval.ts)): runs only when `decision.shouldUseExternalDatasets` is true, combining pgvector / zero-mean cosine, BM25, Reciprocal Rank Fusion (RRF), adaptive thresholding, MMR diversity, and `excludeSlugs` filtering (e.g., excluding already-accepted problems on recommendations).
   - Web research ([`web-search.ts`](../../src/lib/search/web-search.ts), [`playwright-extractor.ts`](../../src/lib/search/playwright-extractor.ts)): runs only when `decision.shouldUseWebResearch` is true; blocks navigation/directory/root URLs and strips `<nav>`, `<header>`, `<footer>`, `<aside>`, ads, cookie notices, and course promotions before running query-support entailment validation.

6. **Evidence Relevance Gate & Priority Enforcement** ([`src/lib/diagnosis/evidence-validator.ts`](../../src/lib/diagnosis/evidence-validator.ts))
   - Validates every candidate item prior to prompt synthesis and UI emission:
     1. Ownership check (`ownerUserId === authenticatedUserId`)
     2. Provenance validity (`sourceId`, safe public URL via `isSafePublicUrl`)
     3. Prompt injection scanning & sanitization (`detectAndSanitizePromptInjection`)
     4. Problem identity & topic/concept alignment (rejecting high-similarity distractors when concept/topic support is absent)
     5. Duplicate removal (`deduplicateItems`) and MMR diversity (`applyMMR`)
     6. Post-retrieval sufficiency assessment (`isSufficient`)
   - Priority order for personalized answers:
     1. Verified student submissions
     2. Exact problem and failure evidence
     3. Existing failure intelligence graph
     4. Relevant external datasets
     5. External technical research

7. **Response Grounding, Verification & Telemetry**
   - Pure deterministic summaries (`PERSONAL_CODING_HISTORY`, `LEARNING_PROGRESS`) are synthesized deterministically from verified DB summaries with zero LLM calls.
   - Analytical answers separate `responseSections` into `verifiedFacts`, `diagnosticHypotheses`, `generalExplanation`, and `recommendationsNotice`.
   - [`src/lib/diagnosis/answer-verifier.ts`](../../src/lib/diagnosis/answer-verifier.ts) applies bounded self-correction (`<= 2` cycles) and enforces claim grounding.
   - [`src/lib/diagnosis/telemetry.ts`](../../src/lib/diagnosis/telemetry.ts) uses a `globalThis`-backed `AsyncLocalStorage` tracker to emit `executionTelemetry` (`llmCalls`, `embeddingCalls`, `dbQueries`, `externalDatasetCalls`, `webResearchCalls`, `totalTokens`, `latencyMs`) inside `DynamicQueryDiagnosis`.

8. **Conditional Frontend Evidence Rendering**
   - [`DynamicExplanationPanel.tsx`](../../src/components/diagnosis/panels/DynamicExplanationPanel.tsx) renders clearly separated cards for **Verified Personal Facts**, **Diagnostic Hypotheses**, and **Recommended Problems (Not Yet Attempted)**, omitting recommendations and external indicators when unused or gated.
   - [`DynamicRAGEvidencePanel.tsx`](../../src/components/diagnosis/panels/DynamicRAGEvidencePanel.tsx) hides empty sections, omits personal cards on unrequested queries, distinguishes attempted vs recommended items, and displays `"Retrieval Match: XX%"` rather than implying similarity is answer confidence.
