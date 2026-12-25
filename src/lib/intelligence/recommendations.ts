/**
 * Phase 3: Adaptive Practice Recommendations & Spaced Repetition Scheduler
 *
 * Combines Bayesian Knowledge Tracing mastery estimates (`pKnown`, `uncertainty`)
 * with SM-2 spaced repetition review intervals (`nextReviewAt`, `intervalDays`)
 * to prioritize what the student should revise next.
 */

import type { ConceptMasterySnapshot } from './knowledge-tracing';

export interface PracticeConceptRecommendation {
  conceptSlug: string;
  conceptName: string;
  priorityScore: number; // [0, 100]
  urgency: 'due_now' | 'upcoming' | 'maintain';
  reason: string;
  pKnown: number;
  uncertainty: number;
  intervalDays: number;
  nextReviewAt: string | null;
  statusLabel: ConceptMasterySnapshot['statusLabel'];
}

/**
 * Generates deterministic, uncertainty-aware spaced-repetition study recommendations.
 */
export function buildMasteryRecommendations(
  snapshots: ConceptMasterySnapshot[],
  options?: { limit?: number; now?: Date }
): PracticeConceptRecommendation[] {
  const limit = Math.max(1, Math.min(20, options?.limit ?? 6));
  const now = options?.now ?? new Date();

  const recs: PracticeConceptRecommendation[] = snapshots.map((s) => {
    const masteryGap = 1 - s.pKnown; // higher gap => higher priority
    const dueMs = s.nextReviewAt ? new Date(s.nextReviewAt).getTime() : now.getTime();
    const daysOverdue = (now.getTime() - dueMs) / (1000 * 60 * 60 * 24);
    const isDue = daysOverdue >= 0;
    const overdueBonus = isDue ? Math.min(1, 0.4 + daysOverdue * 0.08) : 0;

    // Slight exploration boost for high uncertainty (few observations)
    const uncertaintyBonus = s.uncertainty * 0.35;

    const rawPriority = (0.55 * masteryGap + 0.30 * overdueBonus + 0.15 * uncertaintyBonus) * 100;
    const priorityScore = Number(Math.max(0, Math.min(100, rawPriority)).toFixed(1));

    let urgency: PracticeConceptRecommendation['urgency'] = 'maintain';
    if (isDue || s.statusLabel === 'needs_review') {
      urgency = 'due_now';
    } else if (s.pKnown < 0.78 || daysOverdue >= -3) {
      urgency = 'upcoming';
    }

    const pctKnown = Math.round(s.pKnown * 100);
    const pctUnc = Math.round(s.uncertainty * 100);

    let reason: string;
    if (s.statusLabel === 'uncertain') {
      reason = `Estimated ${pctKnown}% mastery (±${pctUnc}% uncertainty from ${s.observationCount} attempt${s.observationCount === 1 ? '' : 's'}). Solve one targeted problem to tighten estimate.`;
    } else if (urgency === 'due_now') {
      reason = `Due for spaced repetition review (estimated ${pctKnown}% mastery, ±${pctUnc}% uncertainty, interval ${s.intervalDays}d).`;
    } else if (s.statusLabel === 'needs_review') {
      reason = `Recurring gap detected (${s.incorrectCount} failed vs ${s.correctCount} accepted; estimated ${pctKnown}% mastery).`;
    } else if (urgency === 'upcoming') {
      reason = `Developing proficiency (${pctKnown}% ± ${pctUnc}%). Next scheduled review in ${s.intervalDays}d.`;
    } else {
      reason = `Strong retention (${pctKnown}% ± ${pctUnc}%). Maintain with periodic spaced review.`;
    }

    return {
      conceptSlug: s.conceptSlug,
      conceptName: s.conceptName,
      priorityScore,
      urgency,
      reason,
      pKnown: s.pKnown,
      uncertainty: s.uncertainty,
      intervalDays: s.intervalDays,
      nextReviewAt: s.nextReviewAt,
      statusLabel: s.statusLabel,
    };
  });

  return recs
    .sort((a, b) => b.priorityScore - a.priorityScore)
    .slice(0, limit);
}
