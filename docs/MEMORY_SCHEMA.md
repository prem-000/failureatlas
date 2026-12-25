# Praxis — Memory & Learning Intelligence Schema

> **Status**: Versioned additive migrations verified UP + `vector(1536)` + DOWN rollback in isolated schema `praxis_mig_test` and applied to Neon PostgreSQL `public` schema.

## 1. Existing Storage Verification

- Database: Neon PostgreSQL `18.7` (`neondb`)
- Vector Extension: `pgvector` (`vector` version `0.8.6`)
- Graph Storage: PostgreSQL via Prisma (`SystemicWeakness`, `RootCauseHypothesis`, `SubmissionEvent`). **Neo4j is not used** in this repository.
- Migrations: `prisma/migrations/migration_lock.toml`, `202612250001_memory_foundation/` (`migration.sql` + `down.sql`), and `202612250002_learning_intelligence_bkt/` (`migration.sql` + `down.sql`).

> **Note**: Because the live Neon database predated `_prisma_migrations`, migrations use safe idempotent `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` statements rather than destructive resets. Re-verify anytime via `npx tsx scripts/verify-memory-migrations.ts`.

## 2. Entity Summary

### `student_memories` (`StudentMemory`)
Stores persistent personal memories with a single inline `vector(1536)` column (no duplicate vector table).
- **Ownership & Isolation**: `userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- **Indexes**:
  - `student_memories_userId_isDeleted_memoryType_idx`
  - `student_memories_userId_normalizedKey_idx`
  - `student_memories_userId_updatedAt_idx`
  - `student_memories_embedding_hnsw_idx` — partial HNSW cosine index (`WHERE "isDeleted" = false`)
- **Soft-Delete Tombstone**: `isDeleted BOOLEAN`, `deletedAt TIMESTAMP(3)` (content scrubbed to `'[deleted]'`, `metadata = '{}'`, `embeddingVector = NULL`).

### `memory_settings` (`MemorySettings`)
Per-student consent and retention configuration (`userId` unique FK).
- `memoryEnabled` defaults to `false` (opt-in required).
- Granular per-type toggles: `shortTermEnabled`, `episodicEnabled`, `semanticEnabled`, `proceduralEnabled`, `preferenceEnabled`, `progressEnabled`.
- `retentionDays` (default `180`, clamped `7..730`).
- `lastDeletedAllAt` tombstone timestamp blocking stale pre-deletion jobs.

### `memory_evidence` (`MemoryEvidence`)
Links each memory to its verified source (`submission`, `diagnosis`, `failure_explanation`, `code_diff`, `user_statement`, `bkt_observation`).
- Cascade-deleted when parent memory or user is deleted.
- Indexed on `(memoryId)` and `(userId, sourceId)`.

### `concept_mastery` (`ConceptMastery`)
Stores Bayesian Knowledge Tracing (`pKnown`, `pInit`, `pLearn`, `pGuess`, `pSlip`, `uncertainty`) and SM-2 spaced repetition scheduling (`nextReviewAt`, `intervalDays`, `easeFactor`, `repetitions`).
- Unique constraint: `(userId, conceptSlug)`.
- Idempotency field: `lastObservationSourceId`.

### `memory_update_jobs` (`MemoryUpdateJob`)
Durable serverless job queue preventing lost or untracked post-response updates.
- `idempotencyKey` (`UNIQUE`) prevents duplicate updates on retries.
- `status`: `'pending' | 'processing' | 'completed' | 'failed' | 'cancelled'`.
- Bounded retries (`maxAttempts = 3`) with exponential backoff via `runAfter`.

### `memory_audits` (`MemoryAudit`)
Minimal operational metadata (`opt_in`, `opt_out`, `settings_update`, `create`, `update`, `correct`, `delete`, `delete_all`, `retrieve`, `skip_tombstone`). Never stores raw secrets or full code submissions.

## 3. Embedding Dimensions

All vectors stored in `student_memories.embeddingVector` use `1536` dimensions (`embeddingModel = "signed-feature-1536"`), matching `src/lib/embeddings/pipeline.ts` (`computeSignedFeatureVector`) and existing `external_chunks.vector_embedding` (`vector(1536)`).
