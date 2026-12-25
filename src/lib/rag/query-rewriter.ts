/**
 * Phase 2: Conversational Query Rewriter
 *
 * Resolves pronouns and follow-up references ("it", "that bug", "same problem",
 * "why did that fail?") using bounded conversation history and the student's
 * recent submission problem context without calling an LLM on simple queries.
 */

import { tokenizeTechnicalText } from './retrieval-algorithms';

export interface ConversationTurn {
  role: string;
  content?: string;
}

export interface QueryRewriteResult {
  originalQuery: string;
  rewrittenQuery: string;
  wasRewritten: boolean;
  resolvedReferences: string[];
  extractedProblemHint?: string;
}

const FOLLOW_UP_SIGNALS: RegExp[] = [
  /\b(?:that|this|it|those|these)\s+(?:bug|error|code|problem|solution|attempt|submission|issue|approach|loop|function|failure)\b/i,
  /\b(?:why\s+did\s+(?:it|that|this)|what\s+about\s+(?:it|that|this)|how\s+do\s+i\s+fix\s+(?:it|that|this)|can\s+you\s+(?:explain|simplify|show)\s+(?:it|that|more))\b/i,
  /^(?:why|how|and|also|what\s+next|give\s+(?:me\s+)?(?:a\s+)?hint|show\s+example|explain\s+more)\b/i,
];

const PROBLEM_TITLE_PATTERN =
  /(?:problem|on|for|in|reviewing|analyzing)\s+["'`]?([A-Z][A-Za-z0-9\s-]{2,42})["'`]?/;

function extractRecentTopicContext(history: ConversationTurn[]): {
  topicSnippet: string;
  problemHint?: string;
} {
  const recent = history.slice(-6).reverse();
  let problemHint: string | undefined;
  const keywordSet = new Set<string>();

  for (const turn of recent) {
    const content = (turn.content || '').trim();
    if (!content) continue;

    if (!problemHint) {
      const m = content.match(PROBLEM_TITLE_PATTERN);
      if (m?.[1]) {
        problemHint = m[1].trim();
      }
    }

    const tokens = tokenizeTechnicalText(content).slice(0, 8);
    for (const tok of tokens) {
      if (tok.length >= 3 && keywordSet.size < 10) {
        keywordSet.add(tok);
      }
    }
  }

  return {
    topicSnippet: Array.from(keywordSet).join(' '),
    problemHint,
  };
}

/**
 * Rewrites short or follow-up queries into self-contained retrieval queries.
 * Deterministic and zero-latency (no external LLM call).
 */
export function rewriteQueryForRetrieval(
  query: string,
  conversationHistory: ConversationTurn[] = [],
  activeProblemTitle?: string | null
): QueryRewriteResult {
  const original = query.trim();
  if (!original) {
    return {
      originalQuery: '',
      rewrittenQuery: '',
      wasRewritten: false,
      resolvedReferences: [],
    };
  }

  const wordCount = original.split(/\s+/).filter(Boolean).length;
  const isFollowUp =
    FOLLOW_UP_SIGNALS.some((p) => p.test(original)) ||
    (wordCount <= 5 && conversationHistory.length > 0);

  if (!isFollowUp || (conversationHistory.length === 0 && !activeProblemTitle)) {
    return {
      originalQuery: original,
      rewrittenQuery: original,
      wasRewritten: false,
      resolvedReferences: [],
      extractedProblemHint: activeProblemTitle ?? undefined,
    };
  }

  const { topicSnippet, problemHint } = extractRecentTopicContext(conversationHistory);
  const chosenProblem = activeProblemTitle || problemHint;
  const additions: string[] = [];
  const resolvedReferences: string[] = [];

  if (chosenProblem && !original.toLowerCase().includes(chosenProblem.toLowerCase())) {
    additions.push(`problem: ${chosenProblem}`);
    resolvedReferences.push(`problem:${chosenProblem}`);
  }

  if (topicSnippet) {
    const existingTokens = new Set(tokenizeTechnicalText(original));
    const novelTerms = topicSnippet
      .split(' ')
      .filter((t) => t && !existingTokens.has(t))
      .slice(0, 6);
    if (novelTerms.length > 0) {
      additions.push(novelTerms.join(' '));
      resolvedReferences.push(...novelTerms.map((t) => `term:${t}`));
    }
  }

  if (additions.length === 0) {
    return {
      originalQuery: original,
      rewrittenQuery: original,
      wasRewritten: false,
      resolvedReferences: [],
      extractedProblemHint: chosenProblem,
    };
  }

  const rewritten = `${original} (context: ${additions.join(', ')})`.slice(0, 420);
  return {
    originalQuery: original,
    rewrittenQuery: rewritten,
    wasRewritten: true,
    resolvedReferences,
    extractedProblemHint: chosenProblem,
  };
}
