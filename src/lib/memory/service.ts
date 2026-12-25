import { createHash } from 'node:crypto';
import { defaultMemoryAdapter, getMem0CompatibilityReport, type MemoryAdapter } from './client';
import {
  correctStudentMemory,
  deleteAllStudentMemories,
  deleteStudentMemory,
  enqueueMemoryJob,
  getOrCreateMemorySettings,
  inspectStudentMemories,
  persistCandidateForUser,
  processPendingMemoryJobsBatch,
  processUserMemoryJobs,
  updateMemorySettings,
} from './lifecycle';
import { formatUntrustedMemoryContext } from './ranking';
import { isMemoryFeatureEnabled, retrieveStudentMemories } from './retrieval';
import type {
  Mem0CompatibilityReport,
  MemoryCandidate,
  MemoryHealthStatus,
  MemoryJobType,
  MemoryRetrievalResult,
  MemorySearchOptions,
  MemorySettingsRecord,
  MemorySettingsUpdateInput,
  MemoryType,
  MemoryUpsertResult,
  StudentMemoryRecord,
} from './types';

/**
 * Provider-independent MemoryService facade.
 * Enforces strict authenticated student ownership (`userId`), opt-in privacy controls,
 * bounded timeouts, and untrusted-context framing across AI Chat & Diagnosis.
 */
export class MemoryService {
  constructor(private readonly adapter: MemoryAdapter = defaultMemoryAdapter) {}

  getCompatibilityReport(): Mem0CompatibilityReport {
    return getMem0CompatibilityReport();
  }

  getHealthStatus(): MemoryHealthStatus {
    const report = this.adapter.getCompatibilityReport();
    return {
      provider: this.adapter.providerName,
      mem0Compatible: report.compatibleWithServerlessNeon,
      mem0Findings: report.blockers,
      pgvectorEnabled: true,
      featureEnabled: isMemoryFeatureEnabled(),
    };
  }

  async getSettings(userId: string): Promise<MemorySettingsRecord> {
    return getOrCreateMemorySettings(userId);
  }

  async updateSettings(
    userId: string,
    patch: MemorySettingsUpdateInput
  ): Promise<MemorySettingsRecord> {
    return updateMemorySettings(userId, patch, 'student');
  }

  async search(options: MemorySearchOptions): Promise<MemoryRetrievalResult> {
    return retrieveStudentMemories(options, {
      adapter: this.adapter,
    });
  }

  formatPromptContext(retrieval: MemoryRetrievalResult): string {
    return formatUntrustedMemoryContext(retrieval.memories);
  }

  async saveCandidate(userId: string, candidate: MemoryCandidate): Promise<MemoryUpsertResult> {
    return persistCandidateForUser(userId, candidate, {
      adapter: this.adapter,
      actor: 'system',
    });
  }

  async inspect(
    userId: string,
    options?: { memoryType?: MemoryType; limit?: number; offset?: number }
  ) {
    return inspectStudentMemories(userId, options);
  }

  async correct(
    userId: string,
    memoryId: string,
    content: string,
    memoryType?: MemoryType
  ): Promise<{ ok: true; memory: StudentMemoryRecord } | { ok: false; error: string }> {
    return correctStudentMemory(userId, memoryId, content, memoryType, this.adapter);
  }

  async deleteOne(userId: string, memoryId: string) {
    return deleteStudentMemory(userId, memoryId);
  }

  async deleteAll(userId: string) {
    return deleteAllStudentMemories(userId);
  }

  async enqueueAndFlush(input: {
    userId: string;
    jobType: MemoryJobType;
    uniqueSeed: string;
    payload: Record<string, unknown>;
    flushTimeoutMs?: number;
  }): Promise<{ enqueued: boolean; flushed: number; jobId?: string }> {
    const idempotencyKey = `${input.jobType}:${input.userId}:${createHash('sha256')
      .update(input.uniqueSeed)
      .digest('hex')
      .slice(0, 20)}`;

    const enq = await enqueueMemoryJob({
      userId: input.userId,
      idempotencyKey,
      jobType: input.jobType,
      payload: input.payload,
    });

    if (!enq.enqueued) {
      return { enqueued: false, flushed: 0 };
    }

    // Complete inside bounded serverless budget before returning HTTP response
    const res = await processUserMemoryJobs(input.userId, {
      maxJobs: 4,
      timeoutMs: input.flushTimeoutMs ?? 1800,
    });

    return { enqueued: true, flushed: res.processed, jobId: enq.jobId };
  }

  async processPendingCronBatch(limit?: number) {
    return processPendingMemoryJobsBatch(limit);
  }
}

export const memoryService = new MemoryService();
