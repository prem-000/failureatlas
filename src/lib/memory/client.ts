import { randomUUID } from 'node:crypto';
const createId = () => randomUUID();
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { generateEmbedding } from '@/lib/embeddings/pipeline';
import { computeSignedFeatureVector } from '@/lib/rag/retrieval-algorithms';
import type {
  Mem0CompatibilityReport,
  MemoryCandidate,
  MemoryEvidenceInput,
  MemoryProviderName,
  MemoryType,
  StudentMemoryRecord,
} from './types';

export const EMBEDDING_DIMENSION = 1536;
export const EMBEDDING_MODEL_ID = 'signed-feature-1536';

export interface VectorSearchHit {
  memory: StudentMemoryRecord;
  vectorSimilarity: number;
}

export interface MemoryAdapter {
  readonly providerName: MemoryProviderName;
  getCompatibilityReport(): Mem0CompatibilityReport;
  embedText(text: string): Promise<number[]>;
  listActiveMemories(
    userId: string,
    memoryTypes?: MemoryType[],
    limit?: number
  ): Promise<StudentMemoryRecord[]>;
  vectorSearchMemories(
    userId: string,
    queryEmbedding: number[],
    memoryTypes?: MemoryType[],
    limit?: number
  ): Promise<VectorSearchHit[]>;
  createMemory(
    userId: string,
    candidate: MemoryCandidate,
    embedding: number[]
  ): Promise<StudentMemoryRecord>;
  mergeMemory(
    userId: string,
    memoryId: string,
    updates: {
      content: string;
      normalizedKey: string;
      confidence: number;
      importance: number;
      metadata: Record<string, unknown>;
      embedding: number[];
      evidences: MemoryEvidenceInput[];
    }
  ): Promise<StudentMemoryRecord | null>;
  correctMemory(
    userId: string,
    memoryId: string,
    content: string,
    embedding: number[],
    memoryType?: MemoryType
  ): Promise<StudentMemoryRecord | null>;
  findDeletedNormalizedKeys(userId: string, keys: string[]): Promise<Set<string>>;
  touchAccessed(userId: string, memoryIds: string[]): Promise<void>;
}

/**
 * Verified audit findings from inspecting mem0ai@3.3.1 against Vercel + Neon + zero-cost providers.
 */
export function getMem0CompatibilityReport(): Mem0CompatibilityReport {
  return {
    packageVersion: '3.3.1 (audited pre-install)',
    compatibleWithServerlessNeon: false,
    recommendedAdapter: 'native_neon',
    blockers: [
      'mem0ai OSS bundles top-level static ESM imports of native SQLite addon "better-sqlite3" inside vector_stores/memory.ts and storage/SQLiteManager.ts even when vectorStore provider is "pgvector".',
      'mem0ai PGVector runs unawaited initialize() inside constructor and opens unpooled pg.Client connections without Neon pooler reconnect handling.',
      'mem0ai PGVector reads config.embeddingModelDims instead of dimension and writes user_id into JSONB payload rather than an indexed foreign-key column.',
      'mem0ai GroqLLM requires separate groq-sdk, defaults to deprecated llama3-70b-8192, and bypasses MultiKeyGroqClient + Praxis telemetry.',
      'mem0ai sends PostHog telemetry by default unless explicitly disabled across env configuration.',
    ],
  };
}

export function formatPgVectorLiteral(vec: number[]): string {
  const safe = new Array<string>(EMBEDDING_DIMENSION);
  for (let i = 0; i < EMBEDDING_DIMENSION; i++) {
    const val = vec[i] ?? 0;
    safe[i] = Number.isFinite(val) ? Number(val.toFixed(6)).toString() : '0';
  }
  return `[${safe.join(',')}]`;
}

export async function generateMemoryEmbedding(text: string): Promise<number[]> {
  try {
    const emb = await generateEmbedding(text);
    if (Array.isArray(emb) && emb.length === EMBEDDING_DIMENSION) {
      return emb;
    }
  } catch {
    // Fall back cleanly to deterministic signed feature hashing without network failures
  }
  return computeSignedFeatureVector(text, EMBEDDING_DIMENSION);
}

