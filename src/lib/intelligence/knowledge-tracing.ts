/**
 * Phase 3: Bayesian Knowledge Tracing (BKT)
 *
 * Estimates student mastery P(L_t) for each coding concept using verified
 * submission observations only (never chat messages or ungrounded self-reports).
 * Always exposes epistemic uncertainty so low-observation estimates are flagged.
 *
 * Standard BKT equations:
 *   Given observation obs ∈ {0, 1}:
 *   - If obs = 1 (Accepted):
 *       P(L_t | obs=1) = [P(L_{t-1}) * (1 - pSlip)] /
 *                        [P(L_{t-1}) * (1 - pSlip) + (1 - P(L_{t-1})) * pGuess]
 *   - If obs = 0 (Failed verdict):
 *       P(L_t | obs=0) = [P(L_{t-1}) * pSlip] /
 *                        [P(L_{t-1}) * pSlip + (1 - P(L_{t-1})) * (1 - pGuess)]
 *   - Learning transition:
 *       P(L_t) = P(L_t | obs) + (1 - P(L_t | obs)) * pLearn
 */

import { randomUUID } from 'node:crypto';
const createId = () => randomUUID();
import { prisma } from '@/lib/db/prisma';
import { registerBktJobProcessor } from '@/lib/memory/lifecycle';
import { updateSM2 } from '@/lib/practice-queue/sm2';

export interface BKTParameters {
  pInit: number;
  pLearn: number;
  pGuess: number;
  pSlip: number;
}

export const DEFAULT_BKT_PARAMS: BKTParameters = {
  pInit: 0.25,
  pLearn: 0.15,
  pGuess: 0.20,
  pSlip: 0.10,
};

export interface BKTState {
  pKnown: number;
  pInit: number;
  pLearn: number;
  pGuess: number;
  pSlip: number;
  uncertainty: number;
  observationCount: number;
  correctCount: number;
  incorrectCount: number;
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
  nextReviewAt: Date | null;
}

export type MasteryStatusLabel = 'mastered' | 'developing' | 'needs_review' | 'uncertain';

export interface ConceptMasterySnapshot {
  id: string;
  conceptSlug: string;
  conceptName: string;
  pKnown: number;
  uncertainty: number;
  observationCount: number;
  correctCount: number;
  incorrectCount: number;
  lastObservationAt: string | null;
  nextReviewAt: string | null;
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
  statusLabel: MasteryStatusLabel;
}

export function slugifyConcept(topic: string): string {
  return topic
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'general';
}

/**
 * Computes epistemic uncertainty in [0.05, 1.0]:
 * Combines Bernoulli posterior variance proxy with sample-size decay so
 * 0–2 observations clearly expose high uncertainty.
 */
export function computeMasteryUncertainty(pKnown: number, observationCount: number): number {
  const sampleUncertainty = 1 / Math.sqrt(observationCount + 1);
  const bernoulliSpread = Math.sqrt(Math.max(0, pKnown * (1 - pKnown))) * 2; // in [0, 1]
  const combined = 0.65 * sampleUncertainty + 0.35 * bernoulliSpread;
  return Number(Math.max(0.05, Math.min(1.0, combined)).toFixed(4));
}

export function classifyMasteryStatus(
  pKnown: number,
  uncertainty: number,
  observationCount: number
): MasteryStatusLabel {
  if (observationCount < 2 || uncertainty >= 0.62) return 'uncertain';
  if (pKnown >= 0.8 && uncertainty < 0.45) return 'mastered';
  if (pKnown < 0.45) return 'needs_review';
  return 'developing';
}

/**
 * Pure BKT + SM-2 single observation update.
 */
