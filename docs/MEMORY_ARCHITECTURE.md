# Praxis — Memory Architecture

> **Status**: Implemented and verified against live Neon PostgreSQL `18.7` with `pgvector 0.8.6`.

## 1. Design Principles

1. **Zero additional infrastructure cost (₹0/month)**: Runs completely on Vercel (Node runtime) and existing Neon PostgreSQL + `pgvector`. No Redis hosting additions, no Docker servers, no Neo4j, and no local embedding model weights inside serverless functions.
2. **Memory is context, never diagnostic proof**: Personal memories personalize explanations and surface prior patterns, but the existing PostgreSQL failure graph (`SystemicWeakness`, `RootCauseHypothesis`, `SubmissionEvent`) and current code evidence remain the sole proof of a current bug.
3. **Mandatory no-history gate executes first**: New accounts without at least one persisted `SubmissionEvent` carrying usable diagnostic evidence receive deterministic `NO_HISTORY` with zero LLM, embedding, memory, semantic, graph, or external calls.
4. **Provider-independent facade**: `MemoryService` (`src/lib/memory/service.ts`) delegates to `MemoryAdapter` (`src/lib/memory/client.ts`).
5. **Opt-in by default**: `MemorySettings.memoryEnabled` defaults to `false`.

## 2. Mem0 OSS Compatibility Audit (`mem0ai@3.3.1`)

Pre-install inspection of `mem0ai@3.3.1` (`dist/oss/index.mjs`) confirmed incompatibilities with Vercel Node serverless + Neon pooled PostgreSQL + Praxis's zero-cost providers:

- **Native SQLite import**: Top-level static ESM `import Database from "better-sqlite3"` inside `vector_stores/memory.ts` and `storage/SQLiteManager.ts`, loaded even when `vectorStore.provider` is `"pgvector"` and `disableHistory: true`.
- **Unpooled Neon connection risk**: `PGVector` constructor runs unawaited `this.initialize().catch(console.error)` and instantiates an unpooled `new pg.Client()`.
- **Schema mismatch**: Reads `config.embeddingModelDims` instead of `dimension` (`vector(NaN)` risk) and stores `user_id` inside JSONB payload instead of an indexed FK column.
- **Provider bypass**: `GroqLLM` requires `groq-sdk`, defaults to deprecated `llama3-70b-8192`, and bypasses `MultiKeyGroqClient` + `telemetry.ts`.
- **Default telemetry**: `MEM0_TELEMETRY` defaults to enabled (PostHog).

**Decision**: `NativeNeonMemoryAdapter` is the verified primary adapter using Prisma + parameterized `pgvector` SQL (`vector(1536)` + partial HNSW index).

## 3. Memory Types

| Type | Contents | Decay Half-Life (`λ/day`) |
|---|---|---|
| `short_term` | Active session debugging context | `0.35` (~2 days) |
| `episodic` | Verified past failures and Accepted submissions | `0.04` (~17 days) |
| `semantic` | Recurring concept gaps backed by root-cause evidence | `0.025` (~28 days) |
| `procedural` | Debugging strategies reported by the student | `0.01` (~69 days) |
| `preference` | Explicit language and explanation style preferences | `0.002` (~346 days) |
| `progress` | Verified mastery milestones / Accepted topic outcomes | `0.03` (~23 days) |

## 4. Backend Module Map

- `src/lib/memory/types.ts` — Canonical TypeScript interfaces and enums.
- `src/lib/memory/client.ts` — `MemoryAdapter` contract, `NativeNeonMemoryAdapter`, `getMem0CompatibilityReport()`.
- `src/lib/memory/extraction.ts` — Selective extraction excluding greetings, secrets, API keys, emails, phone numbers, and card-like digits.
- `src/lib/memory/validation.ts` — Requires verifiable evidence provenance for episodic/semantic/progress memories and blocks prompt injection and ungrounded verdict claims.
- `src/lib/memory/deduplication.ts` — Exclusive preference override (`exclusiveGroup`), exact `normalizedKey`, cosine (`>= 0.86`) / Jaccard (`>= 0.78`) merge, and deletion tombstone checks.
- `src/lib/memory/ranking.ts` — Weighted scoring (`0.52 * semantic + 0.20 * expDecay + 0.16 * importance + 0.12 * confidence`) + Maximal Marginal Relevance (`λ = 0.72`) + `<untrusted_student_memory_context>` framing.
- `src/lib/memory/retrieval.ts` — Feature-flag (`ENABLE_PERSONAL_MEMORY`), opt-in enforcement, concurrent `pgvector` + preference fetch, bounded timeout (`450ms` default), graceful degraded fallback.
- `src/lib/memory/lifecycle.ts` — Opt-in/out, inspect, correct, delete, delete-all, quota pruning (`250` active memories/student), and durable `MemoryUpdateJob` queue + bounded serverless worker.
- `src/lib/memory/service.ts` — `MemoryService` facade used by API routes and `generator-v2.ts`.

## 5. Serverless-Safe Durable Writes

Vercel serverless responses must not rely on untracked background promises. `MemoryService.enqueueAndFlush` persists an idempotent `MemoryUpdateJob` row in Neon PostgreSQL and drains pending jobs for that student within a bounded timeout (`1200–1800ms`) before the HTTP response finishes. Any remaining jobs are processed safely via `GET/POST /api/cron/memory-jobs` (authenticated by `CRON_SECRET`, `x-vercel-cron`, or student session).

## 6. Architecture Diagrams

- [11-memory-architecture.mmd](diagrams/mmd/11-memory-architecture.mmd)
- [12-memory-augmented-rag.mmd](diagrams/mmd/12-memory-augmented-rag.mmd)
- [13-memory-lifecycle.mmd](diagrams/mmd/13-memory-lifecycle.mmd)
- [15-memory-isolation.mmd](diagrams/mmd/15-memory-isolation.mmd)
