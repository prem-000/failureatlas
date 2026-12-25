# Praxis — Deployment, Free-Tier Usage, and Rollback Guide

> **Scope**: Vercel (Hobby/Node runtime) + Neon PostgreSQL (`pgvector`) + Groq free tier. Target additional infrastructure cost: **₹0/month**.

## 1. Environment Variables

Ensure the following variables are configured in Vercel Project Settings (never commit secrets or paste real values into documentation):

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | Neon PostgreSQL pooled connection string (`sslmode=require`) |
| `JWT_SECRET` | Yes | Secret for signing/verifying JWT Bearer tokens |
| `GROQ_API_KEY` | Yes (for LLM synthesis) | Groq API key (`qwen/qwen3.8-27b` active fallback default; do not force deprecated `llama-3.3-70b-versatile` or `llama-3.1-8b-instant`) |
| `ENABLE_PERSONAL_MEMORY` | Optional (default `true`) | Global kill-switch for personal memory retrieval/writes (per-student opt-in still defaults to `false`) |
| `USE_MOCK_EMBEDDINGS` | Optional (`true`) | Uses deterministic zero-mean 1536-dim signed feature hashing with zero external embedding quota spend |
| `CRON_SECRET` | Recommended | Bearer secret authorizing `GET/POST /api/cron/memory-jobs` batch processing |

## 2. Database Migration Procedure

Do **not** run `prisma migrate dev` or `prisma db push --force-reset` against the live Neon database (it predates `_prisma_migrations`). Instead:

1. Validate Prisma schema: `npx prisma validate`
2. Verify UP + `vector(1536)` + DOWN rollback in isolated schema `praxis_mig_test`:
   `npx tsx scripts/verify-memory-migrations.ts`
3. Apply safe additive `CREATE TABLE IF NOT EXISTS` migrations to `public`:
   `npx tsx scripts/verify-memory-migrations.ts --apply`
4. Regenerate Prisma client (stop running `next dev` / `next build` on Windows if DLL lock occurs):
   `npx prisma generate`

## 3. Rollback Plan

### Instant Application Rollback (Zero Data Loss)
Set `ENABLE_PERSONAL_MEMORY=false` in Vercel Environment Variables and redeploy (or roll back to the previous Vercel deployment). The mandatory no-history gate remains enforced independently of `ENABLE_PERSONAL_MEMORY`, and students with eligible history continue using existing Hybrid RAG.

### Database Rollback (Isolated / Post-Backup Only)
Versioned down migrations are stored alongside each migration:
- `prisma/migrations/202612250002_learning_intelligence_bkt/down.sql`
- `prisma/migrations/202612250001_memory_foundation/down.sql`

> **Warning**: Running `down.sql` in production permanently drops the 6 new tables. Export a Neon branch/snapshot first. Existing 38 Praxis tables are untouched by both `up` and `down` migrations.

## 4. Free-Tier Cost Controls

- Zero Redis/Upstash dependency required for memory or BKT (all state resides in Neon PostgreSQL).
- Bounded memory cap: `250` active memories per student (`MAX_ACTIVE_MEMORIES_PER_STUDENT`), auto-pruning lowest-importance `short_term`/`progress` rows.
- Bounded retrieval: top `3–5` memories per request with `450ms` timeout cap.
- Single `vector(1536)` column inside `student_memories` with partial HNSW index (`WHERE "isDeleted" = false`) so deleted memories release vector storage immediately (`embeddingVector = NULL`).
- No local ML/embedding models bundled into Vercel serverless functions.
- Always confirm current Neon and Vercel free-tier quotas before production rollout:
  - https://neon.com/docs/introduction/plans
  - https://vercel.com/docs/plans/hobby