function parseMetadata(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

function mapPrismaMemory(row: {
  id: string;
  userId: string;
  memoryType: string;
  content: string;
  normalizedKey: string;
  metadata: unknown;
  confidence: number;
  importance: number;
  source: string;
  sourceId: string | null;
  embeddingModel: string;
  lastAccessedAt: Date;
  accessCount: number;
  isDeleted: boolean;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  evidences?: Array<{
    id: string;
    memoryId: string;
    userId: string;
    evidenceType: string;
    sourceId: string;
    problemSlug: string | null;
    verdict: string | null;
    summary: string;
    confidence: number;
    createdAt: Date;
  }>;
}): StudentMemoryRecord {
  return {
    id: row.id,
    userId: row.userId,
    memoryType: row.memoryType as MemoryType,
    content: row.content,
    normalizedKey: row.normalizedKey,
    metadata: parseMetadata(row.metadata),
    confidence: row.confidence,
    importance: row.importance,
    source: row.source as StudentMemoryRecord['source'],
    sourceId: row.sourceId,
    embeddingModel: row.embeddingModel,
    lastAccessedAt: row.lastAccessedAt,
    accessCount: row.accessCount,
    isDeleted: row.isDeleted,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    evidences: row.evidences?.map((e) => ({
      id: e.id,
      memoryId: e.memoryId,
      userId: e.userId,
      evidenceType: e.evidenceType as MemoryEvidenceInput['evidenceType'],
      sourceId: e.sourceId,
      problemSlug: e.problemSlug,
      verdict: e.verdict,
      summary: e.summary,
      confidence: e.confidence,
      createdAt: e.createdAt,
    })),
  };
}

export class NativeNeonMemoryAdapter implements MemoryAdapter {
  readonly providerName: MemoryProviderName = 'native_neon';

  getCompatibilityReport(): Mem0CompatibilityReport {
    return getMem0CompatibilityReport();
  }

  async embedText(text: string): Promise<number[]> {
    return generateMemoryEmbedding(text);
  }

  async listActiveMemories(
    userId: string,
    memoryTypes?: MemoryType[],
    limit: number = 100
  ): Promise<StudentMemoryRecord[]> {
    if (!userId) return [];
    const rows = await prisma.studentMemory.findMany({
      where: {
        userId,
        isDeleted: false,
        ...(memoryTypes && memoryTypes.length > 0 ? { memoryType: { in: memoryTypes } } : {}),
      },
      include: {
        evidences: {
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
      },
      orderBy: [{ updatedAt: 'desc' }],
      take: Math.max(1, Math.min(250, limit)),
    });

    return rows
      .filter((r) => r.userId === userId && !r.isDeleted)
      .map(mapPrismaMemory);
  }

  async vectorSearchMemories(
    userId: string,
    queryEmbedding: number[],
    memoryTypes?: MemoryType[],
    limit: number = 12
  ): Promise<VectorSearchHit[]> {
    if (!userId) return [];
    const vecLiteral = formatPgVectorLiteral(queryEmbedding);
    const boundedLimit = Math.max(1, Math.min(30, limit));
    const hasTypeFilter = Boolean(memoryTypes && memoryTypes.length > 0);

    interface RawVectorRow {
      id: string;
      userId: string;
      memoryType: string;
      content: string;
      normalizedKey: string;
      metadata: unknown;
      confidence: number;
      importance: number;
      source: string;
      sourceId: string | null;
      embeddingModel: string;
      lastAccessedAt: Date;
      accessCount: number;
      isDeleted: boolean;
      deletedAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
      vectorSimilarity: number;
    }

    const rawRows = hasTypeFilter
      ? await prisma.$queryRaw<RawVectorRow[]>(
          Prisma.sql`
            SELECT
              "id", "userId", "memoryType", "content", "normalizedKey", "metadata",
              "confidence", "importance", "source", "sourceId", "embeddingModel",
              "lastAccessedAt", "accessCount", "isDeleted", "deletedAt",
              "createdAt", "updatedAt",
              GREATEST(0.0, LEAST(1.0, COALESCE(1.0 - ("embeddingVector" <=> ${vecLiteral}::vector), 0.0))) AS "vectorSimilarity"
            FROM "student_memories"
            WHERE "userId" = ${userId}
              AND "isDeleted" = false
              AND "memoryType" = ANY(${memoryTypes as string[]}::text[])
              AND "embeddingVector" IS NOT NULL
            ORDER BY "embeddingVector" <=> ${vecLiteral}::vector ASC
            LIMIT ${boundedLimit}
          `
        )
      : await prisma.$queryRaw<RawVectorRow[]>(
          Prisma.sql`
            SELECT
              "id", "userId", "memoryType", "content", "normalizedKey", "metadata",
              "confidence", "importance", "source", "sourceId", "embeddingModel",
              "lastAccessedAt", "accessCount", "isDeleted", "deletedAt",
              "createdAt", "updatedAt",
              GREATEST(0.0, LEAST(1.0, COALESCE(1.0 - ("embeddingVector" <=> ${vecLiteral}::vector), 0.0))) AS "vectorSimilarity"
            FROM "student_memories"
            WHERE "userId" = ${userId}
              AND "isDeleted" = false
              AND "embeddingVector" IS NOT NULL
            ORDER BY "embeddingVector" <=> ${vecLiteral}::vector ASC
            LIMIT ${boundedLimit}
          `
        );

    return rawRows
      .filter((r) => r.userId === userId && !r.isDeleted)
      .map((r) => ({
        memory: mapPrismaMemory(r),
        vectorSimilarity: Number(Number(r.vectorSimilarity ?? 0).toFixed(4)),
      }));
  }

  async createMemory(
    userId: string,
    candidate: MemoryCandidate,
    embedding: number[]
  ): Promise<StudentMemoryRecord> {
    const id = createId();
    const vecLiteral = formatPgVectorLiteral(embedding);

    const created = await prisma.$transaction(async (tx) => {
      const record = await tx.studentMemory.create({
        data: {
          id,
          userId,
          memoryType: candidate.memoryType,
          content: candidate.content,
          normalizedKey: candidate.normalizedKey,
          metadata: (candidate.metadata ?? {}) as Prisma.InputJsonValue,
          confidence: candidate.confidence,
          importance: candidate.importance,
          source: candidate.source,
          sourceId: candidate.sourceId ?? null,
          embeddingModel: EMBEDDING_MODEL_ID,
        },
      });

      await tx.$executeRaw(
        Prisma.sql`
          UPDATE "student_memories"
          SET "embeddingVector" = ${vecLiteral}::vector
          WHERE "id" = ${id} AND "userId" = ${userId}
        `
      );

      if (candidate.evidences.length > 0) {
        await tx.memoryEvidence.createMany({
          data: candidate.evidences.map((ev) => ({
            id: createId(),
            memoryId: id,
            userId,
            evidenceType: ev.evidenceType,
            sourceId: ev.sourceId,
            problemSlug: ev.problemSlug ?? null,
            verdict: ev.verdict ?? null,
            summary: ev.summary,
            confidence: ev.confidence ?? candidate.confidence,
          })),
        });
      }

      return tx.studentMemory.findUniqueOrThrow({
        where: { id: record.id },
        include: { evidences: { where: { userId } } },
      });
    }, { timeout: 15000, maxWait: 10000 });

    return mapPrismaMemory(created);
  }

  async mergeMemory(
    userId: string,
    memoryId: string,
    updates: {
      content: string;
      normalizedKey: string;
      confidence: number;
      importance: number;
      metadata: Record<string, unknown>;
      embedding: number[];
      evidences: MemoryEvidenceInput[];
    }
  ): Promise<StudentMemoryRecord | null> {
    const existing = await prisma.studentMemory.findFirst({
      where: { id: memoryId, userId, isDeleted: false },
    });
    if (!existing) return null;

    const vecLiteral = formatPgVectorLiteral(updates.embedding);
    const merged = await prisma.$transaction(async (tx) => {
      const updated = await tx.studentMemory.updateMany({
        where: { id: memoryId, userId, isDeleted: false },
        data: {
          content: updates.content,
          normalizedKey: updates.normalizedKey,
          confidence: updates.confidence,
          importance: updates.importance,
          metadata: updates.metadata as Prisma.InputJsonValue,
          embeddingModel: EMBEDDING_MODEL_ID,
          updatedAt: new Date(),
        },
      });
      if (updated.count === 0) return null;

      await tx.$executeRaw(
        Prisma.sql`
          UPDATE "student_memories"
          SET "embeddingVector" = ${vecLiteral}::vector
          WHERE "id" = ${memoryId} AND "userId" = ${userId} AND "isDeleted" = false
        `
      );

      for (const ev of updates.evidences) {
        const dupEv = await tx.memoryEvidence.findFirst({
          where: { memoryId, userId, sourceId: ev.sourceId, evidenceType: ev.evidenceType },
        });
        if (!dupEv) {
          await tx.memoryEvidence.create({
            data: {
              id: createId(),
              memoryId,
              userId,
              evidenceType: ev.evidenceType,
              sourceId: ev.sourceId,
              problemSlug: ev.problemSlug ?? null,
              verdict: ev.verdict ?? null,
              summary: ev.summary,
              confidence: ev.confidence ?? updates.confidence,
            },
          });
        }
      }

      return tx.studentMemory.findFirst({
        where: { id: memoryId, userId, isDeleted: false },
        include: { evidences: { where: { userId } } },
      });
    }, { timeout: 15000, maxWait: 10000 });

    return merged ? mapPrismaMemory(merged) : null;
  }

  async correctMemory(
    userId: string,
    memoryId: string,
    content: string,
    embedding: number[],
    memoryType?: MemoryType
  ): Promise<StudentMemoryRecord | null> {
    const vecLiteral = formatPgVectorLiteral(embedding);
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.studentMemory.findFirst({
        where: { id: memoryId, userId, isDeleted: false },
      });
      if (!existing) return null;

      await tx.studentMemory.updateMany({
        where: { id: memoryId, userId, isDeleted: false },
        data: {
          content,
          ...(memoryType ? { memoryType } : {}),
          source: 'user_correction',
          confidence: 0.98,
          updatedAt: new Date(),
        },
      });

      await tx.$executeRaw(
        Prisma.sql`
          UPDATE "student_memories"
          SET "embeddingVector" = ${vecLiteral}::vector
          WHERE "id" = ${memoryId} AND "userId" = ${userId} AND "isDeleted" = false
        `
      );

      await tx.memoryEvidence.create({
        data: {
          id: createId(),
          memoryId,
          userId,
          evidenceType: 'user_statement',
          sourceId: `correction:${memoryId}:${Date.now()}`,
          summary: 'Direct student memory correction',
          confidence: 0.98,
        },
      });

      return tx.studentMemory.findFirst({
        where: { id: memoryId, userId, isDeleted: false },
        include: { evidences: { where: { userId } } },
      });
    }, { timeout: 15000, maxWait: 10000 });

    return result ? mapPrismaMemory(result) : null;
  }

  async findDeletedNormalizedKeys(userId: string, keys: string[]): Promise<Set<string>> {
    if (!userId || keys.length === 0) return new Set();
    const rows = await prisma.studentMemory.findMany({
      where: {
        userId,
        isDeleted: true,
        normalizedKey: { in: keys },
      },
      select: { normalizedKey: true },
    });
    return new Set(rows.map((r) => r.normalizedKey));
  }

  async touchAccessed(userId: string, memoryIds: string[]): Promise<void> {
    if (!userId || memoryIds.length === 0) return;
    await prisma.studentMemory.updateMany({
      where: {
        userId,
        id: { in: memoryIds },
        isDeleted: false,
      },
      data: {
        lastAccessedAt: new Date(),
        accessCount: { increment: 1 },
      },
    });
  }
}

export const defaultMemoryAdapter = new NativeNeonMemoryAdapter();
