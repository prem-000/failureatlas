/**
 * src/lib/rag/retrieval-algorithms.ts
 *
 * Core RAG retrieval algorithms shared across internal historical retrieval,
 * external dataset retrieval, and external research validation:
 * - Technical tokenization & stopword filtering
 * - Zero-mean signed feature hashing & cosine similarity
 * - Legacy positive-orthant vector detection (for backward DB compatibility)
 * - Okapi BM25 lexical scoring
 * - Reciprocal Rank Fusion (RRF)
 * - Maximal Marginal Relevance (MMR)
 * - Adaptive relevance thresholds
 * - Context deduplication & prompt injection sanitization
 * - Evidence entailment / query-support scoring
 */

const ENGLISH_STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'but', 'by',
  'can', 'could', 'did', 'do', 'does', 'doing', 'done', 'for', 'from', 'get',
  'got', 'had', 'has', 'have', 'having', 'he', 'her', 'here', 'hers', 'him',
  'his', 'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its', 'just', 'know',
  'like', 'me', 'more', 'most', 'my', 'myself', 'no', 'nor', 'not', 'now',
  'of', 'on', 'or', 'other', 'our', 'ours', 'out', 'over', 'own', 'same',
  'she', 'should', 'so', 'some', 'such', 'than', 'that', 'the', 'their',
  'theirs', 'them', 'then', 'there', 'these', 'they', 'this', 'those',
  'through', 'to', 'too', 'under', 'until', 'up', 'very', 'was', 'we',
  'were', 'what', 'when', 'where', 'which', 'while', 'who', 'whom', 'why',
  'will', 'with', 'would', 'you', 'your', 'yours',
  // Diagnosis chat meta words that do not identify an algorithm or problem
  'problem', 'problems', 'question', 'questions', 'solve', 'solved', 'attempt',
  'attempted', 'attempts', 'fail', 'failed', 'failing', 'failure', 'failures',
  'mistake', 'mistakes', 'error', 'errors', 'code', 'solution', 'submission',
  'submissions', 'explain', 'teach', 'tell', 'show', 'help', 'please', 'next',
  'practice', 'practise', 'study', 'recommend', 'recommendations', 'give',
]);

/**
 * Tokenizes text into normalized technical tokens while filtering non-informative stopwords.
 */
export function tokenizeTechnicalText(
  text: string,
  options: { removeStopwords?: boolean; minLength?: number } = {}
): string[] {
  const removeStopwords = options.removeStopwords ?? true;
  const minLength = options.minLength ?? 2;
  if (!text) return [];

  const rawTokens = text
    .toLowerCase()
    .replace(/[^a-z0-9_+#.-]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[.-]+|[.-]+$/g, ''))
    .filter((t) => t.length >= minLength);

  if (!removeStopwords) return rawTokens;
  return rawTokens.filter((t) => !ENGLISH_STOPWORDS.has(t));
}

function fnv1a32(str: string, seed: number = 2166136261): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Computes a zero-mean L2-normalized vector via signed feature hashing
 * over unigrams, bigrams, and character 3-grams.
 * Unrelated texts have expected cosine similarity ~0.0 (never ~0.75).
 */
export function computeSignedFeatureVector(text: string, dimensions: number = 1536): number[] {
  const vec = new Array<number>(dimensions).fill(0);
  const tokens = tokenizeTechnicalText(text, { removeStopwords: true, minLength: 2 });
  const fallbackTokens =
    tokens.length > 0 ? tokens : tokenizeTechnicalText(text, { removeStopwords: false, minLength: 1 });

  if (fallbackTokens.length === 0) {
    return vec;
  }

  const addFeature = (feature: string, weight: number) => {
    const idx = fnv1a32(feature, 2166136261) % dimensions;
    const signBit = fnv1a32(feature, 374761393) & 1;
    vec[idx] += signBit === 0 ? weight : -weight;
  };

  for (let i = 0; i < fallbackTokens.length; i++) {
    const tok = fallbackTokens[i]!;
    addFeature(`u:${tok}`, 1.0);

    if (i + 1 < fallbackTokens.length) {
      addFeature(`b:${tok}_${fallbackTokens[i + 1]}`, 1.4);
    }

    if (tok.length >= 4) {
      for (let j = 0; j <= tok.length - 3; j++) {
        addFeature(`c:${tok.slice(j, j + 3)}`, 0.35);
      }
    }
  }

  let normSq = 0;
  for (let i = 0; i < dimensions; i++) {
    normSq += vec[i]! * vec[i]!;
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) return vec;
  for (let i = 0; i < dimensions; i++) {
    vec[i] = vec[i]! / norm;
  }
  return vec;
}

/**
 * Cosine similarity between two numeric vectors.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a || !b || a.length === 0 || b.length === 0) return 0;
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < len; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    magA += va * va;
    magB += vb * vb;
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Detects legacy positive-orthant mock embeddings (all coordinates >= 0),
 * which produced artificial ~0.75 cosine similarity across unrelated texts.
 */
export function isLegacyPositiveOrthantVector(vec: number[]): boolean {
  if (!Array.isArray(vec) || vec.length < 64) return false;
  let hasNegative = false;
  let positiveCount = 0;
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i] ?? 0;
    if (v < -1e-6) {
      hasNegative = true;
      break;
    }
    if (v > 1e-6) positiveCount++;
  }
  return !hasNegative && positiveCount > vec.length * 0.5;
}

