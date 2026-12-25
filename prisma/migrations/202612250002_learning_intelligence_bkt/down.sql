-- Rollback Phase 3: Learning Intelligence
-- WARNING: drops concept_mastery table in the active schema.

DROP INDEX IF EXISTS "concept_mastery_userId_pKnown_idx";
DROP INDEX IF EXISTS "concept_mastery_userId_nextReviewAt_idx";
DROP INDEX IF EXISTS "concept_mastery_userId_conceptSlug_key";
DROP TABLE IF EXISTS "concept_mastery" CASCADE;
