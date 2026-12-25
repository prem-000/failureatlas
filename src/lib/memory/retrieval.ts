import { prisma } from '@/lib/db/prisma';
import { defaultMemoryAdapter, type MemoryAdapter } from './client';
import { rankAndDiversifyMemories } from './ranking';
import type { MemoryRetrievalResult, MemorySearchOptions, MemorySettingsRecord, MemoryType, StudentMemoryRecord } from './types';

export function isMemoryFeatureEnabled(): boolean {
  const flag = process.env.ENABLE_PERSONAL_MEMORY;
  if (flag === undefined || flag === '') return true;
  return flag.toLowerCase() === 'true' || flag === '1';
}

export function getAllowedMemoryTypes(settings: MemorySettingsRecord): MemoryType[] {
  const allowed: MemoryType[] = [];
  if (settings.shortTermEnabled) allowed.push('short_term');
  if (settings.episodicEnabled) allowed.push('episodic');
  if (settings.semanticEnabled) allowed.push('semantic');
  if (settings.proceduralEnabled) allowed.push('procedural');
  if (settings.preferenceEnabled) allowed.push('preference');
  if (settings.progressEnabled) allowed.push('progress');
  return allowed;
}

export async function getOrDefaultSettingsForRead(userId: string): Promise<MemorySettingsRecord | null> {
  if (!userId) return null;
  const row = await prisma.memorySettings.findUnique({ where: { userId } });
  if (!row || row.userId !== userId) return null;
  return row;
}

/**
 * Bounded, failure-resilient personalized memory retriever.
 * Enforces:
 * - Global feature flag (`ENABLE_PERSONAL_MEMORY`)
 * - Explicit student opt-in (`MemorySettings.memoryEnabled === true`)
 * - Strict authenticated student `userId` isolation
 * - Bounded execution budget (default 450ms) with clean degraded fallback
 */
export async function retrieveStudentMemories(
  options: MemorySearchOptions,
  deps?: {
    adapter?: MemoryAdapter;
    getSettings?: (userId: string) => Promise<MemorySettingsRecord | null>;
  }
): Promise<MemoryRetrievalResult> {
  const start = Date.now();
  const adapter = deps?.adapter ?? defaultMemoryAdapter;

  if (!isMemoryFeatureEnabled()) {
    return {
      memories: [],
      provider: adapter.providerName,
      enabled: false,
      degraded: false,
      fallbackReason: 'feature_flag_disabled',
      latencyMs: Date.now() - start,
    };
  }

  if (!options.userId || !options.query.trim()) {
    return {
      memories: [],
      provider: adapter.providerName,
      enabled: false,
      degraded: false,
      fallbackReason: 'missing_user_or_query',
      latencyMs: Date.now() - start,
    };
  }

  const envTimeout = Number(process.env.MEMORY_RETRIEVAL_TIMEOUT_MS);
  const defaultTimeoutMs =
    Number.isFinite(envTimeout) && envTimeout >= 80 ? envTimeout : 1200;
  const timeoutMs = Math.max(80, Math.min(8000, options.timeoutMs ?? defaultTimeoutMs));

  const executeRetrieval = async (): Promise<MemoryRetrievalResult> => {
    const loadSettings = deps?.getSettings ?? getOrDefaultSettingsForRead;
    const settings = await loadSettings(options.userId);
    if (!settings || !settings.memoryEnabled) {
      return {
        memories: [],
        provider: adapter.providerName,
        enabled: false,
        degraded: false,
        fallbackReason: 'student_not_opted_in',
        latencyMs: Date.now() - start,
      };
    }

    const allowedTypes = getAllowedMemoryTypes(settings);
    const requestedTypes = options.memoryTypes?.length
      ? allowedTypes.filter((t) => options.memoryTypes!.includes(t))
      : allowedTypes;

    if (requestedTypes.length === 0) {
      return {
        memories: [],
        provider: adapter.providerName,
        enabled: true,
        degraded: false,
        fallbackReason: 'all_memory_types_disabled',
        latencyMs: Date.now() - start,
      };
    }

    const queryEmbedding = await adapter.embedText(options.query);
    const [vectorHits, preferenceRows] = await Promise.all([
      adapter.vectorSearchMemories(options.userId, queryEmbedding, requestedTypes, 14),
      requestedTypes.includes('preference')
        ? adapter.listActiveMemories(options.userId, ['preference'], 4)
        : Promise.resolve<StudentMemoryRecord[]>([]),
    ]);

    const poolMap = new Map<string, StudentMemoryRecord>();
    for (const hit of vectorHits) {
      if (hit.memory.userId === options.userId && !hit.memory.isDeleted) {
        poolMap.set(hit.memory.id, hit.memory);
      }
    }
    for (const pref of preferenceRows) {
      if (pref.userId === options.userId && !pref.isDeleted && !poolMap.has(pref.id)) {
        poolMap.set(pref.id, pref);
      }
    }

    const limit = Math.max(1, Math.min(5, options.limit ?? 5));
    const ranked = rankAndDiversifyMemories(Array.from(poolMap.values()), {
      query: options.query,
      limit,
      minSimilarity: options.minSimilarity ?? 0.14,
      now: options.now,
    });

    if (ranked.length > 0 && !deps?.adapter && Date.now() - start + 300 < timeoutMs) {
      // Bounded access metadata update; skipped when near budget so retrieval never times out
      await adapter.touchAccessed(
        options.userId,
        ranked.map((r) => r.memory.id)
      ).catch(() => {});
    }

    return {
      memories: ranked,
      provider: adapter.providerName,
      enabled: true,
      degraded: false,
      latencyMs: Date.now() - start,
    };
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<MemoryRetrievalResult>((resolve) => {
      timer = setTimeout(() => {
        resolve({
          memories: [],
          provider: adapter.providerName,
          enabled: true,
          degraded: true,
          fallbackReason: `memory_retrieval_timeout_${timeoutMs}ms`,
          latencyMs: Date.now() - start,
        });
      }, timeoutMs);
    });

    return await Promise.race([executeRetrieval(), timeoutPromise]);
  } catch (err) {
    return {
      memories: [],
      provider: adapter.providerName,
      enabled: true,
      degraded: true,
      fallbackReason: err instanceof Error ? err.message : 'memory_retrieval_error',
      latencyMs: Date.now() - start,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
