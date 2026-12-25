-- Phase 3: Learning Intelligence (Bayesian Knowledge Tracing & Spaced Repetition)
-- Safe additive migration: creates concept_mastery table.

CREATE TABLE IF NOT EXISTS "concept_mastery" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "conceptSlug" TEXT NOT NULL,
  "conceptName" TEXT NOT NULL,
  "pKnown" DOUBLE PRECISION NOT NULL DEFAULT 0.25,
  "pInit" DOUBLE PRECISION NOT NULL DEFAULT 0.25,
  "pLearn" DOUBLE PRECISION NOT NULL DEFAULT 0.15,
  "pGuess" DOUBLE PRECISION NOT NULL DEFAULT 0.20,
  "pSlip" DOUBLE PRECISION NOT NULL DEFAULT 0.10,
  "uncertainty" DOUBLE PRECISION NOT NULL DEFAULT 0.75,
  "observationCount" INTEGER NOT NULL DEFAULT 0,
  "correctCount" INTEGER NOT NULL DEFAULT 0,
  "incorrectCount" INTEGER NOT NULL DEFAULT 0,
  "lastObservationAt" TIMESTAMP(3),
  "lastObservationSourceId" TEXT,
  "nextReviewAt" TIMESTAMP(3),
  "intervalDays" INTEGER NOT NULL DEFAULT 1,
  "easeFactor" DOUBLE PRECISION NOT NULL DEFAULT 2.5,
  "repetitions" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "concept_mastery_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "concept_mastery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "concept_mastery_userId_conceptSlug_key"
  ON "concept_mastery"("userId", "conceptSlug");

CREATE INDEX IF NOT EXISTS "concept_mastery_userId_nextReviewAt_idx"
  ON "concept_mastery"("userId", "nextReviewAt");

CREATE INDEX IF NOT EXISTS "concept_mastery_userId_pKnown_idx"
  ON "concept_mastery"("userId", "pKnown");
