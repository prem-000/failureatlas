# Praxis — Memory-Augmented Hybrid RAG Integration Plan

> **Implementation Record**: Tracks all three phases of the upgrade plan with acceptance criteria and verification status.

## Phase 1 — Memory Foundation

- [x] Audit repository, Neon PostgreSQL schema, providers, authentication, and Vercel runtime configuration.
- [x] Resolve Neo4j vs PostgreSQL documentation discrepancy (verified PostgreSQL-only failure graph).
- [x] Verify `mem0ai@3.3.1` compatibility (documented blockers; selected `NativeNeonMemoryAdapter`).
- [x] Confirm zero new paid dependencies (no `mem0ai`, no `@paralleldrive/cuid2`, using Node `crypto.randomUUID()`).
- [x] Prepare versioned reversible SQL migrations (`migration.sql` + `down.sql`) and verify UP + `vector(1536)` + DOWN rollback in isolated schema `praxis_mig_test`.
- [x] Apply safe additive migrations to Neon `public` schema with HNSW cosine index.
- [x] Implement `MemoryAdapter`, `NativeNeonMemoryAdapter`, `MemoryService`, extraction, validation, deduplication, ranking, retrieval, and lifecycle modules.
- [x] Enforce authenticated student ownership across `/api/memory`, `/api/memory/[id]`, `/api/memory/settings`, and `/api/cron/memory-jobs`.
- [x] Implement opt-in consent (`memoryEnabled = false`), inspect, correct, delete, delete-all, tombstones, bounded timeouts, and durable idempotent `MemoryUpdateJob`s.

## Phase 2 — Hybrid RAG Upgrade & Mandatory No-History Gate

- [x] Enforce server-side no-history gate across `POST /api/diagnosis/generate`, `POST /api/submissions/analyze`, and `POST /api/submissions/[id]/explain` independently of the memory feature flag.
- [x] Filter eligible history to persisted `SubmissionEvent` rows owned by `userId` with usable diagnostic evidence (`hasUsableDiagnosticEvidence`).
- [x] Return machine-readable `status: "NO_HISTORY"`, `code: "NO_HISTORY"`, `practiceUrl: "/problems"`, and exact user-facing notice with zero AI/provider/memory/RAG calls.
- [x] Return distinct retryable HTTP `503` error (`DATABASE_UNAVAILABLE`) on DB failure.
- [x] Add `src/lib/rag/query-rewriter.ts`, `src/lib/rag/fusion.ts`, and `src/lib/rag/compression.ts`.
- [x] Execute personal submissions, failure graph, student memory (top 3–5), and BKT mastery concurrently.
- [x] Preserve current diagnostic proof priority and frame memory strictly as untrusted learning context.
- [x] Gracefully fall back to Hybrid RAG when memory is disabled, empty, or degraded.

## Phase 3 — Learning Intelligence, UI, Benchmarking & Docs

- [x] Implement BKT (`src/lib/intelligence/knowledge-tracing.ts`) with explicit epistemic uncertainty and SM-2 spaced repetition scheduling (`src/lib/intelligence/recommendations.ts`).
- [x] Expose `GET/POST /api/intelligence/mastery`.
- [x] Build `MemoryManagementPanel`, Diagnosis modal/toggle, No-History notice card with `/problems` link + Recheck History button, Learning Context/Mastery UI panels, and Settings **Learning Memory & Privacy** tab.
- [x] Update architecture docs, schema docs, privacy docs, evaluation report, deployment guide, and Mermaid diagrams (`01`, `07`, `11`–`15`).
- [x] Pass new memory/RAG/BKT/E2E suites, TypeScript checks, ESLint (0 errors on changed/new files), 15/16 existing `tests/*.test.ts` suites (see `RAG_EVALUATION.md` for `mobile-navigation.test.ts` requiring a live server on port 3001), and reproducible 4-variant benchmark.
- [ ] Production deployment preview and user sign-off before releasing to production.
