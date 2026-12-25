-- Rollback Phase 1: Memory Foundation
-- WARNING: drops all student memory tables in the active schema. Do not run in production without backup.

DROP INDEX IF EXISTS "memory_audits_userId_createdAt_idx";
DROP TABLE IF EXISTS "memory_audits" CASCADE;

DROP INDEX IF EXISTS "memory_update_jobs_status_runAfter_idx";
DROP INDEX IF EXISTS "memory_update_jobs_userId_status_idx";
DROP INDEX IF EXISTS "memory_update_jobs_idempotencyKey_key";
DROP TABLE IF EXISTS "memory_update_jobs" CASCADE;

DROP INDEX IF EXISTS "memory_evidence_userId_sourceId_idx";
DROP INDEX IF EXISTS "memory_evidence_memoryId_idx";
DROP TABLE IF EXISTS "memory_evidence" CASCADE;

DROP INDEX IF EXISTS "memory_settings_userId_key";
DROP TABLE IF EXISTS "memory_settings" CASCADE;

DROP INDEX IF EXISTS "student_memories_embedding_hnsw_idx";
DROP INDEX IF EXISTS "student_memories_userId_updatedAt_idx";
DROP INDEX IF EXISTS "student_memories_userId_normalizedKey_idx";
DROP INDEX IF EXISTS "student_memories_userId_isDeleted_memoryType_idx";
DROP TABLE IF EXISTS "student_memories" CASCADE;
