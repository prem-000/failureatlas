import { prisma } from '@/lib/db/prisma';
import { generateEmbedding, buildFailureEmbeddingContent } from '@/lib/embeddings/pipeline';
import {
  computeSignedFeatureVector,
  isLegacyPositiveOrthantVector,
  reciprocalRankFusion,
  scoreBM25Corpus,
} from './retrieval-algorithms';
import { recordDbQuery } from '@/lib/diagnosis/telemetry';
import type { DiagnosisStage } from '@/types';

export interface RetrievedFailure {
  submissionId: string;
  problemSlug: string;
  problemTitle: string;
  submissionStatus: string;
  code: string;
  similarityScore: number;
}

function dotProduct(a: number[], b: number[]): number {
  return a.reduce((sum, val, i) => sum + val * (b[i] ?? 0), 0);
}

function magnitude(a: number[]): number {
  return Math.sqrt(a.reduce((sum, val) => sum + val * val, 0));
}

function cosineSimilarity(a: number[], b: number[]): number {
  const magA = magnitude(a);
  const magB = magnitude(b);
  if (magA === 0 || magB === 0) return 0;
  return dotProduct(a, b) / (magA * magB);
}

function normalizeScores(scores: { id: string; score: number }[]): { id: string; score: number }[] {
  if (scores.length === 0) return [];
  const rawValues = scores.map(s => s.score);
  const minVal = Math.min(...rawValues);
  const maxVal = Math.max(...rawValues);

  if (maxVal === minVal) {
    return scores.map(s => ({ id: s.id, score: maxVal > 0 ? 0.5 : 0.0 }));
  }

  return scores.map(s => ({
    id: s.id,
    score: (s.score - minVal) / (maxVal - minVal)
  }));
}

export const DEFAULT_RAG_ALPHA = Number(process.env.RAG_RETRIEVAL_ALPHA ?? 0.45);
export const MIN_INTERNAL_SIMILARITY_THRESHOLD = 0.22;

export function clampScore(score: number): number {
  return Math.min(Math.max(score, 0.0), 1.0);
}

/**
 * Performs hybrid semantic + lexical + structural retrieval for similar historical failures.
 * Enforces strict userId isolation and calibrated minimum relevance threshold.
 * Falls back to graph-only retrieval if embedding generation fails.
 */
export async function retrieveSimilarFailures(
  userId: string,
  eventId: string,
  problemTitle: string,
  difficulty: string,
  topics: string[],
  status: string,
  code: string,
  error?: string,
  limit: number = 3,
  alpha: number = DEFAULT_RAG_ALPHA,
  onStage?: (stage: DiagnosisStage) => void
): Promise<RetrievedFailure[]> {
  try {
    return await hybridRetrieval(userId, eventId, problemTitle, difficulty, topics, status, code, error, limit, alpha, onStage);
  } catch (err) {
    console.warn('⚠️ Hybrid retrieval failed, falling back to graph-only:', err);
    return await graphOnlyRetrieval(userId, eventId, limit, topics);
  }
}

