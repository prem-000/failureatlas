import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

function loadEnvIfNeeded(): void {
  if (process.env.DATABASE_URL) return;
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

function splitSqlStatements(sql: string): string[] {
  const withoutLineComments = sql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  return withoutLineComments
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

const EXPECTED_TABLES = [
  'student_memories',
  'memory_settings',
  'memory_evidence',
  'memory_update_jobs',
  'memory_audits',
  'concept_mastery',
];

async function run() {
  loadEnvIfNeeded();
  const applyToPublic = process.argv.includes('--apply');
  const prisma = new PrismaClient();

  try {
    const m1Up = splitSqlStatements(
      fs.readFileSync(
        path.resolve(process.cwd(), 'prisma/migrations/202612250001_memory_foundation/migration.sql'),
        'utf8'
      )
    );
    const m1Down = splitSqlStatements(
      fs.readFileSync(
        path.resolve(process.cwd(), 'prisma/migrations/202612250001_memory_foundation/down.sql'),
        'utf8'
      )
    );
    const m2Up = splitSqlStatements(
      fs.readFileSync(
        path.resolve(process.cwd(), 'prisma/migrations/202612250002_learning_intelligence_bkt/migration.sql'),
        'utf8'
      )
    );
    const m2Down = splitSqlStatements(
      fs.readFileSync(
        path.resolve(process.cwd(), 'prisma/migrations/202612250002_learning_intelligence_bkt/down.sql'),
        'utf8'
      )
    );

    const testSchema = 'praxis_mig_test';
    console.log(`[1/3] Testing reversible UP + DOWN migrations in isolated schema "${testSchema}"...`);

    await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${testSchema}" CASCADE`);
    await prisma.$executeRawUnsafe(`CREATE SCHEMA "${testSchema}"`);

    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL search_path TO "${testSchema}", public`);

      // Isolated parent table so we never touch public.users during migration testing
      await tx.$executeRawUnsafe(`
        CREATE TABLE "${testSchema}"."users" (
          "id" TEXT NOT NULL PRIMARY KEY
        )
      `);
      await tx.$executeRawUnsafe(`INSERT INTO "${testSchema}"."users" ("id") VALUES ('mig_test_user')`);

      for (const stmt of [...m1Up, ...m2Up]) {
        if (/^CREATE\s+EXTENSION/i.test(stmt)) continue; // vector is already installed in public
        await tx.$executeRawUnsafe(stmt);
      }

      const createdTables = await tx.$queryRawUnsafe<Array<{ table_name: string }>>(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY table_name`,
        testSchema
      );
      const createdSet = new Set(createdTables.map((r) => r.table_name));
      for (const expected of EXPECTED_TABLES) {
        if (!createdSet.has(expected)) {
          throw new Error(`Migration UP verification failed: missing table ${testSchema}.${expected}`);
        }
      }

      const indexes = await tx.$queryRawUnsafe<Array<{ indexname: string }>>(
        `SELECT indexname FROM pg_indexes WHERE schemaname = $1`,
        testSchema
      );
      if (!indexes.some((i) => i.indexname === 'student_memories_embedding_hnsw_idx')) {
        throw new Error('Migration UP verification failed: missing HNSW vector index');
      }

      // Exercise vector(1536) insert + cosine operator <=> + FK integrity inside isolated schema
      const zeroVec = '[' + new Array(1536).fill(0).map((_, idx) => (idx === 0 ? '1' : '0')).join(',') + ']';
      await tx.$executeRawUnsafe(
        `INSERT INTO "${testSchema}"."student_memories"
          ("id", "userId", "memoryType", "content", "normalizedKey", "source", "embeddingVector")
         VALUES ('mem_mig_1', 'mig_test_user', 'semantic', 'Binary search overflow check', 'binary_search_overflow', 'submission', $1::vector)`,
        zeroVec
      );
      const vecCheck = await tx.$queryRawUnsafe<Array<{ dist: number }>>(
        `SELECT ("embeddingVector" <=> $1::vector) AS dist FROM "${testSchema}"."student_memories" WHERE "id" = 'mem_mig_1'`,
        zeroVec
      );
      if (!vecCheck[0] || Number.isNaN(vecCheck[0].dist) || vecCheck[0].dist > 0.0001) {
        throw new Error(`Vector similarity check failed: ${JSON.stringify(vecCheck)}`);
      }

      // Execute reversible DOWN migrations inside isolated schema
      for (const stmt of [...m2Down, ...m1Down]) {
        await tx.$executeRawUnsafe(stmt);
      }

      const remainingTables = await tx.$queryRawUnsafe<Array<{ table_name: string }>>(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = $1 AND table_name = ANY($2::text[])`,
        testSchema,
        EXPECTED_TABLES
      );
      if (remainingTables.length > 0) {
        throw new Error(
          `Migration DOWN verification failed: tables still remain: ${remainingTables.map((t) => t.table_name).join(', ')}`
        );
      }
    }, { timeout: 30000 });

    await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${testSchema}" CASCADE`);
    console.log(`[1/3] Isolated schema UP + vector(1536) + DOWN rollback PASSED.`);

    if (applyToPublic) {
      console.log('[2/3] Applying safe additive migrations to public schema...');
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL search_path TO public`);
        for (const stmt of [...m1Up, ...m2Up]) {
          await tx.$executeRawUnsafe(stmt);
        }
      }, { timeout: 30000 });

      const publicTables = await prisma.$queryRawUnsafe<Array<{ table_name: string }>>(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ANY($1::text[]) ORDER BY table_name`,
        EXPECTED_TABLES
      );
      const publicIndexes = await prisma.$queryRawUnsafe<Array<{ indexname: string }>>(
        `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'student_memories_embedding_hnsw_idx'`
      );
      console.log(
        `[2/3] Public schema verified tables (${publicTables.length}/6): ${publicTables.map((t) => t.table_name).join(', ')}`
      );
      console.log(
        `[2/3] Public HNSW index present: ${publicIndexes.length === 1 ? 'yes' : 'no'}`
      );
    }

    const ext = await prisma.$queryRawUnsafe<Array<{ extname: string; extversion: string }>>(
      `SELECT extname, extversion FROM pg_extension WHERE extname = 'vector'`
    );
    console.log(`[3/4] pgvector extension: ${JSON.stringify(ext)}`);

    const delegateCounts = await Promise.all([
      prisma.studentMemory.count(),
      prisma.memorySettings.count(),
      prisma.memoryEvidence.count(),
      prisma.conceptMastery.count(),
      prisma.memoryUpdateJob.count(),
      prisma.memoryAudit.count(),
    ]);
    console.log(`[4/4] Generated Prisma delegates live counts: ${JSON.stringify(delegateCounts)}`);
  } finally {
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error('Migration verification failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
