/**
 * src/lib/rag/external-retrieval.ts
 *
 * Hybrid External Knowledge Retrieval combining:
 * - Native PostgreSQL pgvector cosine similarity (<=>)
 * - Okapi BM25 lexical scoring
 * - Metadata filtering (company, topics, difficulty, excludeSlugs)
 * - Reciprocal Rank Fusion (RRF)
 * - Adaptive relevance thresholding & Maximal Marginal Relevance (MMR)
 * - Legacy positive-orthant DB vector detection (safe zero-migration fallback)
 */

import { prisma } from '@/lib/db/prisma';
import { generateEmbedding } from '@/lib/embeddings/pipeline';
import {
  applyMMR,
  computeSignedFeatureVector,
  cosineSimilarity,
  deduplicateItems,
  detectAndSanitizePromptInjection,
  filterByAdaptiveThreshold,
  isLegacyPositiveOrthantVector,
  reciprocalRankFusion,
  scoreBM25Corpus,
  tokenizeTechnicalText,
} from './retrieval-algorithms';
import { recordDbQuery, recordExternalDatasetCall } from '@/lib/diagnosis/telemetry';

export interface ExternalEvidenceItem {
  id: string;
  documentId: string;
  problemTitle: string;
  slug: string;
  difficulty: 'Easy' | 'Medium' | 'Hard' | 'Unknown';
  topics: string[];
  companies: string[];
  isCompanyVerified: boolean;
  contentSnippet: string;
  fullContent: string;
  sourceUrl: string;
  repository: string;
  filePath: string;
  similarityScore: number; // 0.0 - 1.0
  relevanceScore: number;  // 0 - 100
  retrievalPath: 'pgvector_semantic' | 'exact_metadata' | 'hybrid';
  provenance: {
    sourceType: 'github' | 'csv';
    repository: string;
    filePath: string;
    sourceUrl: string;
    isCommunityReported: boolean;
  };
}

export interface ExternalRetrievalFilters {
  topics?: string[];
  difficulty?: string;
  company?: string;
  excludeSlugs?: string[];
  limit?: number;
  minSimilarity?: number;
}

