-- Phase 1: Memory Foundation (Neon PostgreSQL + pgvector)
-- Safe additive migration: creates pgvector extension and 5 memory foundation tables.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS "student_memories" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "memoryType" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "normalizedKey" TEXT NOT NULL,
  "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.8,
  "importance" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  "source" TEXT NOT NULL,
  "sourceId" TEXT,
  "embeddingModel" TEXT NOT NULL DEFAULT 'signed-feature-1536',
  "embeddingVector" vector(1536),
  "lastAccessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "accessCount" INTEGER NOT NULL DEFAULT 0,
  "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  "deletedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "student_memories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "student_memories_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "student_memories_userId_isDeleted_memoryType_idx"
  ON "student_memories"("userId", "isDeleted", "memoryType");

CREATE INDEX IF NOT EXISTS "student_memories_userId_normalizedKey_idx"
  ON "student_memories"("userId", "normalizedKey");

CREATE INDEX IF NOT EXISTS "student_memories_userId_updatedAt_idx"
  ON "student_memories"("userId", "updatedAt");

CREATE INDEX IF NOT EXISTS "student_memories_embedding_hnsw_idx"
  ON "student_memories" USING hnsw ("embeddingVector" vector_cosine_ops)
  WHERE "isDeleted" = false;

CREATE TABLE IF NOT EXISTS "memory_settings" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "memoryEnabled" BOOLEAN NOT NULL DEFAULT false,
  "shortTermEnabled" BOOLEAN NOT NULL DEFAULT true,
  "episodicEnabled" BOOLEAN NOT NULL DEFAULT true,
  "semanticEnabled" BOOLEAN NOT NULL DEFAULT true,
  "proceduralEnabled" BOOLEAN NOT NULL DEFAULT true,
  "preferenceEnabled" BOOLEAN NOT NULL DEFAULT true,
  "progressEnabled" BOOLEAN NOT NULL DEFAULT true,
  "retentionDays" INTEGER NOT NULL DEFAULT 180,
  "consentGivenAt" TIMESTAMP(3),
  "consentVersion" TEXT NOT NULL DEFAULT 'v1',
  "lastDeletedAllAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "memory_settings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "memory_settings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "memory_settings_userId_key"
  ON "memory_settings"("userId");

CREATE TABLE IF NOT EXISTS "memory_evidence" (
  "id" TEXT NOT NULL,
  "memoryId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "evidenceType" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "problemSlug" TEXT,
  "verdict" TEXT,
  "summary" TEXT NOT NULL,
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.8,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "memory_evidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "memory_evidence_memoryId_fkey" FOREIGN KEY ("memoryId") REFERENCES "student_memories"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "memory_evidence_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "memory_evidence_memoryId_idx"
  ON "memory_evidence"("memoryId");

CREATE INDEX IF NOT EXISTS "memory_evidence_userId_sourceId_idx"
  ON "memory_evidence"("userId", "sourceId");

CREATE TABLE IF NOT EXISTS "memory_update_jobs" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "jobType" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "payload" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  "lastError" TEXT,
  "runAfter" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "memory_update_jobs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "memory_update_jobs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "memory_update_jobs_idempotencyKey_key"
  ON "memory_update_jobs"("idempotencyKey");

CREATE INDEX IF NOT EXISTS "memory_update_jobs_userId_status_idx"
  ON "memory_update_jobs"("userId", "status");

CREATE INDEX IF NOT EXISTS "memory_update_jobs_status_runAfter_idx"
  ON "memory_update_jobs"("status", "runAfter");

CREATE TABLE IF NOT EXISTS "memory_audits" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "memoryId" TEXT,
  "action" TEXT NOT NULL,
  "memoryType" TEXT,
  "actor" TEXT NOT NULL DEFAULT 'system',
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "memory_audits_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "memory_audits_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "memory_audits_userId_createdAt_idx"
  ON "memory_audits"("userId", "createdAt");
