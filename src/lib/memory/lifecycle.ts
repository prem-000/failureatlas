import { randomUUID } from 'node:crypto';
const createId = () => randomUUID();
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { defaultMemoryAdapter, type MemoryAdapter } from './client';
import { isBlockedByDeletionTombstone, resolveMemoryDeduplication } from './deduplication';
import { extractMemoriesFromChatTurn, extractMemoriesFromSubmission, normalizeMemoryKey } from './extraction';
import { containsSecretOrSensitivePII } from './extraction';
import type {
  MemoryAuditAction,
  MemoryCandidate,
  MemoryJobType,
  MemorySettingsRecord,
  MemorySettingsUpdateInput,
  MemoryType,
  MemoryUpsertResult,
  StudentMemoryRecord,
} from './types';
import { validateMemoryCandidate } from './validation';
import { detectAndSanitizePromptInjection } from '@/lib/rag/retrieval-algorithms';

export const MAX_ACTIVE_MEMORIES_PER_STUDENT = 250;

export type BktJobProcessor = (
  userId: string,
  payload: Record<string, unknown>
) => Promise<void>;

let registeredBktProcessor: BktJobProcessor | null = null;

export function registerBktJobProcessor(fn: BktJobProcessor): void {
  registeredBktProcessor = fn;
}

export async function recordMemoryAudit(input: {
  userId: string;
  memoryId?: string | null;
  action: MemoryAuditAction;
  memoryType?: string | null;
  actor?: 'student' | 'system' | 'worker';
  metadata?: Record<string, unknown>;
}): Promise<void> {
  if (!input.userId) return;
  await prisma.memoryAudit
    .create({
      data: {
        id: createId(),
        userId: input.userId,
        memoryId: input.memoryId ?? null,
        action: input.action,
        memoryType: input.memoryType ?? null,
        actor: input.actor ?? 'system',
        metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
      },
    })
    .catch(() => {});
}

export async function getOrCreateMemorySettings(userId: string): Promise<MemorySettingsRecord> {
  const existing = await prisma.memorySettings.findUnique({ where: { userId } });
  if (existing) return existing;

  return prisma.memorySettings.upsert({
    where: { userId },
    update: {},
    create: {
      id: createId(),
      userId,
      memoryEnabled: false,
      shortTermEnabled: true,
      episodicEnabled: true,
      semanticEnabled: true,
      proceduralEnabled: true,
      preferenceEnabled: true,
      progressEnabled: true,
      retentionDays: 180,
      consentVersion: 'v1',
    },
  });
}

export async function updateMemorySettings(
  userId: string,
  patch: MemorySettingsUpdateInput,
  actor: 'student' | 'system' = 'student'
): Promise<MemorySettingsRecord> {
  const current = await getOrCreateMemorySettings(userId);
  const nextEnabled =
    typeof patch.memoryEnabled === 'boolean' ? patch.memoryEnabled : current.memoryEnabled;
  const retentionDays =
    typeof patch.retentionDays === 'number'
      ? Math.max(7, Math.min(730, Math.round(patch.retentionDays)))
      : current.retentionDays;

  const updated = await prisma.memorySettings.update({
    where: { userId },
    data: {
      ...(typeof patch.memoryEnabled === 'boolean' ? { memoryEnabled: patch.memoryEnabled } : {}),
      ...(typeof patch.shortTermEnabled === 'boolean'
        ? { shortTermEnabled: patch.shortTermEnabled }
        : {}),
      ...(typeof patch.episodicEnabled === 'boolean'
        ? { episodicEnabled: patch.episodicEnabled }
        : {}),
      ...(typeof patch.semanticEnabled === 'boolean'
        ? { semanticEnabled: patch.semanticEnabled }
        : {}),
      ...(typeof patch.proceduralEnabled === 'boolean'
        ? { proceduralEnabled: patch.proceduralEnabled }
        : {}),
      ...(typeof patch.preferenceEnabled === 'boolean'
        ? { preferenceEnabled: patch.preferenceEnabled }
        : {}),
      ...(typeof patch.progressEnabled === 'boolean'
        ? { progressEnabled: patch.progressEnabled }
        : {}),
      retentionDays,
      ...(patch.consentVersion ? { consentVersion: patch.consentVersion } : {}),
      consentGivenAt:
        nextEnabled && !current.memoryEnabled ? new Date() : current.consentGivenAt,
    },
  });

  const action: MemoryAuditAction =
    typeof patch.memoryEnabled === 'boolean' && patch.memoryEnabled !== current.memoryEnabled
      ? patch.memoryEnabled
        ? 'opt_in'
        : 'opt_out'
      : 'settings_update';

  await recordMemoryAudit({
    userId,
    action,
    actor,
    metadata: {
      memoryEnabled: updated.memoryEnabled,
      retentionDays: updated.retentionDays,
    },
  });

  return updated;
}

