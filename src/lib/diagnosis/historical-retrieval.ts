/**
 * src/lib/diagnosis/historical-retrieval.ts
 *
 * Adaptive Historical Retrieval Engine for Praxis Diagnosis.
 * Retrieves, filters, ranks, and explains personal historical submissions.
 * Enforces strict authenticated userId isolation, uses real BM25 + signed cosine similarity,
 * preserves multiple attempts when diagnosing a specific problem or listing history,
 * and avoids attaching unrelated submissions.
 */

import { prisma } from '@/lib/db/prisma';
import type { HistoricalEvidenceItem } from '@/types/diagnosis-v2';
import type { InterpretedQuery } from './query-interpreter';
import {
  computeSignedFeatureVector,
  cosineSimilarity,
  detectAndSanitizePromptInjection,
  scoreBM25Corpus,
  tokenizeTechnicalText,
} from '@/lib/rag/retrieval-algorithms';
import { recordDbQuery } from './telemetry';
import type { StudentSubmissionRecord } from './history-gate';

export interface RetrievalOutcome {
  state: 'matches_found' | 'no_relevant_evidence' | 'no_history' | 'not_requested';
  items: Array<HistoricalEvidenceItem & { ownerUserId?: string }>;
  totalUserHistoryCount: number;
  matchedCount: number;
  explicitSubmissionFound?: boolean;
}

export interface RetrievalFeedbackWeight {
  usefulSubmissionIds: Set<string>;
  incorrectSubmissionIds: Set<string>;
}

/**
 * Generates an explanation for why a historical problem was selected for the query.
 */
export function generateEvidenceExplanation(
  queryTopic: string,
  problemTitle: string,
  problemTopics: string[],
  submissionStatus: string,
  rootCauseName: string,
  failureMechanism?: string
): string {
  const isFailure = submissionStatus !== 'Accepted';
  const topicMatch =
    problemTopics.some((t) => t.toLowerCase().includes(queryTopic.toLowerCase())) ||
    queryTopic.toLowerCase().includes(problemTitle.toLowerCase());

  if (failureMechanism && failureMechanism.length > 20) {
    return `Relevant to your ${queryTopic} query because this attempt on ${problemTitle} exhibited a ${rootCauseName || 'verified logic error'}: ${failureMechanism}.`;
  }

  if (isFailure && topicMatch) {
    return `Relevant to your ${queryTopic} question because this previous attempt contains verified evidence of a ${rootCauseName || 'boundary issue'}. Both the historical failure and the current topic involve ${problemTopics[0] || queryTopic} handling.`;
  }

  if (isFailure) {
    return `Retrieved from your verified practice history because your ${problemTitle} attempt resulted in ${submissionStatus} (${rootCauseName || 'algorithmic bug'}).`;
  }

  return `Verified submission record on ${problemTitle} (${submissionStatus}) within ${problemTopics.join(', ') || queryTopic}.`;
}

