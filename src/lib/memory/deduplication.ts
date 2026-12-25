import {
  computeSignedFeatureVector,
  cosineSimilarity,
  jaccardTokenSimilarity,
} from '@/lib/rag/retrieval-algorithms';
import type { MemoryCandidate, StudentMemoryRecord } from './types';

export type DeduplicationAction =
  | { action: 'create' }
  | { action: 'merge'; existing: StudentMemoryRecord; similarity: number }
  | { action: 'supersede'; existing: StudentMemoryRecord; reason: string };

/**
 * Resolves exact-key collisions, preference overrides, and semantic duplicates
 * against active (non-deleted) memories belonging strictly to the same student.
 */
export function resolveMemoryDeduplication(
  candidate: MemoryCandidate,
  existingMemories: StudentMemoryRecord[],
  cosineThreshold: number = 0.86,
  jaccardThreshold: number = 0.78
): DeduplicationAction {
  const sameType = existingMemories.filter(
    (m) => !m.isDeleted && m.memoryType === candidate.memoryType
  );

  // 1. Check exclusive preference group (e.g. changing preferred language C++ -> Python)
  const candGroup = candidate.metadata?.exclusiveGroup;
  if (typeof candGroup === 'string' && candGroup.length > 0) {
    const groupMatch = sameType.find((m) => m.metadata?.exclusiveGroup === candGroup);
    if (groupMatch) {
      if (groupMatch.normalizedKey === candidate.normalizedKey) {
        return { action: 'merge', existing: groupMatch, similarity: 1.0 };
      }
      return {
        action: 'supersede',
        existing: groupMatch,
        reason: `Updated exclusive group "${candGroup}"`,
      };
    }
  }

  // 2. Exact normalizedKey match
  const exactKeyMatch = sameType.find((m) => m.normalizedKey === candidate.normalizedKey);
  if (exactKeyMatch) {
    const oldVerdict = String(exactKeyMatch.metadata?.verdict ?? '').toUpperCase();
    const newVerdict = String(candidate.metadata?.verdict ?? '').toUpperCase();
    if (oldVerdict && newVerdict && oldVerdict !== newVerdict) {
      return {
        action: 'supersede',
        existing: exactKeyMatch,
        reason: `Outcome changed from ${oldVerdict} to ${newVerdict}`,
      };
    }
    return { action: 'merge', existing: exactKeyMatch, similarity: 1.0 };
  }

  // 3. Cosine + Jaccard semantic similarity match
  const candVec = computeSignedFeatureVector(candidate.content);
  for (const existing of sameType) {
    const existingVec =
      existing.embeddingVector && existing.embeddingVector.length === candVec.length
        ? existing.embeddingVector
        : computeSignedFeatureVector(existing.content);

    const cos = cosineSimilarity(candVec, existingVec);
    const jac = jaccardTokenSimilarity(candidate.content, existing.content);

    if (cos >= cosineThreshold || jac >= jaccardThreshold) {
      return {
        action: 'merge',
        existing,
        similarity: Number(Math.max(cos, jac).toFixed(4)),
      };
    }
  }

  return { action: 'create' };
}

/**
 * Prevents stale async jobs or retries from recreating explicitly deleted memories.
 */
export function isBlockedByDeletionTombstone(
  candidateCreatedAt: Date,
  lastDeletedAllAt: Date | null | undefined,
  deletedMatchingKeys: Set<string>,
  normalizedKey: string
): { blocked: boolean; reason?: string } {
  if (lastDeletedAllAt && candidateCreatedAt.getTime() <= lastDeletedAllAt.getTime()) {
    return {
      blocked: true,
      reason: 'Created before student executed delete-all memories',
    };
  }
  if (deletedMatchingKeys.has(normalizedKey)) {
    return {
      blocked: true,
      reason: `Memory key "${normalizedKey}" was explicitly deleted by student`,
    };
  }
  return { blocked: false };
}