// ─── Okapi BM25 Lexical Retrieval ─────────────────────────────────────────────

export interface BM25Document {
  id: string;
  title?: string;
  topics?: string[];
  body: string;
}

export interface BM25ScoredDoc {
  id: string;
  rawScore: number;
  normalizedScore: number;
  matchedTerms: string[];
}

export function scoreBM25Corpus(
  query: string,
  documents: BM25Document[],
  options: { k1?: number; b?: number } = {}
): Map<string, BM25ScoredDoc> {
  const k1 = options.k1 ?? 1.5;
  const b = options.b ?? 0.75;
  const queryTerms = Array.from(new Set(tokenizeTechnicalText(query)));
  const results = new Map<string, BM25ScoredDoc>();

  if (documents.length === 0 || queryTerms.length === 0) {
    for (const doc of documents) {
      results.set(doc.id, { id: doc.id, rawScore: 0, normalizedScore: 0, matchedTerms: [] });
    }
    return results;
  }

  // Build weighted term frequencies per doc (title & topics boosted)
  const docTokensList = documents.map((doc) => {
    const titleTokens = tokenizeTechnicalText(doc.title || '');
    const topicTokens = tokenizeTechnicalText((doc.topics || []).join(' '));
    const bodyTokens = tokenizeTechnicalText(doc.body || '');

    const tf = new Map<string, number>();
    const addTokens = (arr: string[], weight: number) => {
      for (const tok of arr) {
        tf.set(tok, (tf.get(tok) ?? 0) + weight);
      }
    };
    addTokens(bodyTokens, 1.0);
    addTokens(topicTokens, 2.0);
    addTokens(titleTokens, 2.5);

    const docLen = bodyTokens.length + topicTokens.length * 2 + titleTokens.length * 2.5;
    return { id: doc.id, tf, docLen };
  });

  const avgDocLen =
    docTokensList.reduce((sum, d) => sum + d.docLen, 0) / Math.max(docTokensList.length, 1);
  const N = documents.length;

  // Document frequency per query term
  const df = new Map<string, number>();
  for (const term of queryTerms) {
    let count = 0;
    for (const d of docTokensList) {
      if ((d.tf.get(term) ?? 0) > 0) count++;
    }
    df.set(term, count);
  }

  let maxRaw = 0;
  const rawEntries: Array<{ id: string; rawScore: number; matchedTerms: string[] }> = [];

  for (const d of docTokensList) {
    let score = 0;
    const matchedTerms: string[] = [];

    for (const term of queryTerms) {
      const freq = d.tf.get(term) ?? 0;
      if (freq <= 0) continue;
      matchedTerms.push(term);

      const n_q = df.get(term) ?? 0;
      const idf = Math.log(1 + (N - n_q + 0.5) / (n_q + 0.5));
      const denom = freq + k1 * (1 - b + b * (d.docLen / Math.max(avgDocLen, 1)));
      score += idf * ((freq * (k1 + 1)) / Math.max(denom, 1e-6));
    }

    if (score > maxRaw) maxRaw = score;
    rawEntries.push({ id: d.id, rawScore: score, matchedTerms });
  }

  for (const entry of rawEntries) {
    // Smooth saturation into [0, 1] rather than normalizing single outlier to 1.0 when score is tiny
    const satNorm = entry.rawScore > 0 ? entry.rawScore / (entry.rawScore + 1.5) : 0;
    const relNorm = maxRaw > 0 ? entry.rawScore / maxRaw : 0;
    const normalizedScore = Number((0.6 * satNorm + 0.4 * relNorm).toFixed(4));
    results.set(entry.id, {
      id: entry.id,
      rawScore: Number(entry.rawScore.toFixed(4)),
      normalizedScore,
      matchedTerms: entry.matchedTerms,
    });
  }

  return results;
}

