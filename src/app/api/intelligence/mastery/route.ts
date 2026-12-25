import { NextRequest, NextResponse } from 'next/server';
import { resolveAuthenticatedStudentId, memoryUnauthorizedResponse } from '@/lib/auth/session-user';
import {
  getStudentConceptMastery,
  recomputeStudentMasteryFromHistory,
} from '@/lib/intelligence/knowledge-tracing';
import { buildMasteryRecommendations } from '@/lib/intelligence/recommendations';

export const dynamic = 'force-dynamic';

/**
 * GET /api/intelligence/mastery
 * Returns authenticated student's BKT concept mastery estimates (with uncertainty)
 * and spaced-repetition recommendations. Recomputes on first read if empty.
 */
export async function GET(request: NextRequest) {
  const userId = await resolveAuthenticatedStudentId(request);
  if (!userId) return memoryUnauthorizedResponse();

  try {
    let concepts = await getStudentConceptMastery(userId);
    if (concepts.length === 0) {
      concepts = await recomputeStudentMasteryFromHistory(userId);
    }

    const recommendations = buildMasteryRecommendations(concepts, { limit: 8 });
    return NextResponse.json({
      success: true,
      data: {
        concepts,
        recommendations,
        summary: {
          trackedConcepts: concepts.length,
          masteredCount: concepts.filter((c) => c.statusLabel === 'mastered').length,
          needsReviewCount: concepts.filter((c) => c.statusLabel === 'needs_review').length,
          uncertainCount: concepts.filter((c) => c.statusLabel === 'uncertain').length,
          dueNowCount: recommendations.filter((r) => r.urgency === 'due_now').length,
        },
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'MASTERY_FETCH_FAILED',
          message: error instanceof Error ? error.message : 'Failed to load concept mastery.',
        },
      },
      { status: 500 }
    );
  }
}

/**
 * POST /api/intelligence/mastery
 * Recomputes BKT concept mastery deterministically from verified SubmissionEvent history.
 */
export async function POST(request: NextRequest) {
  const userId = await resolveAuthenticatedStudentId(request);
  if (!userId) return memoryUnauthorizedResponse();

  try {
    const concepts = await recomputeStudentMasteryFromHistory(userId);
    const recommendations = buildMasteryRecommendations(concepts, { limit: 8 });
    return NextResponse.json({
      success: true,
      data: {
        concepts,
        recommendations,
        recomputed: true,
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'MASTERY_RECOMPUTE_FAILED',
          message: error instanceof Error ? error.message : 'Failed to recompute concept mastery.',
        },
      },
      { status: 500 }
    );
  }
}