export function updateBKTState(
  prev: BKTState,
  isCorrect: boolean,
  observedAt: Date = new Date()
): BKTState {
  const pPrior = Math.max(0.001, Math.min(0.999, prev.pKnown));
  const pLearn = Math.max(0.01, Math.min(0.95, prev.pLearn));
  const pGuess = Math.max(0.01, Math.min(0.49, prev.pGuess));
  const pSlip = Math.max(0.01, Math.min(0.49, prev.pSlip));

  let posterior: number;
  if (isCorrect) {
    const num = pPrior * (1 - pSlip);
    const den = num + (1 - pPrior) * pGuess;
    posterior = den > 0 ? num / den : pPrior;
  } else {
    const num = pPrior * pSlip;
    const den = num + (1 - pPrior) * (1 - pGuess);
    posterior = den > 0 ? num / den : pPrior;
  }

  const nextKnown = Math.max(0.01, Math.min(0.99, posterior + (1 - posterior) * pLearn));
  const observationCount = prev.observationCount + 1;
  const correctCount = prev.correctCount + (isCorrect ? 1 : 0);
  const incorrectCount = prev.incorrectCount + (isCorrect ? 0 : 1);
  const uncertainty = computeMasteryUncertainty(nextKnown, observationCount);

  // Map verified outcome to SM-2 recall quality (1-5) for spaced repetition scheduling
  const quality = isCorrect ? (nextKnown >= 0.82 ? 5 : 4) : nextKnown >= 0.4 ? 2 : 1;
  const sm2 = updateSM2(
    {
      repetitions: prev.repetitions,
      easeFactor: prev.easeFactor,
      interval: prev.intervalDays,
    },
    quality,
    observedAt
  );

  return {
    pKnown: Number(nextKnown.toFixed(4)),
    pInit: prev.pInit,
    pLearn: prev.pLearn,
    pGuess: prev.pGuess,
    pSlip: prev.pSlip,
    uncertainty,
    observationCount,
    correctCount,
    incorrectCount,
    intervalDays: sm2.interval,
    easeFactor: Number(sm2.easeFactor.toFixed(3)),
    repetitions: sm2.repetitions,
    nextReviewAt: sm2.nextReview,
  };
}

export function isSubmissionAccepted(status: string): boolean {
  const s = status.trim().toLowerCase();
  return s === 'accepted' || s === 'ac';
}

function toSnapshot(row: {
  id: string;
  conceptSlug: string;
  conceptName: string;
  pKnown: number;
  uncertainty: number;
  observationCount: number;
  correctCount: number;
  incorrectCount: number;
  lastObservationAt: Date | null;
  nextReviewAt: Date | null;
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
}): ConceptMasterySnapshot {
  return {
    id: row.id,
    conceptSlug: row.conceptSlug,
    conceptName: row.conceptName,
    pKnown: row.pKnown,
    uncertainty: row.uncertainty,
    observationCount: row.observationCount,
    correctCount: row.correctCount,
    incorrectCount: row.incorrectCount,
    lastObservationAt: row.lastObservationAt ? row.lastObservationAt.toISOString() : null,
    nextReviewAt: row.nextReviewAt ? row.nextReviewAt.toISOString() : null,
    intervalDays: row.intervalDays,
    easeFactor: row.easeFactor,
    repetitions: row.repetitions,
    statusLabel: classifyMasteryStatus(row.pKnown, row.uncertainty, row.observationCount),
  };
}

/**
 * Applies a single verified submission observation to all associated concept topics.
 * Idempotent per `lastObservationSourceId` to avoid double-counting retried jobs.
 */