export function isMemoryTypeAllowed(settings: MemorySettingsRecord, type: MemoryType): boolean {
  if (!settings.memoryEnabled) return false;
  switch (type) {
    case 'short_term':
      return settings.shortTermEnabled;
    case 'episodic':
      return settings.episodicEnabled;
    case 'semantic':
      return settings.semanticEnabled;
    case 'procedural':
      return settings.proceduralEnabled;
    case 'preference':
      return settings.preferenceEnabled;
    case 'progress':
      return settings.progressEnabled;
    default:
      return false;
  }
}

async function enforceQuotaIfNeeded(userId: string): Promise<boolean> {
  const activeCount = await prisma.studentMemory.count({
    where: { userId, isDeleted: false },
  });
  if (activeCount < MAX_ACTIVE_MEMORIES_PER_STUDENT) return true;

  // Prune oldest low-importance short_term / progress memories first
  const candidatesToPrune = await prisma.studentMemory.findMany({
    where: {
      userId,
      isDeleted: false,
      memoryType: { in: ['short_term', 'progress'] },
    },
    orderBy: [{ importance: 'asc' }, { lastAccessedAt: 'asc' }],
    take: 5,
    select: { id: true },
  });

  if (candidatesToPrune.length === 0) return false;

  const ids = candidatesToPrune.map((c) => c.id);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.studentMemory.updateMany({
      where: { id: { in: ids }, userId },
      data: { isDeleted: true, deletedAt: now, content: '[pruned]', metadata: {} },
    });
    await tx.$executeRaw(
      Prisma.sql`UPDATE "student_memories" SET "embeddingVector" = NULL WHERE "userId" = ${userId} AND "id" = ANY(${ids}::text[])`
    );
  }, { timeout: 15000, maxWait: 10000 });

  return true;
}

export async function persistCandidateForUser(
  userId: string,
  rawCandidate: MemoryCandidate,
  options?: {
    adapter?: MemoryAdapter;
    settings?: MemorySettingsRecord;
    jobCreatedAt?: Date;
    actor?: 'student' | 'system' | 'worker';
  }
): Promise<MemoryUpsertResult> {
  const adapter = options?.adapter ?? defaultMemoryAdapter;
  const settings = options?.settings ?? (await getOrCreateMemorySettings(userId));

  if (!settings.memoryEnabled || !isMemoryTypeAllowed(settings, rawCandidate.memoryType)) {
    return { action: 'skipped_disabled', reason: 'Personal memory or type is disabled for student' };
  }

  const validation = validateMemoryCandidate(rawCandidate);
  if (!validation.valid || !validation.sanitizedCandidate) {
    return { action: 'skipped_validation', reason: validation.reason ?? 'validation_failed' };
  }
  const candidate = validation.sanitizedCandidate;

  const deletedKeys = await adapter.findDeletedNormalizedKeys(userId, [candidate.normalizedKey]);
  const tombstoneCheck = isBlockedByDeletionTombstone(
    options?.jobCreatedAt ?? new Date(),
    settings.lastDeletedAllAt,
    deletedKeys,
    candidate.normalizedKey
  );
  if (tombstoneCheck.blocked) {
    await recordMemoryAudit({
      userId,
      action: 'skip_tombstone',
      memoryType: candidate.memoryType,
      actor: options?.actor ?? 'system',
      metadata: { reason: tombstoneCheck.reason, normalizedKey: candidate.normalizedKey },
    });
    return { action: 'skipped_tombstone', reason: tombstoneCheck.reason };
  }

  const existingOfType = await adapter.listActiveMemories(userId, [candidate.memoryType], 80);
  const dedup = resolveMemoryDeduplication(candidate, existingOfType);
  const embedding = await adapter.embedText(candidate.content);

  if (dedup.action === 'merge' || dedup.action === 'supersede') {
    const existing = dedup.existing;
    const mergedMeta: Record<string, unknown> = {
      ...existing.metadata,
      ...(candidate.metadata ?? {}),
      mergeCount: Number(existing.metadata?.mergeCount ?? 1) + 1,
    };
    const nextConfidence =
      dedup.action === 'supersede'
        ? candidate.confidence
        : Math.min(0.99, Number(Math.max(existing.confidence, candidate.confidence).toFixed(4)));
    const nextImportance = Math.min(
      1.0,
      Number(Math.max(existing.importance, candidate.importance).toFixed(4))
    );

    const updated = await adapter.mergeMemory(userId, existing.id, {
      content: candidate.content,
      normalizedKey: candidate.normalizedKey,
      confidence: nextConfidence,
      importance: nextImportance,
      metadata: mergedMeta,
      embedding,
      evidences: candidate.evidences,
    });

    if (updated) {
      await recordMemoryAudit({
        userId,
        memoryId: updated.id,
        action: 'update',
        memoryType: updated.memoryType,
        actor: options?.actor ?? 'system',
        metadata: { dedupAction: dedup.action },
      });
      return { action: 'merged', memory: updated };
    }
  }

  const withinQuota = await enforceQuotaIfNeeded(userId);
  if (!withinQuota) {
    return { action: 'skipped_quota', reason: 'Active memory quota exceeded' };
  }

  const created = await adapter.createMemory(userId, candidate, embedding);
  await recordMemoryAudit({
    userId,
    memoryId: created.id,
    action: 'create',
    memoryType: created.memoryType,
    actor: options?.actor ?? 'system',
    metadata: { source: created.source },
  });

  return { action: 'created', memory: created };
}