export async function retrieveHistoricalEvidence(
  userId: string,
  interpreted: InterpretedQuery,
  feedbackWeights?: RetrievalFeedbackWeight,
  limit: number = 6,
  options?: {
    targetProblemSlug?: string;
    includeMultipleAttemptsPerProblem?: boolean;
    preloadedSubmissions?: StudentSubmissionRecord[];
  }
): Promise<RetrievalOutcome> {
  // General technical queries that do not require personal history must not attach history cards
  if (!interpreted.requiresPersonalHistory && interpreted.route === 'general_technical') {
    return {
      state: 'not_requested',
      items: [],
      totalUserHistoryCount: 0,
      matchedCount: 0,
    };
  }

  if (!userId) {
    return {
      state: 'no_history',
      items: [],
      totalUserHistoryCount: 0,
      matchedCount: 0,
    };
  }

  let candidateSubmissions: StudentSubmissionRecord[] = [];

  if (options?.preloadedSubmissions) {
    candidateSubmissions = options.preloadedSubmissions.filter((s) => s.userId === userId);
  } else {
    recordDbQuery(1);
    candidateSubmissions = (await prisma.submissionEvent.findMany({
      where: { userId },
      orderBy: { timestamp: 'desc' },
      take: 100,
      include: {
        problem: true,
        evidence: {
          include: { rootCauseHypotheses: true },
        },
        failureExplanation: true,
      },
    })) as unknown as StudentSubmissionRecord[];
    candidateSubmissions = candidateSubmissions.filter((s) => s.userId === userId);
  }

  const totalCount = candidateSubmissions.length;

  if (totalCount === 0) {
    return {
      state: 'no_history',
      items: [],
      totalUserHistoryCount: 0,
      matchedCount: 0,
    };
  }

  // 1. Explicit target problem slug filter (e.g. "Why did I fail Container With Most Water?")
  if (options?.targetProblemSlug) {
    const slugLower = options.targetProblemSlug.toLowerCase();
    const matchingProblemSubs = candidateSubmissions.filter(
      (s) => (s.problem?.slug || '').toLowerCase() === slugLower
    );

    if (matchingProblemSubs.length === 0) {
      return {
        state: 'no_relevant_evidence',
        items: [],
        totalUserHistoryCount: totalCount,
        matchedCount: 0,
        explicitSubmissionFound: false,
      };
    }

    const mapped = matchingProblemSubs.slice(0, limit).map((sub) => {
      const rootCauseName =
        sub.failureExplanation?.rootCause ||
        sub.evidence?.[0]?.rootCauseHypotheses?.[0]?.name ||
        (sub.status !== 'Accepted' ? 'Unresolved Logic / Boundary Hypothesis' : 'Accepted Solution');

      const codeSan = detectAndSanitizePromptInjection(sub.code || '');
      const mechanism = sub.failureExplanation?.reason;

      return {
        id: sub.eventId || sub.id,
        ownerUserId: sub.userId,
        problemTitle: sub.problem?.title || 'Problem',
        problemSlug: sub.problem?.slug || 'problem',
        platform: sub.platform || 'leetcode',
        difficulty: sub.problem?.difficulty || 'Medium',
        status: sub.status,
        timestamp: sub.timestamp.toISOString(),
        topic: sub.problem?.topics?.[0] || interpreted.mainTopic,
        rootCauseOrPattern: rootCauseName,
        relevanceScore: sub.status !== 'Accepted' ? 98 : 92,
        selectionReason: `Attempt #${sub.attemptNumber} on ${sub.problem?.title}: ${sub.status}${sub.failedTestCase ? ` (failed test: ${sub.failedTestCase.slice(0, 80)})` : ''}. ${mechanism || ''}`.trim(),
        codeSnippet: codeSan.clean ? codeSan.clean.slice(0, 300) : undefined,
        provenance: {
          sourceId: sub.id,
          retrievalTimestamp: new Date().toISOString(),
          queryUsed: interpreted.originalQuery,
        },
      };
    });

    return {
      state: 'matches_found',
      items: mapped,
      totalUserHistoryCount: totalCount,
      matchedCount: mapped.length,
      explicitSubmissionFound: true,
    };
  }

  // 2. Explicit submission constraint handling (e.g. "my last wrong submission")
  if (interpreted.explicitSubmissionReference && interpreted.submissionFilter) {
    const filter = interpreted.submissionFilter;
    const filtered = candidateSubmissions.filter((sub) => {
      if (filter.status === 'any_failure' && sub.status === 'Accepted') return false;
      if (filter.status && filter.status !== 'any' && filter.status !== 'any_failure' && sub.status !== filter.status) {
        return false;
      }
      if (
        filter.problemTitle &&
        !sub.problem?.title?.toLowerCase().includes(filter.problemTitle.toLowerCase())
      ) {
        return false;
      }
      return true;
    });

    const explicitSub = filtered[0];
    if (explicitSub) {
      const rootCauseName =
        explicitSub.failureExplanation?.rootCause ||
        explicitSub.evidence?.[0]?.rootCauseHypotheses?.[0]?.name ||
        (explicitSub.status !== 'Accepted' ? 'Boundary Condition Error' : 'Accepted Solution');

      const explanation = generateEvidenceExplanation(
        interpreted.mainTopic,
        explicitSub.problem?.title || 'Problem',
        explicitSub.problem?.topics || [],
        explicitSub.status,
        rootCauseName,
        explicitSub.failureExplanation?.reason
      );

      const codeSan = detectAndSanitizePromptInjection(explicitSub.code || '');

      const item: HistoricalEvidenceItem & { ownerUserId?: string } = {
        id: explicitSub.eventId || explicitSub.id,
        ownerUserId: explicitSub.userId,
        problemTitle: explicitSub.problem?.title || 'Algorithmic Problem',
        problemSlug: explicitSub.problem?.slug || 'problem',
        platform: explicitSub.platform || 'leetcode',
        difficulty: explicitSub.problem?.difficulty || 'Medium',
        status: explicitSub.status,
        timestamp: explicitSub.timestamp.toISOString(),
        topic: explicitSub.problem?.topics?.[0] || interpreted.mainTopic,
        rootCauseOrPattern: rootCauseName,
        relevanceScore: 98,
        selectionReason: `Resolved as your requested latest ${explicitSub.status} attempt. ${explanation}`,
        codeSnippet: codeSan.clean ? codeSan.clean.slice(0, 300) : undefined,
        provenance: {
          sourceId: explicitSub.id,
          retrievalTimestamp: new Date().toISOString(),
          queryUsed: interpreted.originalQuery,
        },
      };

      return {
        state: 'matches_found',
        items: [item],
        totalUserHistoryCount: totalCount,
        matchedCount: 1,
        explicitSubmissionFound: true,
      };
    }

    return {
      state: 'no_relevant_evidence',
      items: [],
      totalUserHistoryCount: totalCount,
      matchedCount: 0,
      explicitSubmissionFound: false,
    };
  }

  // 3. Hybrid Lexical (BM25) + Zero-Mean Cosine + Topic/Outcome Scoring
  const mainTopicLower = interpreted.mainTopic.toLowerCase();
  const searchKeywords = Array.from(
    new Set([
      ...interpreted.conceptsAndKeywords.map((k) => k.toLowerCase()),
      ...tokenizeTechnicalText(interpreted.originalQuery),
    ])
  );

  const queryVec = computeSignedFeatureVector(`${interpreted.mainTopic} ${interpreted.originalQuery}`);
  const bm25Scores = scoreBM25Corpus(
    `${interpreted.mainTopic} ${interpreted.originalQuery}`,
    candidateSubmissions.map((sub) => ({
      id: sub.id,
      title: sub.problem?.title || '',
      topics: sub.problem?.topics || [],
      body: `${sub.status} ${sub.failureExplanation?.rootCause || ''} ${sub.code.slice(0, 350)}`,
    }))
  );

  const isBroadHistoryQuery =
    (interpreted.route === 'personal_history' || interpreted.route === 'combined') &&
    (mainTopicLower === 'general' ||
      /\b(solved|attempted\s+problems?|history|progress|weakness|weaknesses|mistakes|practi[sc]e|recommend|what\s+should\s+i)\b/i.test(
        interpreted.originalQuery
      ));

  const scoredItems: Array<{ item: HistoricalEvidenceItem & { ownerUserId?: string }; score: number }> = [];

  for (const sub of candidateSubmissions) {
    const probTitle = sub.problem?.title || '';
    const probTopics = sub.problem?.topics || [];
    const rootHypothesis = sub.evidence?.[0]?.rootCauseHypotheses?.[0];
    const rootCauseName =
      sub.failureExplanation?.rootCause ||
      rootHypothesis?.name ||
      (sub.status !== 'Accepted' ? 'Unresolved Logic / Boundary Hypothesis' : 'Accepted Solution');

    // Topic & keyword overlap (0 - 40 pts)
    let topicScore = 0;
    if (mainTopicLower !== 'general') {
      if (probTopics.some((t) => t.toLowerCase() === mainTopicLower)) {
        topicScore += 40;
      } else if (
        probTopics.some(
          (t) => t.toLowerCase().includes(mainTopicLower) || mainTopicLower.includes(t.toLowerCase())
        )
      ) {
        topicScore += 30;
      } else if (
        searchKeywords.some(
          (kw) =>
            probTitle.toLowerCase().includes(kw) ||
            probTopics.some((t) => t.toLowerCase().includes(kw))
        )
      ) {
        topicScore += 22;
      }
    }

    // Outcome relevance (0 - 20 pts)
    let outcomeScore = 10;
    if (
      interpreted.requestedTasks.includes('historical_analysis') ||
      interpreted.requestedTasks.includes('debugging')
    ) {
      if (sub.status !== 'Accepted') outcomeScore = 22;
    }

    // Recency (0 - 15 pts)
    const daysOld = Math.max(0, (Date.now() - new Date(sub.timestamp).getTime()) / (1000 * 60 * 60 * 24));
    const recencyScore = Math.max(0, 15 - Math.min(daysOld, 15));

    // Real semantic + BM25 lexical similarity (0 - 25 pts)
    const subDocText = `${probTitle} ${probTopics.join(' ')} ${sub.status} ${rootCauseName} ${sub.code.slice(0, 350)}`;
    const semSim = Math.max(0, cosineSimilarity(queryVec, computeSignedFeatureVector(subDocText)));
    const bm25Norm = bm25Scores.get(sub.id)?.normalizedScore ?? 0;
    const semanticLexicalPts = Math.round((0.5 * semSim + 0.5 * bm25Norm) * 25);

    let finalScore = topicScore + outcomeScore + recencyScore + semanticLexicalPts;

    if (feedbackWeights) {
      if (feedbackWeights.usefulSubmissionIds.has(sub.id) || feedbackWeights.usefulSubmissionIds.has(sub.eventId)) {
        finalScore += 18;
      }
      if (feedbackWeights.incorrectSubmissionIds.has(sub.id) || feedbackWeights.incorrectSubmissionIds.has(sub.eventId)) {
        finalScore -= 35;
      }
    }

    const qualifies = isBroadHistoryQuery ? finalScore >= 20 : topicScore >= 20 || semanticLexicalPts >= 14;

    if (qualifies) {
      const normalizedScore = Math.min(99, Math.max(35, Math.round(finalScore)));
      const explanation = generateEvidenceExplanation(
        interpreted.mainTopic,
        probTitle,
        probTopics,
        sub.status,
        rootCauseName,
        sub.failureExplanation?.reason
      );
      const codeSan = detectAndSanitizePromptInjection(sub.code || '');

      scoredItems.push({
        score: normalizedScore,
        item: {
          id: sub.eventId || sub.id,
          ownerUserId: sub.userId,
          problemTitle: probTitle,
          problemSlug: sub.problem?.slug || 'problem',
          platform: sub.platform || 'leetcode',
          difficulty: sub.problem?.difficulty || 'Medium',
          status: sub.status,
          timestamp: new Date(sub.timestamp).toISOString(),
          topic: probTopics[0] || interpreted.mainTopic,
          rootCauseOrPattern: rootCauseName,
          relevanceScore: normalizedScore,
          selectionReason: explanation,
          codeSnippet: codeSan.clean ? codeSan.clean.slice(0, 250) : undefined,
          provenance: {
            sourceId: sub.id,
            retrievalTimestamp: new Date().toISOString(),
            queryUsed: interpreted.originalQuery,
          },
        },
      });
    }
  }

  scoredItems.sort((a, b) => b.score - a.score);

  const selectedItems: Array<HistoricalEvidenceItem & { ownerUserId?: string }> = [];
  if (options?.includeMultipleAttemptsPerProblem) {
    for (const entry of scoredItems) {
      selectedItems.push(entry.item);
      if (selectedItems.length >= limit) break;
    }
  } else {
    const seenProblems = new Set<string>();
    for (const entry of scoredItems) {
      if (!seenProblems.has(entry.item.problemTitle)) {
        seenProblems.add(entry.item.problemTitle);
        selectedItems.push(entry.item);
      }
      if (selectedItems.length >= limit) break;
    }
  }

  if (selectedItems.length === 0) {
    return {
      state: 'no_relevant_evidence',
      items: [],
      totalUserHistoryCount: totalCount,
      matchedCount: 0,
    };
  }

  return {
    state: 'matches_found',
    items: selectedItems,
    totalUserHistoryCount: totalCount,
    matchedCount: selectedItems.length,
  };
}
