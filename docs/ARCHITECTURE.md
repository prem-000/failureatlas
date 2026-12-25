# Praxis System Architecture

> **Implementation Reality Check**: As implemented in `prisma/schema.prisma`, `src/lib/graph/`, `src/lib/rag/`, and `src/lib/diagnosis/`, Praxis stores both relational submission history and the Failure Intelligence Graph in **Neon PostgreSQL (Prisma + pgvector)**, uses **Upstash Redis** for caching/rate-limiting, and runs **Groq** (`qwen/qwen3.8-27b` primary) with deterministic-first Diagnosis Chat gating (`DIAGNOSIS_DECISION_ENGINE.md`). Early design notes below mentioning Neo4j are superseded by the PostgreSQL + Prisma graph model.

## Overview

Praxis transforms competitive programming failures from isolated events into structured, actionable Learning Intelligence through a multi-layered pipeline centered around a structured failure ontology (the backbone of the system). Data flows from the capture extension through evidence extraction, root cause inference, and weakness attribution, to feed graph-based diagnostic retrieval and explanation generator engines.

## Full Pipeline Architecture

```
Chrome Extension (Manifest V3)
         │
         ▼ [Submission Capture]
Backend Ingestion & Analysis (Next.js API)
         │
         ├──────────────────────┐
         ▼                      ▼
  Analysis Layer         Analysis Layer
Code Evolution         Behavioral Signal
Analyzer               Parser
(Myers diff ·          (attempt count ·
 structural pattern)   time signals)
         │                      │
         └──────────┬───────────┘
                    ▼
             Inference Layer
     (Bayesian Root Cause Scoring ·
      Evidence Aggregation ·
      Ontology Mapping & Weakness)
                    │
                    ▼
              Storage Layer
     Practice Tracking Knowledge Graph — Neo4j
     (PageRank weakness scoring ·
      Cypher queries)
                    │
         ┌──────────┴──────────┐
         ▼                     ▼
   Retrieval Layer      Retrieval Layer
   Embedding Pipeline   Graph RAG Retrieval
   (text-embedding-3    (subgraph traversal
    · pgvector)         · k-NN · hybrid fusion)
         │                     │
         └──────────┬──────────┘
                    ▼
          Context Layer
        Context Builder
        (evidence packing ·
         prompt templating)
                    │
                    ▼
             Reasoning Layer
       Diagnosis Generation Engine
       (GPT-4o · Claude Sonnet ·
        structured reasoning)
                    │
                    ▼
          Output Layer
      Personalized Diagnosis
      (weakness summary ·
       evidence transparency)
```

## Data Flow Between Layers

### 1. Ingestion & Capture Layer → Analysis Layer

**Input**: Raw submission events from the Chrome Extension.
```json
{
  "problemId": "two-sum",
  "submissionStatus": "Wrong Answer",
  "code": "class Solution: ...",
  "timestamp": "2024-01-15T10:30:00Z",
  "runtime": 142,
  "memory": 16.2,
  "timeSpent": 1847,
  "testCasesPassed": 54,
  "totalTestCases": 57
}
```

**Output**: Structured submission data + metadata.
```json
{
  "submissionEvent": { /* submission data */ },
  "problemMetadata": {
    "difficulty": "Easy",
    "topics": ["Array", "Hash Table"],
    "constraints": "1 <= nums.length <= 10^4"
  }
}
```

### 2. Analysis Layer → Inference Layer

**Dual Fork Pattern**: Two parallel practice analysis branches process different aspects:

#### Branch A: Code Evolution Analysis
- **Myers Diff**: Compares current submission against previous attempts.
- **Structural Code Pattern Analysis**: Identifies structural changes in code logic.
- **Output**: Code change signals with confidence scores.

#### Branch B: Behavioral Signal Analysis
- **Attempt Patterns**: Analyzes submission frequency and timing.
- **Performance Signals**: Runtime/memory trend analysis.
- **Output**: Behavioral indicators with statistical significance.

**Merged Output to Inference**:
```json
{
  "codeSignals": [
    {
      "type": "boundary_change",
      "diff": "- while left < right\n+ while left <= right",
      "confidence": 0.89
    }
  ],
  "behavioralSignals": [
    {
      "type": "rapid_resubmission",
      "interval": 45,
      "confidence": 0.76
    }
  ]
}
```

### 3. Inference Layer → Storage Layer

**Input**: Combined signals + historical context.
**Processing**: Inference Layer (Bayesian root cause scoring, evidence aggregation, ontology mapping, weakness attribution).
**Output**: Confidence-scored root cause hypotheses.
```json
{
  "rootCause": "Boundary Condition Error",
  "confidence": 0.91,
  "evidence": [
    "off-by-one in loop bounds",
    "single-element test case failure"
  ],
  "alternativeHypotheses": [
    {
      "rootCause": "Algorithm Selection Mistake",
      "confidence": 0.23
    }
  ]
}
```

