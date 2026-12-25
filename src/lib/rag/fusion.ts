/**
 * Phase 2: Provenance-Preserving Reciprocal Rank Fusion (RRF)
 *
 * Combines ranked retrieval items across semantic RAG, failure graph RAG,
 * external datasets, and personalized student memory while preserving
 * strict evidence hierarchy:
 *   1. Current submission / verified failure evidence (highest authority)
 *   2. Failure graph / PageRank root-cause evidence
 *   3. Personal student memory (learning context ONLY — never proof of a current bug)
 *   4. External practice datasets / web references
 */

import { reciprocalRankFusion } from './retrieval-algorithms';

export type RetrievalSourceKind =
  | 'current_submission'
  | 'failure_graph'
  | 'semantic_rag'
  | 'student_memory'
  | 'external_knowledge';

export interface FusableItem {
  id: string;
  source: RetrievalSourceKind;
  title: string;
  content: string;
  rawScore: number; // [0, 1]
  provenanceRef: string;
  isCurrentEvidence: boolean;
  metadata?: Record<string, unknown>;
}

export interface FusedContextItem extends FusableItem {
  fusedScore: number;
  sourceWeight: number;
  rank: number;
}

const DEFAULT_SOURCE_WEIGHTS: Record<RetrievalSourceKind, number> = {
  current_submission: 1.5,
  failure_graph: 1.25,
  semantic_rag: 1.0,
  external_knowledge: 0.75,
  student_memory: 0.65,
};

export interface FuseOptions {
  rrfK?: number;
  maxTotal?: number;
  sourceWeights?: Partial<Record<RetrievalSourceKind, number>>;
}

/**
 * Applies weighted RRF across independent retrieval branches without ever letting
 * lower-priority personal memory overwrite or impersonate current diagnostic evidence.
 */
export function fuseRetrievalBranches(
  branches: Partial<Record<RetrievalSourceKind, FusableItem[]>>,
  options?: FuseOptions
): FusedContextItem[] {
  const k = options?.rrfK ?? 60;
  const maxTotal = Math.max(1, Math.min(24, options?.maxTotal ?? 12));
  const weights: Record<RetrievalSourceKind, number> = {
    ...DEFAULT_SOURCE_WEIGHTS,
    ...(options?.sourceWeights ?? {}),
  };

  const itemByKey = new Map<string, FusableItem>();
  const rankedLists: Array<{ name: string; weight: number; orderedIds: string[] }> = [];

  for (const [sourceKey, items] of Object.entries(branches) as Array<
    [RetrievalSourceKind, FusableItem[] | undefined]
  >) {
    if (!items || items.length === 0) continue;

    const sorted = [...items].sort((a, b) => b.rawScore - a.rawScore);
    const orderedIds: string[] = [];

    for (const item of sorted) {
      const uniqueKey = `${sourceKey}::${item.id}`;
      // Enforce provenance invariant: student memory can NEVER claim isCurrentEvidence
      const safeItem: FusableItem =
        sourceKey === 'student_memory' || sourceKey === 'external_knowledge'
          ? { ...item, isCurrentEvidence: false }
          : item;
      itemByKey.set(uniqueKey, safeItem);
      orderedIds.push(uniqueKey);
    }

    rankedLists.push({
      name: sourceKey,
      weight: weights[sourceKey] ?? 1.0,
      orderedIds,
    });
  }

  if (rankedLists.length === 0) return [];

  const rrfScores = reciprocalRankFusion(rankedLists, k);
  const fused: FusedContextItem[] = [];

  for (const [uniqueKey, rrfScore] of rrfScores.entries()) {
    const item = itemByKey.get(uniqueKey);
    if (!item) continue;
    const sourceWeight = weights[item.source] ?? 1.0;
    const combinedScore = Number(
      Math.min(1.0, 0.65 * rrfScore + 0.35 * Math.max(0, Math.min(1, item.rawScore))).toFixed(4)
    );
    fused.push({
      ...item,
      fusedScore: combinedScore,
      sourceWeight,
      rank: 0,
    });
  }

  // Sort: current evidence priority boost tie-breaker, then fused score
  fused.sort((a, b) => {
    if (b.fusedScore !== a.fusedScore) return b.fusedScore - a.fusedScore;
    if (a.isCurrentEvidence !== b.isCurrentEvidence) return a.isCurrentEvidence ? -1 : 1;
    return b.sourceWeight - a.sourceWeight;
  });

  return fused.slice(0, maxTotal).map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
  }));
}