export async function inspectStudentMemories(
  userId: string,
  options?: { memoryType?: MemoryType; limit?: number; offset?: number }
): Promise<{
  memories: StudentMemoryRecord[];
  total: number;
  countsByType: Record<string, number>;
  settings: MemorySettingsRecord;
}> {
  const settings = await getOrCreateMemorySettings(userId);
  const limit = Math.max(1, Math.min(100, options?.limit ?? 50));
  const offset = Math.max(0, options?.offset ?? 0);

  const [rows, total, grouped] = await Promise.all([
    prisma.studentMemory.findMany({
      where: {
        userId,
        isDeleted: false,
        ...(options?.memoryType ? { memoryType: options.memoryType } : {}),
      },
      include: {
        evidences: {
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: limit,
      skip: offset,
    }),
    prisma.studentMemory.count({
      where: {
        userId,
        isDeleted: false,
        ...(options?.memoryType ? { memoryType: options.memoryType } : {}),
      },
    }),
    prisma.studentMemory.groupBy({
      by: ['memoryType'],
      where: { userId, isDeleted: false },
      _count: { _all: true },
    }),
  ]);

  const countsByType: Record<string, number> = {};
  for (const g of grouped) {
    countsByType[g.memoryType] = g._count._all;
  }

  const memories: StudentMemoryRecord[] = rows
    .filter((r) => r.userId === userId && !r.isDeleted)
    .map((r) => ({
      id: r.id,
      userId: r.userId,
      memoryType: r.memoryType as MemoryType,
      content: r.content,
      normalizedKey: r.normalizedKey,
      metadata:
        r.metadata && typeof r.metadata === 'object' && !Array.isArray(r.metadata)
          ? (r.metadata as Record<string, unknown>)
          : {},
      confidence: r.confidence,
      importance: r.importance,
      source: r.source as StudentMemoryRecord['source'],
      sourceId: r.sourceId,
      embeddingModel: r.embeddingModel,
      lastAccessedAt: r.lastAccessedAt,
      accessCount: r.accessCount,
      isDeleted: r.isDeleted,
      deletedAt: r.deletedAt,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      evidences: r.evidences.map((ev) => ({
        id: ev.id,
        memoryId: ev.memoryId,
        userId: ev.userId,
        evidenceType: ev.evidenceType as StudentMemoryRecord['evidences'] extends Array<infer T> ? T extends { evidenceType: infer E } ? E : never : never,
        sourceId: ev.sourceId,
        problemSlug: ev.problemSlug,
        verdict: ev.verdict,
        summary: ev.summary,
        confidence: ev.confidence,
        createdAt: ev.createdAt,
      })),
    }));

  return { memories, total, countsByType, settings };
}

export async function correctStudentMemory(
  userId: string,
  memoryId: string,
  newContent: string,
  newType?: MemoryType,
  adapter: MemoryAdapter = defaultMemoryAdapter
): Promise<{ ok: true; memory: StudentMemoryRecord } | { ok: false; error: string }> {
  const trimmed = newContent.trim();
  if (!trimmed || trimmed.length > 1200) {
    return { ok: false, error: 'Memory content must be between 1 and 1200 characters.' };
  }
  if (containsSecretOrSensitivePII(trimmed)) {
    return { ok: false, error: 'Sensitive secrets or PII cannot be saved in learning memory.' };
  }
  const inj = detectAndSanitizePromptInjection(trimmed);
  if (inj.injectionDetected) {
    return { ok: false, error: 'Prompt injection patterns cannot be saved in learning memory.' };
  }

  const embedding = await adapter.embedText(inj.clean);
  const corrected = await adapter.correctMemory(userId, memoryId, inj.clean, embedding, newType);
  if (!corrected) {
    return { ok: false, error: 'Memory not found or does not belong to authenticated student.' };
  }

  await recordMemoryAudit({
    userId,
    memoryId: corrected.id,
    action: 'correct',
    memoryType: corrected.memoryType,
    actor: 'student',
  });

  return { ok: true, memory: corrected };
}

export async function deleteStudentMemory(
  userId: string,
  memoryId: string
): Promise<{ deleted: boolean; memoryType?: string }> {
  const target = await prisma.studentMemory.findFirst({
    where: { id: memoryId, userId, isDeleted: false },
    select: { id: true, userId: true, memoryType: true, normalizedKey: true, sourceId: true },
  });
  if (!target || target.userId !== userId) {
    return { deleted: false };
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.studentMemory.updateMany({
      where: { id: memoryId, userId },
      data: {
        isDeleted: true,
        deletedAt: now,
        content: '[deleted]',
        metadata: {},
      },
    });

    await tx.$executeRaw(
      Prisma.sql`
        UPDATE "student_memories"
        SET "embeddingVector" = NULL
        WHERE "id" = ${memoryId} AND "userId" = ${userId}
      `
    );

    await tx.memoryEvidence.deleteMany({
      where: { memoryId, userId },
    });

    // Cancel pending jobs targeting this memory's key or sourceId so retries cannot recreate it
    const pendingJobs = await tx.memoryUpdateJob.findMany({
      where: { userId, status: { in: ['pending', 'processing'] } },
      select: { id: true, payload: true },
    });

    const jobIdsToCancel = pendingJobs
      .filter((job) => {
        const serialized = JSON.stringify(job.payload ?? {});
        return (
          serialized.includes(target.normalizedKey) ||
          (target.sourceId ? serialized.includes(target.sourceId) : false)
        );
      })
      .map((j) => j.id);

    if (jobIdsToCancel.length > 0) {
      await tx.memoryUpdateJob.updateMany({
        where: { id: { in: jobIdsToCancel }, userId },
        data: {
          status: 'cancelled',
          completedAt: now,
          lastError: 'Cancelled due to student deletion of target memory',
        },
      });
    }
  }, { timeout: 15000, maxWait: 10000 });

  await recordMemoryAudit({
    userId,
    memoryId: target.id,
    action: 'delete',
    memoryType: target.memoryType,
    actor: 'student',
  });

  return { deleted: true, memoryType: target.memoryType };
}

export async function deleteAllStudentMemories(userId: string): Promise<{ deletedCount: number }> {
  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.studentMemory.updateMany({
      where: { userId, isDeleted: false },
      data: {
        isDeleted: true,
        deletedAt: now,
        content: '[deleted]',
        metadata: {},
      },
    });

    await tx.$executeRaw(
      Prisma.sql`
        UPDATE "student_memories"
        SET "embeddingVector" = NULL
        WHERE "userId" = ${userId}
      `
    );

    await tx.memoryEvidence.deleteMany({ where: { userId } });

    await tx.memorySettings.upsert({
      where: { userId },
      update: { lastDeletedAllAt: now },
      create: {
        id: createId(),
        userId,
        memoryEnabled: false,
        lastDeletedAllAt: now,
      },
    });

    await tx.memoryUpdateJob.updateMany({
      where: { userId, status: { in: ['pending', 'processing'] } },
      data: {
        status: 'cancelled',
        completedAt: now,
        lastError: 'Cancelled by student delete-all request',
      },
    });

    return updated.count;
  }, { timeout: 15000, maxWait: 10000 });

  await recordMemoryAudit({
    userId,
    action: 'delete_all',
    actor: 'student',
    metadata: { deletedCount: result },
  });

  return { deletedCount: result };
}

