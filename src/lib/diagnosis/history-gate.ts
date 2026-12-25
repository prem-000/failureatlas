/**
 * src/lib/diagnosis/history-gate.ts
 *
 * Mandatory History Validation Gate (Phase 1 Section 4.2).
 * Verifies whether the authenticated student has eligible coding submission history
 * BEFORE invoking embeddings, external retrieval, web research, or LLM generation.
 * Strictly enforces userId filtering and distinguishes empty history from DB failures.
 */

import { prisma } from '@/lib/db/prisma';
import { recordDbQuery } from './telemetry';

export const NO_HISTORY_GATE_MESSAGE =
  'You do not have any coding practice history yet. Complete a coding problem and submit your solution to unlock AI Chat and Failure Diagnosis.';

export const DB_FAILURE_GATE_MESSAGE =
  'Unable to access your coding practice history right now due to a database connection issue. Please try again shortly.';

export interface StudentProblemSummary {
  problemId: string;
  slug: string;
  title: string;
  platform: string;
  difficulty: string;
  topics: string[];
  attemptCount: number;
  acceptedCount: number;
  failedCount: number;
  hasAccepted: boolean;
  latestStatus: string;
  effectiveStatus: string;
  latestTimestamp: Date;
  statuses: string[];
}

export interface StudentSubmissionRecord {
  id: string;
  eventId: string;
  userId: string;
  problemId: string;
  platform: string;
  status: string;
  language: string;
  code: string;
  failedTestCase: string | null;
  runtime: number | null;
  memory: number | null;
  testCasesPassed: number | null;
  totalTestCases: number | null;
  attemptNumber: number;
  timestamp: Date;
  problem: {
    id: string;
    slug: string;
    title: string;
    platform: string;
    difficulty: string;
    topics: string[];
    url: string | null;
  };
  evidence?: Array<{
    id: string;
    type: string;
    description: string;
    confidence: number;
    rootCauseHypotheses: Array<{
      rootCauseType: string;
      name: string;
      confidence: number;
    }>;
  }>;
  failureExplanation?: {
    rootCause: string;
    rootCauseCategory: string;
    reason: string;
    logicBreakdown: string;
    learningConcept: string;
    recommendation: string;
    confidence: number;
  } | null;
  codeEvidence?: { id: string } | null;
  networkEvidence?: { id: string } | null;
  behaviorEvidence?: { id: string } | null;
  diagnosis?: { id: string } | null;
}

/**
 * Verifies a persisted coding submission contains usable diagnostic evidence
 * (non-empty submitted code OR attached evidence/explanation/diagnosis).
 * Chat messages or memory preferences alone do NOT qualify.
 */
export function hasUsableDiagnosticEvidence(sub: StudentSubmissionRecord): boolean {
  const hasCode = typeof sub.code === 'string' && sub.code.trim().length > 0;
  const hasEvidenceRows = Array.isArray(sub.evidence) && sub.evidence.length > 0;
  const hasExplanation = Boolean(sub.failureExplanation);
  const hasLinkedEvidence = Boolean(
    sub.codeEvidence || sub.networkEvidence || sub.behaviorEvidence || sub.diagnosis
  );
  return hasCode || hasEvidenceRows || hasExplanation || hasLinkedEvidence;
}

export interface HistoryGateResult {
  status: 'eligible' | 'no_history' | 'db_error';
  userId: string;
  totalSubmissions: number;
  distinctProblemsCount: number;
  acceptedProblemsCount: number;
  unresolvedProblemsCount: number;
  problemSummaries: StudentProblemSummary[];
  submissions: StudentSubmissionRecord[];
  message?: string;
  errorDetail?: string;
}

/**
 * Checks whether the authenticated student has eligible coding practice history.
 * Distinguishes empty history (`status: 'no_history'`) from database errors (`status: 'db_error'`).
 */
export async function checkStudentHistoryEligibility(userId: string): Promise<HistoryGateResult> {
  if (!userId || !userId.trim()) {
    return {
      status: 'no_history',
      userId: userId || '',
      totalSubmissions: 0,
      distinctProblemsCount: 0,
      acceptedProblemsCount: 0,
      unresolvedProblemsCount: 0,
      problemSummaries: [],
      submissions: [],
      message: NO_HISTORY_GATE_MESSAGE,
    };
  }

  try {
    recordDbQuery(1);
    const submissions = (await prisma.submissionEvent.findMany({
      where: { userId },
      orderBy: { timestamp: 'desc' },
      include: {
        problem: true,
        evidence: {
          include: {
            rootCauseHypotheses: true,
          },
        },
        failureExplanation: true,
        codeEvidence: { select: { id: true } },
        networkEvidence: { select: { id: true } },
        behaviorEvidence: { select: { id: true } },
        diagnosis: { select: { id: true } },
      },
    })) as unknown as StudentSubmissionRecord[];

    // Defense-in-depth ownership enforcement + usable diagnostic evidence requirement
    const ownedSubmissions = submissions.filter(
      (s) => s.userId === userId && hasUsableDiagnosticEvidence(s)
    );

    if (ownedSubmissions.length === 0) {
      return {
        status: 'no_history',
        userId,
        totalSubmissions: 0,
        distinctProblemsCount: 0,
        acceptedProblemsCount: 0,
        unresolvedProblemsCount: 0,
        problemSummaries: [],
        submissions: [],
        message: NO_HISTORY_GATE_MESSAGE,
      };
    }

    const byProblem = new Map<string, StudentProblemSummary>();

    for (const sub of ownedSubmissions) {
      const prob = sub.problem;
      if (!prob) continue;

      const key = prob.id;
      const isAccepted = sub.status === 'Accepted';

      if (!byProblem.has(key)) {
        byProblem.set(key, {
          problemId: prob.id,
          slug: prob.slug,
          title: prob.title,
          platform: prob.platform || sub.platform || 'leetcode',
          difficulty: prob.difficulty || 'Unknown',
          topics: Array.isArray(prob.topics) ? prob.topics : [],
          attemptCount: 0,
          acceptedCount: 0,
          failedCount: 0,
          hasAccepted: false,
          latestStatus: sub.status,
          effectiveStatus: sub.status,
          latestTimestamp: sub.timestamp,
          statuses: [],
        });
      }

      const summary = byProblem.get(key)!;
      summary.attemptCount += 1;
      if (isAccepted) {
        summary.acceptedCount += 1;
        summary.hasAccepted = true;
      } else {
        summary.failedCount += 1;
      }
      summary.statuses.push(sub.status);
    }

    const problemSummaries = Array.from(byProblem.values()).map((summary) => ({
      ...summary,
      effectiveStatus: summary.hasAccepted ? 'Accepted' : summary.latestStatus,
    }));

    const acceptedProblemsCount = problemSummaries.filter((p) => p.hasAccepted).length;
    const unresolvedProblemsCount = problemSummaries.length - acceptedProblemsCount;

    return {
      status: 'eligible',
      userId,
      totalSubmissions: ownedSubmissions.length,
      distinctProblemsCount: problemSummaries.length,
      acceptedProblemsCount,
      unresolvedProblemsCount,
      problemSummaries,
      submissions: ownedSubmissions,
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error('[HistoryGate] Database query failed:', errorMsg);
    return {
      status: 'db_error',
      userId,
      totalSubmissions: 0,
      distinctProblemsCount: 0,
      acceptedProblemsCount: 0,
      unresolvedProblemsCount: 0,
      problemSummaries: [],
      submissions: [],
      message: DB_FAILURE_GATE_MESSAGE,
      errorDetail: errorMsg,
    };
  }
}