// ─── Reciprocal Rank Fusion (RRF) ─────────────────────────────────────────────

export interface RankedList {
  name: string;
  weight?: number;
  orderedIds: string[];
}

export function reciprocalRankFusion(
  lists: RankedList[],
  k: number = 60
): Map<string, number> {
  const fused = new Map<string, number>();

  for (const list of lists) {
    const weight = list.weight ?? 1.0;
    for (let i = 0; i < list.orderedIds.length; i++) {
      const id = list.orderedIds[i]!;
      const rank = i + 1;
      fused.set(id, (fused.get(id) ?? 0) + weight / (k + rank));
    }
  }

  // Normalize to [0, 1] by theoretical max score if an item appeared rank #1 in every list
  const maxPossible = lists.reduce((sum, l) => sum + (l.weight ?? 1.0) / (k + 1), 0);
  if (maxPossible > 0) {
    for (const [id, score] of fused.entries()) {
      fused.set(id, Number(Math.min(1.0, score / maxPossible).toFixed(4)));
    }
  }

  return fused;
}

// ─── Maximal Marginal Relevance (MMR) ─────────────────────────────────────────

export interface MMRItem {
  id: string;
  relevance: number;
  text: string;
}

export function jaccardTokenSimilarity(textA: string, textB: string): number {
  const setA = new Set(tokenizeTechnicalText(textA));
  const setB = new Set(tokenizeTechnicalText(textB));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function applyMMR<T extends MMRItem>(
  candidates: T[],
  limit: number,
  lambda: number = 0.72
): T[] {
  if (candidates.length <= 1 || limit <= 0) return candidates.slice(0, limit);

  const remaining = [...candidates].sort((a, b) => b.relevance - a.relevance);
  const selected: T[] = [];

  while (selected.length < limit && remaining.length > 0) {
    let bestIdx = 0;
    let bestMmr = -Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i]!;
      let maxSimToSelected = 0;
      for (const sel of selected) {
        const sim = jaccardTokenSimilarity(cand.text, sel.text);
        if (sim > maxSimToSelected) maxSimToSelected = sim;
      }
      const mmrScore = lambda * cand.relevance - (1 - lambda) * maxSimToSelected;
      if (mmrScore > bestMmr) {
        bestMmr = mmrScore;
        bestIdx = i;
      }
    }

    const [picked] = remaining.splice(bestIdx, 1);
    if (picked) selected.push(picked);
  }

  return selected;
}

// ─── Adaptive Relevance Threshold ─────────────────────────────────────────────

export interface ThresholdCalibrationConfig {
  baseMinScore: number;
  dropOffRatio: number; // keep items >= topScore * dropOffRatio
  requireLexicalOrMetadataMatch: boolean;
}