export class ExternalKnowledgeRetriever {
  /**
   * Hybrid retrieval combining pgvector/signed cosine, BM25 lexical retrieval,
   * metadata filtering, Reciprocal Rank Fusion (RRF), adaptive thresholds, and MMR.
   */
  async retrieve(
    query: string,
    filters: ExternalRetrievalFilters = {}
  ): Promise<ExternalEvidenceItem[]> {
    const limit = filters.limit ?? 5;
    const minSim = filters.minSimilarity ?? 0.25;
    const cleanQuery = (query || '').trim();
    const queryTokens = tokenizeTechnicalText(cleanQuery);

    if (!cleanQuery && (!filters.topics || filters.topics.length === 0) && !filters.company) {
      return [];
    }

    recordExternalDatasetCall(1);

    // 1. Generate zero-mean query embedding vector (when meaningful query tokens exist)
    const embeddingInput = [cleanQuery, ...(filters.topics || []), filters.company || ''].filter(Boolean).join(' ');
    const queryVector = await generateEmbedding(embeddingInput);
    const vectorStr = queryVector ? `[${queryVector.join(',')}]` : null;

    let vectorCandidates: any[] = [];

    // 2. Native pgvector query (pre-fetches candidates for RRF + legacy-vector re-scoring)
    if (vectorStr) {
      try {
        recordDbQuery(1);
        vectorCandidates = await prisma.$queryRawUnsafe(
          `
          SELECT 
            c.id as chunk_id,
            c."chunkText",
            c."chunkIndex",
            c.embedding,
            c.metadata,
            d.id as doc_id,
            d."problemTitle",
            d.slug,
            d.difficulty,
            d.topics,
            d."companyTags",
            d."isCompanyVerified",
            d."sourceUrl",
            d.repository,
            d."filePath",
            d."normalizedContent",
            d."sourceType",
            1 - (c.vector_embedding <=> $1::vector) as similarity
          FROM external_chunks c
          JOIN external_documents d ON c."documentId" = d.id
          WHERE c.vector_embedding IS NOT NULL
          ORDER BY c.vector_embedding <=> $1::vector ASC
          LIMIT 25;
          `,
          vectorStr
        );
      } catch (sqlErr) {
        console.warn('[ExternalRetrieval] pgvector query fallback to relational search:', (sqlErr as any).message);
      }
    }

    // 3. Relational & Metadata Search using informative technical tokens only (stopwords stripped)
    const orConditions: any[] = [];
    if (filters.company) {
      orConditions.push({ companyTags: { has: filters.company } });
    }
    if (filters.topics && filters.topics.length > 0) {
      orConditions.push({ topics: { hasSome: filters.topics } });
    }
    for (const token of queryTokens.slice(0, 6)) {
      orConditions.push({ problemTitle: { contains: token, mode: 'insensitive' as const } });
      orConditions.push({ normalizedContent: { contains: token, mode: 'insensitive' as const } });
    }

    recordDbQuery(1);
    const relationalDocs =
      orConditions.length > 0
        ? await prisma.externalDocument.findMany({
            where: {
              ...(filters.company ? { companyTags: { has: filters.company } } : {}),
              ...(filters.difficulty ? { difficulty: filters.difficulty } : {}),
              OR: orConditions,
            },
            include: {
              chunks: { take: 1 },
            },
            take: 25,
          })
        : [];

    // 4. Unify candidate pool by documentId
    const excludeSet = new Set((filters.excludeSlugs || []).map((s) => s.toLowerCase()));
    interface CandidateRecord {
      item: ExternalEvidenceItem;
      semanticScore: number;
      metadataScore: number;
      hasMetadataMatch: boolean;
    }
    const candidateMap = new Map<string, CandidateRecord>();

    const buildSemanticScore = (storedEmbedding: unknown, docText: string): number => {
      if (queryVector && Array.isArray(storedEmbedding) && storedEmbedding.length > 0) {
        const vec = storedEmbedding as number[];
        if (!isLegacyPositiveOrthantVector(vec)) {
          return Math.max(0, cosineSimilarity(queryVector, vec));
        }
      }
      // Legacy positive-orthant DB vector or missing embedding: compute zero-mean signed vector similarity on text
      if (!queryVector) return 0;
      const docVec = computeSignedFeatureVector(docText);
      return Math.max(0, cosineSimilarity(queryVector, docVec));
    };

    const evaluateMetadata = (doc: {
      problemTitle: string;
      topics: string[];
      companyTags: string[];
      difficulty: string;
    }): { score: number; matched: boolean } => {
      let score = 0;
      let matched = false;

      if (filters.company) {
        const hasCompany = doc.companyTags.some(
          (c) => c.toLowerCase() === filters.company!.toLowerCase()
        );
        if (!hasCompany) {
          return { score: 0, matched: false };
        }
        score += 0.4;
        matched = true;
      }

      if (filters.topics && filters.topics.length > 0) {
        const topicOverlap = filters.topics.filter((t) =>
          doc.topics.some(
            (dt) => dt.toLowerCase().includes(t.toLowerCase()) || t.toLowerCase().includes(dt.toLowerCase())
          )
        );
        if (topicOverlap.length > 0) {
          score += Math.min(0.5, topicOverlap.length * 0.25);
          matched = true;
        }
      }

      const titleLower = doc.problemTitle.toLowerCase();
      for (const tok of queryTokens) {
        if (titleLower.includes(tok)) {
          score += 0.25;
          matched = true;
        }
      }

      return { score: Math.min(1.0, score), matched };
    };

    for (const row of vectorCandidates) {
      const slug = (row.slug || '').toLowerCase();
      if (slug && excludeSet.has(slug)) continue;

      const companies: string[] = Array.isArray(row.companyTags) ? row.companyTags : [];
      const topics: string[] = Array.isArray(row.topics) ? row.topics : [];
      const docText = `${row.problemTitle} ${topics.join(' ')} ${row.chunkText || row.normalizedContent || ''}`;

      const meta = evaluateMetadata({
        problemTitle: row.problemTitle,
        topics,
        companyTags: companies,
        difficulty: row.difficulty || 'Medium',
      });
      if (filters.company && !meta.matched) continue;

      const semanticScore = buildSemanticScore(row.embedding, docText);
      const snippetRaw = row.chunkText ? row.chunkText.slice(0, 300) : (row.normalizedContent || '').slice(0, 300);
      const snippetSan = detectAndSanitizePromptInjection(snippetRaw);
      if (snippetSan.injectionDetected) continue;

      candidateMap.set(row.doc_id, {
        item: {
          id: `ext_${row.doc_id}`,
          documentId: row.doc_id,
          problemTitle: row.problemTitle,
          slug: row.slug || '',
          difficulty: row.difficulty || 'Medium',
          topics,
          companies,
          isCompanyVerified: Boolean(row.isCompanyVerified),
          contentSnippet: snippetSan.clean,
          fullContent: row.normalizedContent,
          sourceUrl: row.sourceUrl,
          repository: row.repository,
          filePath: row.filePath,
          similarityScore: semanticScore,
          relevanceScore: Math.round(semanticScore * 100),
          retrievalPath: 'pgvector_semantic',
          provenance: {
            sourceType: row.sourceType === 'csv' ? 'csv' : 'github',
            repository: row.repository,
            filePath: row.filePath,
            sourceUrl: row.sourceUrl,
            isCommunityReported: !row.isCompanyVerified,
          },
        },
        semanticScore,
        metadataScore: meta.score,
        hasMetadataMatch: meta.matched,
      });
    }

    for (const doc of relationalDocs) {
      const slug = (doc.slug || '').toLowerCase();
      if (slug && excludeSet.has(slug)) continue;

      const meta = evaluateMetadata({
        problemTitle: doc.problemTitle,
        topics: doc.topics,
        companyTags: doc.companyTags,
        difficulty: doc.difficulty,
      });
      if (filters.company && !meta.matched) continue;

      const chunk = doc.chunks[0];
      const docText = `${doc.problemTitle} ${doc.topics.join(' ')} ${chunk?.chunkText || doc.normalizedContent}`;
      const semanticScore = buildSemanticScore(chunk?.embedding, docText);
      const snippetRaw = chunk ? chunk.chunkText.slice(0, 300) : doc.normalizedContent.slice(0, 300);
      const snippetSan = detectAndSanitizePromptInjection(snippetRaw);
      if (snippetSan.injectionDetected) continue;

      const existing = candidateMap.get(doc.id);
      if (existing) {
        existing.metadataScore = Math.max(existing.metadataScore, meta.score);
        existing.hasMetadataMatch = existing.hasMetadataMatch || meta.matched;
        existing.item.retrievalPath = 'hybrid';
      } else {
        candidateMap.set(doc.id, {
          item: {
            id: `ext_${doc.id}`,
            documentId: doc.id,
            problemTitle: doc.problemTitle,
            slug: doc.slug || '',
            difficulty: doc.difficulty as any,
            topics: doc.topics,
            companies: doc.companyTags,
            isCompanyVerified: doc.isCompanyVerified,
            contentSnippet: snippetSan.clean,
            fullContent: doc.normalizedContent,
            sourceUrl: doc.sourceUrl,
            repository: doc.repository,
            filePath: doc.filePath,
            similarityScore: semanticScore,
            relevanceScore: Math.round(semanticScore * 100),
            retrievalPath: 'exact_metadata',
            provenance: {
              sourceType: doc.sourceType === 'csv' ? 'csv' : 'github',
              repository: doc.repository,
              filePath: doc.filePath,
              sourceUrl: doc.sourceUrl,
              isCommunityReported: !doc.isCompanyVerified,
            },
          },
          semanticScore,
          metadataScore: meta.score,
          hasMetadataMatch: meta.matched,
        });
      }
    }

    const candidates = Array.from(candidateMap.values());
    if (candidates.length === 0) return [];

    // 5. Okapi BM25 Lexical Scoring across candidates
    const bm25Scores = scoreBM25Corpus(
      embeddingInput,
      candidates.map((c) => ({
        id: c.item.documentId,
        title: c.item.problemTitle,
        topics: c.item.topics,
        body: `${c.item.companies.join(' ')} ${c.item.contentSnippet}`,
      }))
    );

    // 6. Reciprocal Rank Fusion (RRF) across Semantic, BM25, and Metadata ranks
    const semanticOrder = [...candidates]
      .filter((c) => c.semanticScore > 0.05)
      .sort((a, b) => b.semanticScore - a.semanticScore)
      .map((c) => c.item.documentId);

    const bm25Order = [...candidates]
      .filter((c) => (bm25Scores.get(c.item.documentId)?.rawScore ?? 0) > 0)
      .sort(
        (a, b) =>
          (bm25Scores.get(b.item.documentId)?.rawScore ?? 0) -
          (bm25Scores.get(a.item.documentId)?.rawScore ?? 0)
      )
      .map((c) => c.item.documentId);

    const metadataOrder = [...candidates]
      .filter((c) => c.metadataScore > 0)
      .sort((a, b) => b.metadataScore - a.metadataScore)
      .map((c) => c.item.documentId);

    const rrfScores = reciprocalRankFusion([
      { name: 'bm25', weight: 1.2, orderedIds: bm25Order },
      { name: 'semantic', weight: 1.0, orderedIds: semanticOrder },
      { name: 'metadata', weight: 1.1, orderedIds: metadataOrder },
    ]);

    // 7. Combine RRF with absolute lexical/semantic/metadata magnitude + Adaptive Threshold
    const scoredCandidates = candidates.map((c) => {
      const bm25 = bm25Scores.get(c.item.documentId);
      const bm25Norm = bm25?.normalizedScore ?? 0;
      const rrfNorm = rrfScores.get(c.item.documentId) ?? 0;
      const combinedScore = Number(
        Math.min(
          1.0,
          0.35 * bm25Norm + 0.30 * c.semanticScore + 0.20 * c.metadataScore + 0.15 * rrfNorm
        ).toFixed(4)
      );
      const hasLexicalOrMetadataMatch =
        (bm25?.matchedTerms.length ?? 0) > 0 || c.hasMetadataMatch || c.semanticScore >= 0.35;

      return {
        ...c,
        score: combinedScore,
        hasLexicalOrMetadataMatch,
      };
    });

    const thresholded = filterByAdaptiveThreshold(scoredCandidates, {
      baseMinScore: minSim,
      dropOffRatio: 0.42,
      requireLexicalOrMetadataMatch: true,
    });

    // 8. Deduplicate & apply Maximal Marginal Relevance (MMR) for diverse non-redundant results
    const deduped = deduplicateItems(
      thresholded.map((t) => ({
        ...t,
        title: t.item.problemTitle,
        text: `${t.item.problemTitle} ${t.item.topics.join(' ')} ${t.item.contentSnippet}`,
      })),
      0.75
    );

    const mmrSelected = applyMMR(
      deduped.map((d) => ({
        ...d,
        id: d.item.documentId,
        relevance: d.score,
        text: `${d.item.problemTitle} ${d.item.topics.join(' ')} ${d.item.contentSnippet}`,
      })),
      limit,
      0.72
    );

    return mmrSelected.map((sel) => ({
      ...sel.item,
      similarityScore: sel.score,
      relevanceScore: Math.round(sel.score * 100),
      retrievalPath:
        sel.hasMetadataMatch && sel.semanticScore > 0.15
          ? 'hybrid'
          : sel.hasMetadataMatch
            ? 'exact_metadata'
            : 'pgvector_semantic',
    }));
  }
}

export const defaultExternalRetriever = new ExternalKnowledgeRetriever();