export async function enqueueMemoryJob(input: {
  userId: string;
  idempotencyKey: string;
  jobType: MemoryJobType;
  payload: Record<string, unknown>;
  runAfter?: Date;
}): Promise<{ enqueued: boolean; jobId?: string; reason?: string }> {
  if (!input.userId || !input.idempotencyKey) {
    return { enqueued: false, reason: 'missing_user_or_key' };
  }

  // Respect opt-in before queuing personal memory extraction
  if (input.jobType !== 'bkt_update') {
    const settings = await getOrCreateMemorySettings(input.userId);
    if (!settings.memoryEnabled) {
      return { enqueued: false, reason: 'memory_not_opted_in' };
    }
  }

  const row = await prisma.memoryUpdateJob.upsert({
    where: { idempotencyKey: input.idempotencyKey },
    update: {},
    create: {
      id: createId(),
      userId: input.userId,
      idempotencyKey: input.idempotencyKey,
      jobType: input.jobType,
      status: 'pending',
      payload: input.payload as Prisma.InputJsonValue,
      runAfter: input.runAfter ?? new Date(),
    },
  });

  return { enqueued: true, jobId: row.id };
}

async function executeJob(
  job: {
    id: string;
    userId: string;
    jobType: string;
    payload: unknown;
    createdAt: Date;
  },
  settings: MemorySettingsRecord
): Promise<void> {
  const payload =
    job.payload && typeof job.payload === 'object' && !Array.isArray(job.payload)
      ? (job.payload as Record<string, unknown>)
      : {};

  if (job.jobType === 'bkt_update') {
    if (registeredBktProcessor) {
      await registeredBktProcessor(job.userId, payload);
    }
    return;
  }

  if (settings.lastDeletedAllAt && job.createdAt.getTime() <= settings.lastDeletedAllAt.getTime()) {
    await recordMemoryAudit({
      userId: job.userId,
      action: 'skip_tombstone',
      actor: 'worker',
      metadata: { jobId: job.id, reason: 'job_older_than_lastDeletedAllAt' },
    });
    return;
  }

  let candidates: MemoryCandidate[] = [];

  if (job.jobType === 'extract_from_chat') {
    candidates = extractMemoriesFromChatTurn({
      userId: job.userId,
      sessionId: String(payload.sessionId ?? job.id),
      message: String(payload.message ?? ''),
      problemSlug: payload.problemSlug ? String(payload.problemSlug) : null,
      hasVerifiedSubmissionHistory: Boolean(payload.hasVerifiedSubmissionHistory),
      diagnosticTopic: payload.diagnosticTopic ? String(payload.diagnosticTopic) : null,
    });
  } else if (job.jobType === 'extract_from_submission') {
    candidates = extractMemoriesFromSubmission({
      userId: job.userId,
      submissionId: String(payload.submissionId ?? job.id),
      problemSlug: String(payload.problemSlug ?? 'unknown-problem'),
      problemTitle: payload.problemTitle ? String(payload.problemTitle) : undefined,
      topics: Array.isArray(payload.topics) ? payload.topics.map(String) : [],
      language: payload.language ? String(payload.language) : null,
      verdict: String(payload.verdict ?? 'WRONG_ANSWER'),
      rootCauseCategory: payload.rootCauseCategory ? String(payload.rootCauseCategory) : null,
      rootCauseLabel: payload.rootCauseLabel ? String(payload.rootCauseLabel) : null,
      diagnosticSummary: payload.diagnosticSummary ? String(payload.diagnosticSummary) : null,
      confidence: typeof payload.confidence === 'number' ? payload.confidence : 0.85,
    });
  } else if (job.jobType === 'consolidate') {
    const type = String(payload.memoryType ?? 'semantic') as MemoryType;
    const rawKey = String(payload.normalizedKey ?? `${type}:${job.id}`);
    candidates = [
      {
        memoryType: type,
        content: String(payload.content ?? ''),
        normalizedKey: normalizeMemoryKey(type, rawKey.replace(`${type}:`, '')),
        confidence: typeof payload.confidence === 'number' ? payload.confidence : 0.8,
        importance: typeof payload.importance === 'number' ? payload.importance : 0.65,
        source: (String(payload.source ?? 'chat') as MemoryCandidate['source']),
        sourceId: payload.sourceId ? String(payload.sourceId) : job.id,
        metadata: payload,
        evidences: [
          {
            evidenceType: 'user_statement',
            sourceId: String(payload.sourceId ?? job.id),
            summary: 'Consolidated memory update',
          },
        ],
      },
    ];
  }

  for (const candidate of candidates) {
    await persistCandidateForUser(job.userId, candidate, {
      settings,
      jobCreatedAt: job.createdAt,
      actor: 'worker',
    });
  }
}