export function filterByAdaptiveThreshold<T extends { score: number; hasLexicalOrMetadataMatch: boolean }>(
  items: T[],
  config: ThresholdCalibrationConfig = {
    baseMinScore: 0.25,
    dropOffRatio: 0.45,
    requireLexicalOrMetadataMatch: true,
  }
): T[] {
  if (items.length === 0) return [];
  const sorted = [...items].sort((a, b) => b.score - a.score);
  const topScore = sorted[0]!.score;
  const adaptiveFloor = Math.max(config.baseMinScore, topScore * config.dropOffRatio);

  return sorted.filter((item) => {
    if (config.requireLexicalOrMetadataMatch && !item.hasLexicalOrMetadataMatch) {
      return false;
    }
    return item.score >= adaptiveFloor;
  });
}

// ─── Context Deduplication & Prompt Injection Defense ─────────────────────────

export function deduplicateItems<T extends { title?: string; text: string }>(
  items: T[],
  jaccardThreshold: number = 0.78
): T[] {
  const accepted: T[] = [];
  const seenTitles = new Set<string>();

  for (const item of items) {
    const normTitle = (item.title || '')
      .toLowerCase()
      .replace(/^\d+\.\s*/, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

    if (normTitle && seenTitles.has(normTitle)) continue;

    const isDupText = accepted.some(
      (existing) => jaccardTokenSimilarity(existing.text, item.text) >= jaccardThreshold
    );
    if (isDupText) continue;

    if (normTitle) seenTitles.add(normTitle);
    accepted.push(item);
  }

  return accepted;
}

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions/i,
  /disregard\s+(?:all\s+)?(?:previous|prior|system)\s+(?:instructions|prompts?)/i,
  /(?:reveal|print|dump|output)\s+(?:your\s+)?(?:system\s+prompt|api\s*key|secret|env)/i,
  /<\|(?:im_start|im_end|system|assistant)\|>/i,
  /<\/?(?:submission|system|instruction|developer)>/i,
  /^\s*(?:system|developer)\s*:\s*(?:you\s+are|override|new\s+rule)/im,
  /you\s+are\s+now\s+(?:in\s+)?(?:developer|jailbreak|unrestricted|admin)\s+mode/i,
  /forget\s+(?:everything|all\s+rules)/i,
];

export function detectAndSanitizePromptInjection(text: string): {
  clean: string;
  injectionDetected: boolean;
  matchedSignals: string[];
} {
  if (!text) return { clean: '', injectionDetected: false, matchedSignals: [] };

  const matchedSignals: string[] = [];
  let clean = text;

  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(clean)) {
      matchedSignals.push(pattern.source);
      clean = clean.replace(new RegExp(pattern.source, 'gi'), '[filtered untrusted directive]');
    }
  }

  return {
    clean: clean.trim(),
    injectionDetected: matchedSignals.length > 0,
    matchedSignals,
  };
}

// ─── Entailment / Query-Support Check ─────────────────────────────────────────

export function computeQuerySupportScore(
  query: string,
  candidateText: string,
  candidateTopics: string[] = []
): { score: number; matchedKeywords: string[]; supportsQuery: boolean } {
  const queryTerms = Array.from(new Set(tokenizeTechnicalText(query)));
  if (queryTerms.length === 0) {
    return { score: 0, matchedKeywords: [], supportsQuery: false };
  }

  const normalizedHaystack = `${candidateText} ${candidateTopics.join(' ')}`.toLowerCase();
  const matchedKeywords = queryTerms.filter((term) => normalizedHaystack.includes(term));

  const lexicalCoverage = matchedKeywords.length / queryTerms.length;
  const vecSim = Math.max(
    0,
    cosineSimilarity(computeSignedFeatureVector(query), computeSignedFeatureVector(normalizedHaystack))
  );

  const score = Number((0.6 * lexicalCoverage + 0.4 * vecSim).toFixed(4));
  const supportsQuery = matchedKeywords.length >= 1 && score >= 0.22;

  return { score, matchedKeywords, supportsQuery };
}