export async function hybridRetrieval(
  userId: string,
  eventId: string,
  problemTitle: string,
  difficulty: string,
  topics: string[],
  status: string,
  code: string,
  error?: string,
  limit: number = 3,
  alpha: number = DEFAULT_RAG_ALPHA,
  onStage?: (stage: DiagnosisStage) => void
): Promise<RetrievedFailure[]> {
  // -------------------------------------------------------------
  // Branch A: Semantic + BM25 Similarity (Strictly scoped to userId)
  // -------------------------------------------------------------
  onStage?.('retrieving_embeddings');
  const queryText = buildFailureEmbeddingContent(problemTitle, difficulty, topics, status, code, error);
  const queryEmbedding = await generateEmbedding(queryText);

  if (!queryEmbedding) {
    console.warn('⚠️ Embedding generation failed, using graph-only retrieval');
    return await graphOnlyRetrieval(userId, eventId, limit, topics);
  }

  const hasTopics = Array.isArray(topics) && topics.length > 0;
  recordDbQuery(1);
  let userSubmissions = await prisma.submissionEvent.findMany({
    where: {
      userId,
      NOT: { eventId },
      ...(hasTopics ? {
        problem: {
          topics: { hasSome: topics }
        }
      } : {})
    },
    select: {
      id: true,
      eventId: true,
      userId: true,
      status: true,
      code: true,
      problem: {
        select: {
          title: true,
          slug: true,
          topics: true,
          difficulty: true,
        }
      }
    }
  });

  if (userSubmissions.length === 0 && hasTopics) {
    recordDbQuery(1);
    userSubmissions = await prisma.submissionEvent.findMany({
      where: {
        userId,
        NOT: { eventId }
      },
      select: {
        id: true,
        eventId: true,
        userId: true,
        status: true,
        code: true,
        problem: {
          select: {
            title: true,
            slug: true,
            topics: true,
            difficulty: true,
          }
        }
      }
    });
  }

  // Ownership guard
  userSubmissions = userSubmissions.filter((s) => s.userId === userId);
  if (userSubmissions.length === 0) return [];

  const subIds = userSubmissions.map(s => s.id);
  recordDbQuery(1);
  const embeddings = subIds.length > 0
    ? await prisma.textEmbedding.findMany({
        where: {
          sourceType: 'SubmissionEvent',
          sourceId: { in: subIds }
        }
      })
    : [];

  const embeddingMap = new Map(embeddings.map((e) => [e.sourceId, e]));
  const semanticScores: { id: string; score: number }[] = [];

  for (const sub of userSubmissions) {
    const emb = embeddingMap.get(sub.id);
    let sim = 0;
    if (emb?.embedding && Array.isArray(emb.embedding)) {
      const candidateVec = emb.embedding as unknown as number[];
      if (!isLegacyPositiveOrthantVector(candidateVec)) {
        sim = Math.max(0, cosineSimilarity(queryEmbedding, candidateVec));
      } else {
        const subText = buildFailureEmbeddingContent(
          sub.problem.title,
          sub.problem.difficulty,
          sub.problem.topics,
          sub.status,
          sub.code
        );
        sim = Math.max(0, cosineSimilarity(queryEmbedding, computeSignedFeatureVector(subText)));
      }
    } else {
      const subText = buildFailureEmbeddingContent(
        sub.problem.title,
        sub.problem.difficulty,
        sub.problem.topics,
        sub.status,
        sub.code
      );
      sim = Math.max(0, cosineSimilarity(queryEmbedding, computeSignedFeatureVector(subText)));
    }
    semanticScores.push({ id: sub.eventId, score: sim });
  }

  const bm25Scores = scoreBM25Corpus(
    `${problemTitle} ${topics.join(' ')} ${status} ${error || ''}`,
    userSubmissions.map((sub) => ({
      id: sub.eventId,
      title: sub.problem.title,
      topics: sub.problem.topics,
      body: `${sub.status} ${sub.code.slice(0, 400)}`,
    }))
  );

  const combinedLexSem = semanticScores.map((s) => ({
    id: s.id,
    score: clampScore(0.6 * s.score + 0.4 * (bm25Scores.get(s.id)?.normalizedScore ?? 0)),
  }));
  const normSemantic = normalizeScores(combinedLexSem);

  // -------------------------------------------------------------
  // Branch B: Structural Graph Similarity (PostgreSQL)
  // -------------------------------------------------------------
  onStage?.('traversing_graph');
  recordDbQuery(3);
  const currentSub = await prisma.submissionEvent.findUnique({
    where: { eventId },
    select: { problemId: true }
  });
  const currentProblemId = currentSub?.problemId;

  const currentHypotheses = await prisma.rootCauseHypothesis.findMany({
    where: {
      evidence: {
        submission: { eventId }
      }
    },
    select: { rootCauseType: true }
  });
  const currentRcTypes = currentHypotheses.map(h => h.rootCauseType);

  const otherSubmissions = await prisma.submissionEvent.findMany({
    where: {
      userId,
      NOT: { eventId }
    },
    include: {
      problem: true,
      evidence: {
        include: {
          rootCauseHypotheses: true
        }
      }
    }
  });

  const graphScores = otherSubmissions
    .filter((sub) => sub.userId === userId)
    .map(sub => {
      const sameProblem = sub.problemId === currentProblemId;
      const otherRcTypes = sub.evidence.flatMap(e => e.rootCauseHypotheses.map(h => h.rootCauseType));
      const sharedCount = otherRcTypes.filter(rc => currentRcTypes.includes(rc)).length;
      const sharedTopics = (sub.problem?.topics || []).filter((t) => topics.includes(t)).length;
      const score = (sameProblem ? 2.5 : 0.0) + sharedCount * 3.5 + sharedTopics * 1.2;
      return {
        id: sub.eventId,
        score
      };
    });

  const normGraph = normalizeScores(graphScores);

  // -------------------------------------------------------------
  // Hybrid Fusion + RRF
  // -------------------------------------------------------------
  onStage?.('fusing_evidence');
  const allIds = new Set([
    ...normSemantic.map(s => s.id),
    ...normGraph.map(s => s.id)
  ]);

  const semanticMap = new Map(normSemantic.map(s => [s.id, s.score]));
  const rawLexSemMap = new Map(combinedLexSem.map(s => [s.id, s.score]));
  const graphMap = new Map(normGraph.map(s => [s.id, s.score]));
  const rawGraphMap = new Map(graphScores.map(s => [s.id, s.score]));

  const rrfScores = reciprocalRankFusion([
    {
      name: 'semantic',
      orderedIds: [...combinedLexSem].sort((a, b) => b.score - a.score).map((x) => x.id),
    },
    {
      name: 'graph',
      orderedIds: [...graphScores].filter((g) => g.score > 0).sort((a, b) => b.score - a.score).map((x) => x.id),
    },
  ]);

  const hybridScores: { id: string; score: number }[] = [];
  for (const id of allIds) {
    const sScore = semanticMap.get(id) ?? 0.0;
    const gScore = graphMap.get(id) ?? 0.0;
    const rrfScore = rrfScores.get(id) ?? 0.0;

    // Require minimum raw lexical/semantic OR structural graph signal
    const rawLex = rawLexSemMap.get(id) ?? 0;
    const rawGraph = rawGraphMap.get(id) ?? 0;
    if (rawLex < 0.12 && rawGraph <= 0) continue;

    let hybridScore = alpha * sScore + (1 - alpha) * gScore;
    if (semanticMap.has(id) && rawGraph > 0) {
      hybridScore = hybridScore * 1.15 + 0.05 * rrfScore;
    }

    hybridScore = clampScore(hybridScore);
    if (hybridScore >= MIN_INTERNAL_SIMILARITY_THRESHOLD) {
      hybridScores.push({ id, score: hybridScore });
    }
  }

  const topResults = hybridScores
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  const subByEventId = new Map(otherSubmissions.map((s) => [s.eventId, s]));
  const retrievedFailures: RetrievedFailure[] = [];
  for (const result of topResults) {
    const sub = subByEventId.get(result.id);
    if (sub && sub.userId === userId) {
      retrievedFailures.push({
        submissionId: sub.eventId,
        problemSlug: sub.problem.slug,
        problemTitle: sub.problem.title,
        submissionStatus: sub.status,
        code: sub.code,
        similarityScore: clampScore(result.score)
      });
    }
  }

  return retrievedFailures;
}