/**
 * Drains pending durable memory jobs for a specific student within bounded time
 * before returning an HTTP response (serverless-safe, zero untracked background work).
 */
export async function processUserMemoryJobs(
  userId: string,
  options?: { maxJobs?: number; timeoutMs?: number }
): Promise<{ processed: number; cancelled: number; failed: number }> {
  const start = Date.now();
  const maxJobs = Math.max(1, Math.min(10, options?.maxJobs ?? 5));
  const timeoutMs = Math.max(300, Math.min(8000, options?.timeoutMs ?? 2200));

  const jobs = await prisma.memoryUpdateJob.findMany({
    where: {
      userId,
      status: 'pending',
      runAfter: { lte: new Date() },
    },
    orderBy: { createdAt: 'asc' },
    take: maxJobs,
  });

  if (jobs.length === 0) {
    return { processed: 0, cancelled: 0, failed: 0 };
  }

  const settings = await getOrCreateMemorySettings(userId);
  let processed = 0;
  let cancelled = 0;
  let failed = 0;

  for (const job of jobs) {
    if (Date.now() - start > timeoutMs) break;

    if (
      job.jobType !== 'bkt_update' &&
      (!settings.memoryEnabled ||
        (settings.lastDeletedAllAt && job.createdAt.getTime() <= settings.lastDeletedAllAt.getTime()))
    ) {
      await prisma.memoryUpdateJob.updateMany({
        where: { id: job.id, userId, status: 'pending' },
        data: {
          status: 'cancelled',
          completedAt: new Date(),
          lastError: 'Cancelled by opt-out or delete-all tombstone',
        },
      });
      cancelled++;
      continue;
    }

    const claimed = await prisma.memoryUpdateJob.updateMany({
      where: { id: job.id, userId, status: 'pending' },
      data: { status: 'processing', lockedAt: new Date(), attempts: { increment: 1 } },
    });
    if (claimed.count === 0) continue;

    try {
      await executeJob(job, settings);
      await prisma.memoryUpdateJob.updateMany({
        where: { id: job.id, userId },
        data: { status: 'completed', completedAt: new Date(), lastError: null },
      });
      processed++;
    } catch (err) {
      const nextAttempt = job.attempts + 1;
      const isExhausted = nextAttempt >= job.maxAttempts;
      await prisma.memoryUpdateJob.updateMany({
        where: { id: job.id, userId },
        data: {
          status: isExhausted ? 'failed' : 'pending',
          lastError: err instanceof Error ? err.message.slice(0, 400) : 'Job error',
          runAfter: new Date(Date.now() + nextAttempt * 30_000),
        },
      });
      failed++;
    }
  }

  return { processed, cancelled, failed };
}

export async function processPendingMemoryJobsBatch(limit: number = 25): Promise<{
  usersProcessed: number;
  processed: number;
  cancelled: number;
  failed: number;
}> {
  const pendingUsers = await prisma.memoryUpdateJob.findMany({
    where: { status: 'pending', runAfter: { lte: new Date() } },
    distinct: ['userId'],
    select: { userId: true },
    take: Math.max(1, Math.min(50, limit)),
  });

  let processed = 0;
  let cancelled = 0;
  let failed = 0;

  for (const row of pendingUsers) {
    const res = await processUserMemoryJobs(row.userId, { maxJobs: 5, timeoutMs: 3000 });
    processed += res.processed;
    cancelled += res.cancelled;
    failed += res.failed;
  }

  return {
    usersProcessed: pendingUsers.length,
    processed,
    cancelled,
    failed,
  };
}