export async function applySubmissionObservationToBKT(input: {
  userId: string;
  submissionId: string;
  topics: string[];
  status: string;
  observedAt?: Date;
}): Promise<ConceptMasterySnapshot[]> {
  if (!input.userId || !input.submissionId || input.topics.length === 0) return [];
  const isCorrect = isSubmissionAccepted(input.status);
  const observedAt = input.observedAt ?? new Date();
  const updatedSnapshots: ConceptMasterySnapshot[] = [];

  for (const rawTopic of Array.from(new Set(input.topics.map((t) => t.trim()).filter(Boolean)))) {
    const conceptSlug = slugifyConcept(rawTopic);
    const existing = await prisma.conceptMastery.findUnique({
      where: { userId_conceptSlug: { userId: input.userId, conceptSlug } },
    });

    if (existing?.lastObservationSourceId === input.submissionId) {
      updatedSnapshots.push(toSnapshot(existing));
      continue;
    }

    const baseState: BKTState = existing
      ? {
          pKnown: existing.pKnown,
          pInit: existing.pInit,
          pLearn: existing.pLearn,
          pGuess: existing.pGuess,
          pSlip: existing.pSlip,
          uncertainty: existing.uncertainty,
          observationCount: existing.observationCount,
          correctCount: existing.correctCount,
          incorrectCount: existing.incorrectCount,
          intervalDays: existing.intervalDays,
          easeFactor: existing.easeFactor,
          repetitions: existing.repetitions,
          nextReviewAt: existing.nextReviewAt,
        }
      : {
          pKnown: DEFAULT_BKT_PARAMS.pInit,
          pInit: DEFAULT_BKT_PARAMS.pInit,
          pLearn: DEFAULT_BKT_PARAMS.pLearn,
          pGuess: DEFAULT_BKT_PARAMS.pGuess,
          pSlip: DEFAULT_BKT_PARAMS.pSlip,
          uncertainty: computeMasteryUncertainty(DEFAULT_BKT_PARAMS.pInit, 0),
          observationCount: 0,
          correctCount: 0,
          incorrectCount: 0,
          intervalDays: 1,
          easeFactor: 2.5,
          repetitions: 0,
          nextReviewAt: null,
        };

    const next = updateBKTState(baseState, isCorrect, observedAt);

    const saved = await prisma.conceptMastery.upsert({
      where: { userId_conceptSlug: { userId: input.userId, conceptSlug } },
      update: {
        conceptName: rawTopic,
        pKnown: next.pKnown,
        uncertainty: next.uncertainty,
        observationCount: next.observationCount,
        correctCount: next.correctCount,
        incorrectCount: next.incorrectCount,
        lastObservationAt: observedAt,
        lastObservationSourceId: input.submissionId,
        nextReviewAt: next.nextReviewAt,
        intervalDays: next.intervalDays,
        easeFactor: next.easeFactor,
        repetitions: next.repetitions,
      },
      create: {
        id: createId(),
        userId: input.userId,
        conceptSlug,
        conceptName: rawTopic,
        pKnown: next.pKnown,
        pInit: next.pInit,
        pLearn: next.pLearn,
        pGuess: next.pGuess,
        pSlip: next.pSlip,
        uncertainty: next.uncertainty,
        observationCount: next.observationCount,
        correctCount: next.correctCount,
        incorrectCount: next.incorrectCount,
        lastObservationAt: observedAt,
        lastObservationSourceId: input.submissionId,
        nextReviewAt: next.nextReviewAt,
        intervalDays: next.intervalDays,
        easeFactor: next.easeFactor,
        repetitions: next.repetitions,
      },
    });

    updatedSnapshots.push(toSnapshot(saved));
  }

  return updatedSnapshots;
}

/**
 * Rebuilds concept mastery deterministically from the authenticated student's
 * chronological verified coding submissions (`SubmissionEvent`).
 */