export const hybrid_failure_retrieval = hybridRetrieval;

/**
 * Fallback: graph-only retrieval when embedding generation is unavailable.
 */
export async function graphOnlyRetrieval(
  userId: string,
  eventId: string,
  limit: number,
  topics?: string[]
): Promise<RetrievedFailure[]> {
  try {
    recordDbQuery(3);
    const currentSub = await prisma.submissionEvent.findUnique({
      where: { eventId },
      select: { problemId: true }
    });
    const currentProblemId = currentSub?.problemId;

    const currentHypotheses = await prisma.rootCauseHypothesis.findMany({
      where: {
        evidence: {
          submission: { eventId }
        }
      },
      select: { rootCauseType: true }
    });
    const currentRcTypes = currentHypotheses.map(h => h.rootCauseType);

    const hasTopics = Array.isArray(topics) && topics.length > 0;
    let otherSubmissions = await prisma.submissionEvent.findMany({
      where: {
        userId,
        NOT: { eventId },
        ...(hasTopics ? {
          problem: {
            topics: { hasSome: topics }
          }
        } : {})
      },
      include: {
        problem: true,
        evidence: {
          include: {
            rootCauseHypotheses: true
          }
        }
      }
    });

    if (otherSubmissions.length === 0 && hasTopics) {
      otherSubmissions = await prisma.submissionEvent.findMany({
        where: {
          userId,
          NOT: { eventId }
        },
        include: {
          problem: true,
          evidence: {
            include: {
              rootCauseHypotheses: true
            }
          }
        }
      });
    }

    const graphScores = otherSubmissions
      .filter((s) => s.userId === userId)
      .map(sub => {
        const sameProblem = sub.problemId === currentProblemId;
        const otherRcTypes = sub.evidence.flatMap(e => e.rootCauseHypotheses.map(h => h.rootCauseType));
        const sharedCount = otherRcTypes.filter(rc => currentRcTypes.includes(rc)).length;
        const score = (sameProblem ? 2.5 : 0.0) + sharedCount * 3.5;
        return {
          id: sub.eventId,
          score
        };
      })
      .filter((g) => g.score > 0);

    const normGraph = normalizeScores(graphScores);

    const topResults = normGraph
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    const subMap = new Map(otherSubmissions.map((s) => [s.eventId, s]));
    const retrievedFailures: RetrievedFailure[] = [];
    for (const result of topResults) {
      const sub = subMap.get(result.id);
      if (sub && sub.userId === userId) {
        retrievedFailures.push({
          submissionId: sub.eventId,
          problemSlug: sub.problem.slug,
          problemTitle: sub.problem.title,
          submissionStatus: sub.status,
          code: sub.code,
          similarityScore: clampScore(result.score)
        });
      }
    }

    return retrievedFailures;
  } catch (error) {
    console.error('Error in graphOnlyRetrieval:', error);
    return [];
  }
}