The system maps the relationships primarily through the evidence bridge:
$$\text{FailureEvent} \xrightarrow{\text{HAS\_EVIDENCE}} \text{Evidence} \xrightarrow{\text{SUGGESTS}} \text{RootCause} \xrightarrow{\text{INDICATES}} \text{Weakness} \xrightarrow{\text{ADDRESSED\_BY}} \text{LearningStrategy}$$

### 4. Storage Layer → Retrieval Layer

**Dual Fork Pattern**: Two parallel retrieval branches:

#### Branch A: Embedding Pipeline
- **Text Embedding**: Converts failure descriptions to vectors using OpenAI text-embedding-3.
- **Vector Storage**: Stores in PostgreSQL with pgvector.
- **k-NN Search**: Finds semantically similar past failures.

#### Branch B: Graph RAG Retrieval
- **Subgraph Traversal**: Neo4j Cypher queries to find related failures.
- **PageRank Scoring**: Identifies highest-impact weakness nodes.
- **Relationship Analysis**: Traces failure patterns across problem types.

**Hybrid Fusion**: Combines semantic similarity + graph relationships.

### 5. Retrieval Layer → Context Layer

**Input**: Retrieved similar failures + graph relationships.
**Processing**: Evidence aggregation + prompt templating.
**Output**: Structured context for reasoning.

### 6. Context Layer → Reasoning Layer