export async function recomputeStudentMasteryFromHistory(
  userId: string
): Promise<ConceptMasterySnapshot[]> {
  if (!userId) return [];

  const submissions = await prisma.submissionEvent.findMany({
    where: { userId },
    orderBy: { timestamp: 'asc' },
    include: {
      problem: {
        select: { topics: true },
      },
    },
  });

  // Strict ownership defense-in-depth
  const owned = submissions.filter(
    (s) => s.userId === userId && typeof s.code === 'string' && s.code.trim().length > 0
  );

  const stateBySlug = new Map<
    string,
    { conceptName: string; state: BKTState; lastSourceId: string; lastAt: Date }
  >();

  for (const sub of owned) {
    const topics = Array.isArray(sub.problem?.topics) ? sub.problem.topics : [];
    const correct = isSubmissionAccepted(sub.status);

    for (const rawTopic of Array.from(new Set(topics.map((t) => t.trim()).filter(Boolean)))) {
      const slug = slugifyConcept(rawTopic);
      const current = stateBySlug.get(slug) ?? {
        conceptName: rawTopic,
        state: {
          pKnown: DEFAULT_BKT_PARAMS.pInit,
          pInit: DEFAULT_BKT_PARAMS.pInit,
          pLearn: DEFAULT_BKT_PARAMS.pLearn,
          pGuess: DEFAULT_BKT_PARAMS.pGuess,
          pSlip: DEFAULT_BKT_PARAMS.pSlip,
          uncertainty: computeMasteryUncertainty(DEFAULT_BKT_PARAMS.pInit, 0),
          observationCount: 0,
          correctCount: 0,
          incorrectCount: 0,
          intervalDays: 1,
          easeFactor: 2.5,
          repetitions: 0,
          nextReviewAt: null,
        },
        lastSourceId: sub.id,
        lastAt: sub.timestamp,
      };

      const nextState = updateBKTState(current.state, correct, sub.timestamp);
      stateBySlug.set(slug, {
        conceptName: rawTopic,
        state: nextState,
        lastSourceId: sub.id,
        lastAt: sub.timestamp,
      });
    }
  }

  const results: ConceptMasterySnapshot[] = [];
  for (const [conceptSlug, entry] of stateBySlug.entries()) {
    const saved = await prisma.conceptMastery.upsert({
      where: { userId_conceptSlug: { userId, conceptSlug } },
      update: {
        conceptName: entry.conceptName,
        pKnown: entry.state.pKnown,
        uncertainty: entry.state.uncertainty,
        observationCount: entry.state.observationCount,
        correctCount: entry.state.correctCount,
        incorrectCount: entry.state.incorrectCount,
        lastObservationAt: entry.lastAt,
        lastObservationSourceId: entry.lastSourceId,
        nextReviewAt: entry.state.nextReviewAt,
        intervalDays: entry.state.intervalDays,
        easeFactor: entry.state.easeFactor,
        repetitions: entry.state.repetitions,
      },
      create: {
        id: createId(),
        userId,
        conceptSlug,
        conceptName: entry.conceptName,
        pKnown: entry.state.pKnown,
        pInit: entry.state.pInit,
        pLearn: entry.state.pLearn,
        pGuess: entry.state.pGuess,
        pSlip: entry.state.pSlip,
        uncertainty: entry.state.uncertainty,
        observationCount: entry.state.observationCount,
        correctCount: entry.state.correctCount,
        incorrectCount: entry.state.incorrectCount,
        lastObservationAt: entry.lastAt,
        lastObservationSourceId: entry.lastSourceId,
        nextReviewAt: entry.state.nextReviewAt,
        intervalDays: entry.state.intervalDays,
        easeFactor: entry.state.easeFactor,
        repetitions: entry.state.repetitions,
      },
    });
    results.push(toSnapshot(saved));
  }

  return results.sort((a, b) => a.pKnown - b.pKnown);
}

export async function getStudentConceptMastery(
  userId: string
): Promise<ConceptMasterySnapshot[]> {
  if (!userId) return [];
  const rows = await prisma.conceptMastery.findMany({
    where: { userId },
    orderBy: [{ pKnown: 'asc' }, { uncertainty: 'desc' }],
  });
  return rows.filter((r) => r.userId === userId).map(toSnapshot);
}

export function formatMasteryContextSummary(snapshots: ConceptMasterySnapshot[]): string {
  if (snapshots.length === 0) return '';
  return snapshots
    .slice(0, 6)
    .map(
      (s) =>
        `- ${s.conceptName}: P(known)=${Math.round(s.pKnown * 100)}% ± ${Math.round(s.uncertainty * 100)}% (${s.observationCount} obs, status=${s.statusLabel}${s.nextReviewAt ? `, nextReview=${s.nextReviewAt.slice(0, 10)}` : ''})`
    )
    .join('\n');
}

// Register durable job worker handler for `bkt_update`
registerBktJobProcessor(async (userId, payload) => {
  if (payload.mode === 'recompute') {
    await recomputeStudentMasteryFromHistory(userId);
    return;
  }
  const submissionId = String(payload.submissionId ?? '');
  const topics = Array.isArray(payload.topics) ? payload.topics.map(String) : [];
  const status = String(payload.status ?? 'Wrong Answer');
  const observedAt =
    typeof payload.observedAt === 'string' ? new Date(payload.observedAt) : new Date();
  await applySubmissionObservationToBKT({
    userId,
    submissionId,
    topics,
    status,
    observedAt,
  });
});