**Input**: Evidence-packed prompt with failure context.
**Processing**: Structured diagnostic reasoning via the Diagnosis Decision Engine, validated evidence bundle, deterministic context-aware Mermaid planner (`src/lib/diagnosis/mermaid-planner.ts`), Groq / LLM synthesis (when warranted), and bounded self-correction (`answer-verifier.ts`).
**Output**: Personalized diagnosis in Markdown with code blocks, diagnostic evidence links, and inline Mermaid fenced code blocks (` ```mermaid `) automatically generated when context warrants a diagram (personalised practice recommendations, learning roadmaps, failure reasoning, algorithm explanations, concept dependencies, multi-step strategies, and architecture) while omitting diagrams on simple factual/counting questions and non-answer gates (`no_history`, `insufficient_evidence`, `clarify`). Verified deterministic diagrams require zero extra LLM calls and explicitly separate `[Verified]`, `[Hypothesis]` / `[Graph Signal]`, and `[External Not Attempted]` nodes.

---

## Technology Choices and Justifications

### Frontend Layer
- **Next.js 16**: React-based framework with App Router and API routes for unified development.
- **TypeScript**: Type safety for complex data structures and API contracts.
- **Tailwind CSS**: Dark-first visual styling with CSS variables.
- **React Flow**: Interactive visualizer powering the dedicated Graph Explorer / failure graph and roadmap views (`/graph` and landing visualization).
- **Mermaid (Strict Safe Mode)**: Sole diagram format inside Diagnosis Chat (`/diagnosis`), planned context-aware via `mermaid-planner.ts` (zero keyword-only gating), persisted inside `sessionStorage` conversation entries, deduplicated in `DiagnosisMarkdown.tsx`, and rendered inline via `SafeMermaidDiagram.tsx` (`securityLevel: 'strict'`, `htmlLabels: false`, DOM + SSR SVG sanitization, readable source fallback for invalid diagrams, and monotonic SVG render IDs for React StrictMode safety). No interactive canvas or React Flow inside Diagnosis Chat.

### Data Processing Layer
- **Node.js**: JavaScript runtime for unified language across frontend/backend.
- **Myers Algorithm**: Standard diff algorithm with O(ND) complexity for code comparison.
- **Structural Code Pattern Analysis**: Heuristic regex-based extraction for semantic changes in control structures.

### Storage Layer
- **PostgreSQL + Prisma**: ACID-compliant relational storage for submission data.
- **Neo4j**: Purpose-built graph database hosting the failure ontology taxonomy and connections.
- **pgvector**: PostgreSQL extension for efficient vector similarity search.

### AI/ML Layer
- **OpenAI text-embedding-3**: State-of-the-art embeddings for semantic similarity.
- **GPT-4o + Claude Sonnet**: Multiple LLM providers for reasoning redundancy.
- **Bayesian Classification**: Probabilistic inference for root cause confidence scoring.

### Browser Layer
- **Chrome Extension Manifest V3**: Modern extension platform with improved security.
- **Content Scripts**: DOM injection for seamless LeetCode submission capture.

---

## DAG Structure

The Praxis pipeline forms a Directed Acyclic Graph with these key characteristics:

1. **Entry Points**: Chrome Extension capture node.
2. **Parallel Processing**: Dual forks at Analysis and Retrieval layers.
3. **Convergence Points**: Inference Layer and Context Builder merge parallel streams.
4. **Terminal Nodes**: Personalized Diagnosis output.

**Critical Path**: Capture → Ingestion → Analysis → Inference → Graph → RAG Retrieval → Context → Diagnosis Generation → Explanation

**Parallelizable Paths**:
- Code Evolution + Behavioral Analysis (can run concurrently).
- Embedding Search + Graph Traversal (can run concurrently).

---

## Dual-Fork Pattern Details

### Analysis Fork
```
Input: Raw Submission
    │
    ├─── Code Evolution Branch
    │    ├── Myers Diff
    │    ├── Structural Code Pattern Analysis  
    │    └── Edit Distance
    │
    └─── Behavioral Branch
         ├── Attempt Analysis
         ├── Timing Analysis
         └── Performance Analysis
    │
    └──→ Signal Fusion → Inference Layer
```

### Retrieval Fork
```
Input: Root Cause + Historical Context
    │
    ├─── Semantic Branch
    │    ├── Text Embedding
    │    ├── Vector Storage
    │    └── k-NN Search
    │
    └─── Graph Branch
         ├── Cypher Queries
         ├── Subgraph Traversal
         └── PageRank Scoring
    │
    └──→ Hybrid Fusion → Context Builder
```

---

## Neo4j Subgraph Structure

```
Problem Nodes (P)
    │
    ▼ [TRIGGERED]
FailureEvent Nodes (F)
    │
    ▼ [HAS_EVIDENCE]
Evidence Nodes (E)
    │
    ▼ [SUGGESTS]
RootCause Nodes (R)
    │
    ▼ [INDICATES]
Weakness Nodes (W)
    │
    ▼ [ADDRESSED_BY]
LearningStrategy Nodes (L)

Cross-connections:
- (P)-[SIMILAR_TO]-(P)
- (F)-[FOLLOWS]-(F) 
- (W)-[RELATED_TO]-(W)
- (R)-[CO_OCCURS]-(R)
```

**Subgraph Queries**: When diagnosing a new failure, the system extracts 2-3 hop neighborhoods around related Problem and Weakness nodes, creating focused subgraphs that capture relevant failure patterns without overwhelming the retrieval context.

---

## Performance Characteristics

- **Ingestion Latency**: <200ms for submission capture.
- **Analysis Processing**: 1-3 seconds for dual-fork analysis.
- **Graph Traversal**: <500ms for 3-hop subgraph queries.
- **LLM Reasoning**: 2-8 seconds depending on context size.
- **End-to-End Latency**: 5-15 seconds for complete diagnosis.

---

## Scalability Considerations

- **Horizontal Scaling**: Analysis and Retrieval forks can be distributed across multiple workers.
- **Database Sharding**: Neo4j can be partitioned by user or problem type.
- **Caching Strategy**: Embeddings and PageRank scores cached for performance.
- **Rate Limiting**: API endpoints protected against abuse while maintaining responsiveness.


---

## 2026 Implementation Update — Diagnosis Decision Engine & Evidence Pipeline

The Retrieval & Reasoning layers in Diagnosis Chat (`src/lib/diagnosis/generator-v2.ts`) operate through an explicit deterministic-first decision gate before invoking vector search, external datasets, web scraping, or LLM synthesis:

1. **History Validation Gate (`src/lib/diagnosis/history-gate.ts`)**: Verifies `SubmissionEvent` records scoped by authenticated `userId` prior to embeddings or LLM calls. Empty history returns a deterministic no-history response (`0` LLM / `0` embedding / `0` external calls); connection errors throw `DatabaseGateError` (HTTP `503`).
2. **Problem Entity Resolution (`src/lib/diagnosis/problem-resolver.ts`)**: Resolves problems via platform ID (`#322`), canonical slug (`coin-change`), exact/normalized title, Damerau-Levenshtein fuzzy match with ambiguity detection, and conversation context anaphora, separating student-attempted problems from external/unattempted problems.
3. **Decision Engine (`src/lib/diagnosis/decision-engine.ts`)**: Classifies 10 intents (`DecisionIntent`) plus mixed-intent queries and enforces a strict per-intent source permission matrix (`student_submissions`, `failure_graph`, `verified_failure_history`, `internal_technical_knowledge`, `external_datasets`, `external_web_research`).
4. **Evidence Relevance Gate (`src/lib/diagnosis/evidence-validator.ts`)**: Filters retrieved candidates for strict `ownerUserId` ownership, safe public URLs, prompt injection neutralization, problem/concept alignment, deduplication, and MMR diversity before LLM generation and conditional UI rendering.

See [`DIAGNOSIS_DECISION_ENGINE.md`](DIAGNOSIS_DECISION_ENGINE.md) and [`DIAGNOSIS_EVALUATION_REPORT.md`](DIAGNOSIS_EVALUATION_REPORT.md) for architecture diagrams and measured metrics.


---

## Memory-Augmented Hybrid RAG & Mandatory No-History Gate (Verified Upgrade)

> **Status**: Verified in repository (`src/lib/memory/`, `src/lib/rag/`, `src/lib/intelligence/`, `prisma/migrations/`).

### Layer Flow Update
1. **Authentication & Ownership Gate**: `resolveAuthenticatedStudentId` derives `userId` strictly from verified JWT, `X-API-Key`, or `auth-token` cookie.
2. **Mandatory No-History Gate (`src/lib/diagnosis/history-gate.ts`)**: Runs server-side BEFORE LLM, embeddings, memory, semantic retrieval, or graph retrieval on `POST /api/diagnosis/generate`, `POST /api/submissions/analyze`, and `POST /api/submissions/[id]/explain`. Requires ≥ 1 persisted `SubmissionEvent` with usable diagnostic evidence (`hasUsableDiagnosticEvidence`). Returns deterministic `status: "NO_HISTORY"` / `code: "NO_HISTORY"` when empty, or retryable HTTP `503` (`DATABASE_UNAVAILABLE`) on DB error.
3. **Concurrent Retrieval Branches (`src/lib/diagnosis/generator-v2.ts`)**: After passing the gate, runs personal submission lookup, PostgreSQL failure graph PageRank, opt-in student memory retrieval (`NativeNeonMemoryAdapter` via `pgvector` HNSW), and BKT concept mastery snapshot concurrently.
4. **Query Rewriting, RRF Fusion & Compression**: Resolves follow-ups (`query-rewriter.ts`), fuses branches with strict non-spoofing evidence priority (`fusion.ts`), and compresses within token budget while fencing memory inside `<untrusted_student_memory_context>` (`compression.ts`).
5. **Durable Serverless Memory Updates**: Persists idempotent `MemoryUpdateJob` rows in Neon PostgreSQL and flushes within bounded timeout before HTTP response completes; leftover jobs run via `/api/cron/memory-jobs`.

See [MEMORY_ARCHITECTURE.md](MEMORY_ARCHITECTURE.md), [MEMORY_SCHEMA.md](MEMORY_SCHEMA.md), [MEMORY_PRIVACY.md](MEMORY_PRIVACY.md), [RAG_EVALUATION.md](RAG_EVALUATION.md), and [DEPLOYMENT.md](DEPLOYMENT.md).

---

## Topic Explorer Modular Curriculum & Drill-Down Tree (`/graph`)

The **Topic Explorer** tab inside `/graph` operates strictly client-side with zero runtime LLM calls and zero additional API requests for curriculum structure:

- **Modular Data Layer (`src/lib/dsa-roadmap/`)**:
  - `curriculum-types.ts`: Strict TypeScript interfaces for `TopicNode`, `PracticeProblem`, `LearningResourceRef`, `ComplexityInfo`, `ProposedDomain`, and `CurriculumStats`.
  - `catalog-sources.ts`: 11 primary curriculum references (`CURRICULUM_SOURCES`) and `PROPOSED_DOMAINS` holding Mathematics & Number Theory and Computational Geometry as `proposed_not_enabled`.
  - `domains/foundations.ts`, `domains/intermediate.ts`, `domains/advanced.ts`: 92 expanded patterns across the 12 original main domains (all 47 original subtopic IDs preserved) and 417 unique canonical practice problem references.
  - `topic-data.ts`: Indexed aggregator exposing deterministic O(1)/O(n) lookups (`getCrossLinkedPatternsForTopic`, `getPrerequisiteTopics`, `getDependentTopics`, `filterMainTopics`, `filterPatternsForTopic`, `getCurriculumStats`).
- **Deterministic Tree Layout & Rendering**:
  - `src/lib/dsa-roadmap/tree-layout.ts` builds memoized React Flow graphs with Dagre LR layout on desktop (`>= 900px`) and deterministic vertical indented spine layout on mobile (`< 900px`), grouping multi-tier domains into Foundation / Intermediate / Advanced branches plus a Cross-Topic Links branch.
  - `src/app/graph/components/ExplorerTreeNode.tsx` renders memoized nodes using existing Praxis theme tokens.
  - `src/app/graph/components/TopicExplorerTab.tsx` hides the main-topic catalogue upon domain selection, renders the drill-down tree alongside the live practice panel (desktop left pane / mobile bottom sheet), preserves `Solve in Praxis` links, and overlays authenticated submission status from `useSubmissionsList` without classifying external recommendations as attempted.

See [`DSA_CURRICULUM.md`](DSA_CURRICULUM.md), [`DSA_CURRICULUM_SOURCES.md`](DSA_CURRICULUM_SOURCES.md), and [`TOPIC_EXPLORER_PROGRESS.md`](TOPIC_EXPLORER_PROGRESS.md).
