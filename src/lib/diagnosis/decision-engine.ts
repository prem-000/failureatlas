/**
 * src/lib/diagnosis/decision-engine.ts
 *
 * Intelligent Diagnosis Decision Engine (Phase 1 Section 4.3 & 4.4).
 * Uses deterministic classification + entity resolution + student history gate first;
 * invokes an LLM intent classifier only when deterministic confidence is low.
 *
 * Determines:
 * 1. User intent (10 canonical intents + mixed-intent support)
 * 2. Requested problem or concept
 * 3. Whether the question requires personal evidence
 * 4. Whether sufficient personal evidence exists
 * 5. Which retrieval sources are necessary (strict routing matrix)
 * 6. Whether external research (datasets / DuckDuckGo + Playwright) is justified
 * 7. Whether retrieved evidence supports an answer (via EvidenceValidator)
 * 8. Action: answer | clarify | insufficient_evidence | no_history | db_error
 */

import { groqClient } from '@/lib/api/groq-client';
import { detectCode, type CodeDetectionResult } from './code-detector';
import type { HistoryGateResult } from './history-gate';
import type { ProblemResolutionResult } from './problem-resolver';

export type DecisionIntent =
  | 'PERSONAL_CODING_HISTORY'
  | 'PERSONAL_FAILURE_DIAGNOSIS'
  | 'PERSONAL_WEAKNESSES'
  | 'LEARNING_PROGRESS'
  | 'GENERAL_TECHNICAL_QUESTION'
  | 'PERSONALISED_RECOMMENDATIONS'
  | 'EXTERNAL_RESEARCH'
  | 'UNATTEMPTED_PROBLEM_DIAGNOSIS'
  | 'NO_SUBMISSION_HISTORY'
  | 'AMBIGUOUS_QUESTION';

export type DecisionAction =
  | 'answer'
  | 'clarify'
  | 'insufficient_evidence'
  | 'no_history'
  | 'db_error';

export type PermittedSource =
  | 'student_submissions'
  | 'failure_graph'
  | 'verified_failure_history'
  | 'internal_technical_knowledge'
  | 'external_datasets'
  | 'external_web_research';

export interface DiagnosisDecision {
  intent: DecisionIntent;
  secondaryIntents: DecisionIntent[];
  isMixedIntent: boolean;
  action: DecisionAction;
  confidence: number;
  classifiedBy: 'history_gate' | 'deterministic' | 'llm_fallback';
  reasoning: string;

  // Entity & concept identification
  requestedProblem: ProblemResolutionResult['targetProblem'];
  requestedConcept: string;
  problemAttemptedByStudent: boolean;

  // Evidence requirements & permissions
  requiresPersonalEvidence: boolean;
  hasSufficientPersonalEvidence: boolean;
  permittedSources: PermittedSource[];
  shouldUsePersonalSubmissions: boolean;
  shouldUseFailureGraph: boolean;
  shouldUseExternalDatasets: boolean;
  shouldUseWebResearch: boolean;
  shouldInvokeLlmForAnswer: boolean;

  // Clarification / refusal messaging when action !== 'answer'
  directResponseMessage?: string;
  clarificationPrompt?: string;
  clarificationOptions?: string[];
  extractedTasks: string[];
  companyFilter?: string;
  explicitSubmissionFilter?: {
    status: 'any_failure' | 'Accepted' | 'any';
    recency: 'latest' | 'any';
  };
}

const STANDARD_DSA_CONCEPTS: Array<{ concept: string; keywords: string[] }> = [
  { concept: 'Binary Search', keywords: ['binary search', 'search space', 'bisect', 'lower bound', 'upper bound', 'rotated sorted'] },
  { concept: 'Sliding Window', keywords: ['sliding window', 'window size', 'variable window'] },
  { concept: 'Two Pointers', keywords: ['two pointer', 'two pointers', 'left right pointer', 'opposite pointers'] },
  { concept: 'Monotonic Stack', keywords: ['monotonic stack', 'next greater element', 'monotonic queue'] },
  { concept: 'Dynamic Programming', keywords: ['dynamic programming', 'dp', 'memoization', 'tabulation', 'knapsack', 'subsequence', 'state transition'] },
  { concept: 'Graph Traversal', keywords: ['graph', 'bfs', 'breadth first', 'dfs', 'depth first', 'dijkstra', 'topological', 'union find', 'shortest path'] },
  { concept: 'Trees', keywords: ['binary tree', 'bst', 'binary search tree', 'tree traversal', 'lca', 'trie', 'segment tree', 'fenwick'] },
  { concept: 'Linked List', keywords: ['linked list', 'fast and slow', 'cycle detection', 'reverse list'] },
  { concept: 'Stack & Queue', keywords: ['stack', 'queue', 'priority queue', 'heap', 'min heap', 'max heap'] },
  { concept: 'Hash Table', keywords: ['hash map', 'hashmap', 'hash table', 'hash set', 'frequency map'] },
  { concept: 'Greedy', keywords: ['greedy', 'interval scheduling', 'merge intervals'] },
  { concept: 'Backtracking', keywords: ['backtracking', 'recursion', 'permutations', 'subsets'] },
  { concept: 'Sorting', keywords: ['merge sort', 'quick sort', 'quicksort', 'sorting', 'quickselect'] },
  { concept: 'Arrays & Prefix Sum', keywords: ['array', 'arrays', 'subarray', 'prefix sum', 'kadane', 'matrix'] },
  { concept: 'Bit Manipulation', keywords: ['bit manipulation', 'bitwise', 'xor', 'bitmask'] },
];

const COMPANIES = ['amazon', 'google', 'meta', 'facebook', 'apple', 'microsoft', 'bloomberg', 'uber', 'linkedin', 'netflix'];

export function extractRequestedConcept(query: string, problemTopics: string[] = []): string {
  const q = (query || '').toLowerCase();
  for (const entry of STANDARD_DSA_CONCEPTS) {
    if (entry.keywords.some((kw) => q.includes(kw))) {
      return entry.concept;
    }
  }
  if (problemTopics.length > 0) {
    return problemTopics[0]!;
  }
  return 'General';
}

export function extractRequestedTasks(query: string, hasCode: boolean): string[] {
  const q = query.toLowerCase();
  const tasks: string[] = [];
  if (/\b(teach|explain|what is|how does|how to|basics|walk me through|concept)\b/.test(q)) {
    tasks.push('concept_explanation');
  }
  if (/\b(why|fail|failed|failing|bug|wrong|debug|mistake|error|edge case)\b/.test(q)) {
    tasks.push('debugging');
  }
  if (hasCode || /\b(review|audit)\b/.test(q)) {
    tasks.push('code_review');
  }
  if (/\b(optimi[sz]e|faster|reduce|efficient)\b/.test(q)) {
    tasks.push('optimization');
  }
  if (/\b(complexity|time complexity|space complexity|big o)\b/.test(q)) {
    tasks.push('complexity_analysis');
  }
  if (/\b(history|solved|attempted|attempts|compare|recurring|past|previous)\b/.test(q)) {
    tasks.push('historical_analysis');
  }
  if (/\b(progress|improved|improvement|streak|acceptance rate|stats)\b/.test(q)) {
    tasks.push('performance_analysis');
  }
  if (/\b(practi[sc]e|recommend|suggest|study plan|weekly|next)\b/.test(q)) {
    tasks.push('practice_planning');
  }
  if (/\b(test case|test cases|edge cases|hidden test)\b/.test(q)) {
    tasks.push('test_generation');
  }
  if (tasks.length === 0) {
    tasks.push('concept_explanation');
  }
  return tasks;
}

function isStandardInternalConcept(concept: string): boolean {
  return STANDARD_DSA_CONCEPTS.some((c) => c.concept === concept);
}

/**
 * Evaluates full query decision deterministically first, falling back to a single
 * lightweight LLM intent classification call only when deterministic signals are ambiguous.
 */
export async function evaluateDiagnosisDecision(params: {
  userQuery: string;
  historyGate: HistoryGateResult;
  problemResolution: ProblemResolutionResult;
  conversationHistory?: Array<{ role: string; content?: string }>;
  codeDetection?: CodeDetectionResult;
}): Promise<DiagnosisDecision> {
  const { userQuery, historyGate, problemResolution, conversationHistory = [] } = params;
  const query = (userQuery || '').trim();
  const q = query.toLowerCase();

  // ── 1. Mandatory DB Error & History Validation Gate (Section 4.2) ──────────
  if (historyGate.status === 'db_error') {
    return {
      intent: 'NO_SUBMISSION_HISTORY',
      secondaryIntents: [],
      isMixedIntent: false,
      action: 'db_error',
      confidence: 1.0,
      classifiedBy: 'history_gate',
      reasoning: 'Database query failed while checking student practice history.',
      requestedProblem: null,
      requestedConcept: 'General',
      problemAttemptedByStudent: false,
      requiresPersonalEvidence: true,
      hasSufficientPersonalEvidence: false,
      permittedSources: [],
      shouldUsePersonalSubmissions: false,
      shouldUseFailureGraph: false,
      shouldUseExternalDatasets: false,
      shouldUseWebResearch: false,
      shouldInvokeLlmForAnswer: false,
      directResponseMessage: historyGate.message,
      extractedTasks: [],
    };
  }

  if (historyGate.status === 'no_history' || historyGate.totalSubmissions === 0) {
    return {
      intent: 'NO_SUBMISSION_HISTORY',
      secondaryIntents: [],
      isMixedIntent: false,
      action: 'no_history',
      confidence: 1.0,
      classifiedBy: 'history_gate',
      reasoning: 'Authenticated student has 0 recorded coding submissions. Stopped before embeddings, retrieval, or LLM.',
      requestedProblem: null,
      requestedConcept: 'General',
      problemAttemptedByStudent: false,
      requiresPersonalEvidence: false,
      hasSufficientPersonalEvidence: false,
      permittedSources: [],
      shouldUsePersonalSubmissions: false,
      shouldUseFailureGraph: false,
      shouldUseExternalDatasets: false,
      shouldUseWebResearch: false,
      shouldInvokeLlmForAnswer: false,
      directResponseMessage: historyGate.message,
      extractedTasks: [],
    };
  }

  const codeResult = params.codeDetection ?? detectCode(query);
  const extractedTasks = extractRequestedTasks(query, codeResult.hasCode);
  const requestedConcept = extractRequestedConcept(
    query,
    problemResolution.targetProblem?.topics || []
  );

  const detectedCompany = COMPANIES.find((c) => new RegExp(`\\b${c}\\b`, 'i').test(q));
  const companyFilter = detectedCompany
    ? detectedCompany.charAt(0).toUpperCase() + detectedCompany.slice(1)
    : undefined;

  const hasPreviousConversation = conversationHistory.some(
    (m) => m.role === 'assistant' && Boolean(m.content && m.content.trim())
  );

  // ── 2. Problem Entity Ambiguity Check ──────────────────────────────────────
  if (problemResolution.isAmbiguous && problemResolution.ambiguousCandidates.length >= 2) {
    const options = problemResolution.ambiguousCandidates.map((c) => c.title);
    return {
      intent: 'AMBIGUOUS_QUESTION',
      secondaryIntents: [],
      isMixedIntent: false,
      action: 'clarify',
      confidence: 0.85,
      classifiedBy: 'deterministic',
      reasoning: 'Multiple close problem titles matched the query.',
      requestedProblem: problemResolution.targetProblem,
      requestedConcept,
      problemAttemptedByStudent: false,
      requiresPersonalEvidence: true,
      hasSufficientPersonalEvidence: false,
      permittedSources: ['student_submissions'],
      shouldUsePersonalSubmissions: false,
      shouldUseFailureGraph: false,
      shouldUseExternalDatasets: false,
      shouldUseWebResearch: false,
      shouldInvokeLlmForAnswer: false,
      clarificationPrompt: `Your question could refer to multiple problems (${options.join(', ')}). Which problem would you like me to focus on?`,
      clarificationOptions: options,
      extractedTasks,
    };
  }

  // ── 3. Unattempted Problem Diagnosis Check (Scenario B) ────────────────────
  const asksAboutPersonalPerformance =
    /\b(my|i|did i|have i|why did i|my attempt|my submission|my code|my solution|did my|how did i)\b/i.test(q) ||
    /\b(why\s+did\s+.*\bfail|where\s+did\s+i\s+go\s+wrong|what\s+went\s+wrong)\b/i.test(q);

  if (
    problemResolution.problemMentioned &&
    problemResolution.mentionIntent === 'submission_or_problem' &&
    !problemResolution.userHasAttempted &&
    asksAboutPersonalPerformance
  ) {
    const title = problemResolution.targetProblem?.title || 'this problem';
    return {
      intent: 'UNATTEMPTED_PROBLEM_DIAGNOSIS',
      secondaryIntents: [],
      isMixedIntent: false,
      action: 'insufficient_evidence',
      confidence: 0.98,
      classifiedBy: 'deterministic',
      reasoning: `Student asked for personal diagnosis on "${title}", which has 0 attempts in their history.`,
      requestedProblem: problemResolution.targetProblem,
      requestedConcept,
      problemAttemptedByStudent: false,
      requiresPersonalEvidence: true,
      hasSufficientPersonalEvidence: false,
      permittedSources: [],
      shouldUsePersonalSubmissions: false,
      shouldUseFailureGraph: false,
      shouldUseExternalDatasets: false,
      shouldUseWebResearch: false,
      shouldInvokeLlmForAnswer: false,
      directResponseMessage: `No recorded attempts for ${title} were found in your practice history. A personalised failure diagnosis cannot be generated for this problem.`,
      extractedTasks,
    };
  }

  // ── 4. Raw Code Payload -> Personal Failure Diagnosis / Code Review ────────
  const isRawCode =
    codeResult.hasCode &&
    codeResult.score >= 0.7 &&
    !/\b(teach me|explain)\b/i.test(q);
  if (isRawCode) {
    return {
      intent: 'PERSONAL_FAILURE_DIAGNOSIS',
      secondaryIntents: [],
      isMixedIntent: false,
      action: 'answer',
      confidence: 0.96,
      classifiedBy: 'deterministic',
      reasoning: 'Code snippet detected in query; routing to personal failure/code diagnosis.',
      requestedProblem: problemResolution.targetProblem,
      requestedConcept,
      problemAttemptedByStudent: problemResolution.userHasAttempted,
      requiresPersonalEvidence: true,
      hasSufficientPersonalEvidence: true,
      permittedSources: ['student_submissions', 'failure_graph', 'verified_failure_history', 'internal_technical_knowledge'],
      shouldUsePersonalSubmissions: true,
      shouldUseFailureGraph: true,
      shouldUseExternalDatasets: false,
      shouldUseWebResearch: false,
      shouldInvokeLlmForAnswer: true,
      extractedTasks,
    };
  }

  // ── 5. Explicit Signal Pattern Matching Across All Routing Categories ──────
  const matchesHistory =
    /\bwhat\s+problems?\s+(?:have\s+i|did\s+i|i\s+have)\s+(?:solved|attempted|tried|done|completed|submitted)\b/i.test(q) ||
    /\b(?:which|list|show)\s+(?:me\s+)?(?:all\s+)?(?:the\s+)?problems?\s+(?:i\s+(?:have\s+)?(?:solved|attempted|tried|failed)|in\s+my\s+history)\b/i.test(q) ||
    /\b(?:have\s+i\s+solved|did\s+i\s+solve|my\s+solved\s+problems|my\s+attempted\s+problems|my\s+coding\s+(?:practice\s+)?history|my\s+submission\s+history|my\s+past\s+failures|show\s+(?:me\s+)?my\s+past|my\s+attempts)\b/i.test(q) ||
    /\bhow\s+many\s+(?:problems?|attempts?|submissions?)\s+(?:have\s+i|did\s+i)\b/i.test(q);

  const matchesProgress =
    /\b(?:my\s+(?:learning\s+)?progress|how\s+(?:am\s+i|have\s+i)\s+(?:doing|improving|improved|progressing)|my\s+acceptance\s+rate|my\s+streak|what\s+have\s+i\s+improved)\b/i.test(q);

  const matchesWeaknesses =
    /\b(?:my\s+(?:top\s+|main\s+|biggest\s+|recurring\s+|most\s+common\s+)?weakness(?:es)?|weakest\s+(?:topics?|areas?|concepts?)|why\s+do\s+i\s+keep\s+failing|recurring\s+(?:mistakes|errors|patterns|failures)|most\s+common\s+mistakes|where\s+do\s+i\s+struggle|explain\s+my\s+(?:boundary|pattern|complexity|recurring)\s+(?:errors|mistakes|failures))\b/i.test(q);

  const matchesRecommendations =
    /\bwhat\s+should\s+i\s+(?:practi[sc]e|solve|study|work\s+on|do)\b/i.test(q) ||
    /\b(?:what\s+to\s+solve\s+next|next\s+problems?\s+to\s+(?:solve|practi[sc]e)|study\s+plan|practi[sc]e\s+plan|weekly\s+plan)\b/i.test(q) ||
    /\b(?:recommend|suggest)\s+(?:me\s+)?(?:some\s+)?(?:problems?|questions?|topics?|practi[sc]e)\b/i.test(q) ||
    /\b(?:based\s+on\s+my\s+(?:weakest|weakness|history|mistakes))\b/i.test(q);

  const matchesExplicitLastSubmission =
    /\b(last|latest|recent|previous)\b.{0,28}\b(wrong|failed|failing|error|wa|tle|submission|attempt|solution)\b/i.test(q);

  const matchesPersonalFailure =
    matchesExplicitLastSubmission ||
    (problemResolution.problemMentioned &&
      problemResolution.userHasAttempted &&
      problemResolution.mentionIntent === 'submission_or_problem') ||
    /\b(?:why\s+did\s+my\s+(?:solution|code|attempt|submission)\s+fail|why\s+does\s+my\s+solution\s+fail|explain\s+my\s+(?:last\s+)?(?:wrong\s+)?(?:submission|mistake|mistakes|failure)|debug\s+my|review\s+my\s+(?:last\s+)?submission|correct\s+answer\s+for\s+the\s+last\s+wrong)\b/i.test(q) ||
    (/\b(?:using\s+my\s+(?:previous|past)\s+(?:attempts|mistakes|submissions)|compare\s+my\s+(?:previous\s+)?attempts)\b/i.test(q));

  const matchesExternalResearch =
    Boolean(companyFilter && /\b(?:questions?|problems?|interview|dsa|asked|common)\b/i.test(q)) ||
    /\b(?:articles?|tutorials?|resources?|documentation|docs|cheat\s*sheet|external\s+(?:research|sources?|references?)|search\s+(?:the\s+)?web|official\s+reference)\b/i.test(q);

  const matchesGeneralTechnical =
    /\b(?:explain|teach\s+me|what\s+is|how\s+does|how\s+to\s+implement|time\s+complexity\s+of|space\s+complexity\s+of|compare\s+[a-z\s]+\s+(?:vs|and|versus)|optimi[sz]e\s+my\s+solution\s+and\s+explain|suggest\s+edge\s+cases|what\s+is\s+a\s+monotonic)\b/i.test(q) &&
    !matchesHistory &&
    !matchesRecommendations &&
    !matchesExplicitLastSubmission;

  // Ambiguous short/underspecified query check
  const wordCount = query.split(/\s+/).filter(Boolean).length;
  const isVagueAnaphoraWithoutContext =
    !hasPreviousConversation &&
    !problemResolution.problemMentioned &&
    /^(?:why\??|help\??|fix\s+it|explain\s+it|explain\s+that|why\s+did\s+it\s+fail\??|what\s+went\s+wrong\??|tell\s+me\s+more|show\s+details|debug\s+it)$/i.test(query);

  const isBareUnqualifiedFailureAsk =
    !problemResolution.problemMentioned &&
    !matchesExplicitLastSubmission &&
    !matchesWeaknesses &&
    !matchesHistory &&
    /^(?:why\s+did\s+i\s+fail\??|what\s+did\s+i\s+do\s+wrong\??)$/i.test(query) &&
    historyGate.distinctProblemsCount > 1;

  if (isVagueAnaphoraWithoutContext || isBareUnqualifiedFailureAsk) {
    const options = historyGate.problemSummaries.slice(0, 5).map((p) => `${p.title} (${p.effectiveStatus})`);
    return {
      intent: 'AMBIGUOUS_QUESTION',
      secondaryIntents: [],
      isMixedIntent: false,
      action: 'clarify',
      confidence: 0.90,
      classifiedBy: 'deterministic',
      reasoning: 'Query lacks a specific problem target, submission reference, or conversation context.',
      requestedProblem: null,
      requestedConcept,
      problemAttemptedByStudent: false,
      requiresPersonalEvidence: true,
      hasSufficientPersonalEvidence: true,
      permittedSources: ['student_submissions'],
      shouldUsePersonalSubmissions: false,
      shouldUseFailureGraph: false,
      shouldUseExternalDatasets: false,
      shouldUseWebResearch: false,
      shouldInvokeLlmForAnswer: false,
      clarificationPrompt:
        historyGate.distinctProblemsCount > 0
          ? `Could you clarify which problem or concept you are asking about? In your history, you have attempted: ${options.join(', ')}.`
          : 'Could you clarify which algorithm or problem you are asking about?',
      clarificationOptions: options,
      extractedTasks,
    };
  }

  // Collect matched intents for mixed-intent routing
  const detectedIntents: DecisionIntent[] = [];
  if (matchesHistory) detectedIntents.push('PERSONAL_CODING_HISTORY');
  if (matchesProgress) detectedIntents.push('LEARNING_PROGRESS');
  if (matchesWeaknesses) detectedIntents.push('PERSONAL_WEAKNESSES');
  if (matchesPersonalFailure) detectedIntents.push('PERSONAL_FAILURE_DIAGNOSIS');
  if (matchesRecommendations) detectedIntents.push('PERSONALISED_RECOMMENDATIONS');
  if (matchesExternalResearch) detectedIntents.push('EXTERNAL_RESEARCH');
  if (matchesGeneralTechnical && !matchesPersonalFailure && !matchesWeaknesses) {
    detectedIntents.push('GENERAL_TECHNICAL_QUESTION');
  } else if (matchesGeneralTechnical && (matchesPersonalFailure || matchesWeaknesses)) {
    // e.g. "Teach me Binary Search using my previous attempts" -> mixed
    detectedIntents.push('GENERAL_TECHNICAL_QUESTION');
  }

  // Handle follow-up queries with conversation context
  const isFollowUp =
    hasPreviousConversation &&
    (/^(?:why\s+is\s+that|can\s+you\s+show|what\s+about\s+that|how\s+does\s+that|and\s+then|why\?)/i.test(q) ||
      /\b(?:that\s+approach|the\s+previous\s+problem|earlier\s+method)\b/i.test(q));

  if (detectedIntents.length === 0 && isFollowUp) {
    detectedIntents.push(problemResolution.userHasAttempted ? 'PERSONAL_FAILURE_DIAGNOSIS' : 'GENERAL_TECHNICAL_QUESTION');
  }

  // If deterministic matching succeeded
  if (detectedIntents.length > 0) {
    // Prioritize primary intent order for clear routing
    const priorityOrder: DecisionIntent[] = [
      'PERSONAL_CODING_HISTORY',
      'PERSONAL_FAILURE_DIAGNOSIS',
      'PERSONAL_WEAKNESSES',
      'LEARNING_PROGRESS',
      'PERSONALISED_RECOMMENDATIONS',
      'EXTERNAL_RESEARCH',
      'GENERAL_TECHNICAL_QUESTION',
    ];
    const sortedIntents = [...new Set(detectedIntents)].sort(
      (a, b) => priorityOrder.indexOf(a) - priorityOrder.indexOf(b)
    );
    const primary = sortedIntents[0]!;
    const secondary = sortedIntents.slice(1);
    const isMixed = secondary.length > 0;

    return buildDecisionFromIntents({
      primary,
      secondary,
      isMixed,
      confidence: 0.94,
      classifiedBy: 'deterministic',
      query,
      q,
      requestedConcept,
      problemResolution,
      historyGate,
      extractedTasks,
      companyFilter,
      matchesExplicitLastSubmission,
    });
  }

  // ── 6. Selective LLM Fallback Classifier (Only when ambiguous / < 0.72) ────
  if (wordCount >= 3) {
    try {
      const llmClassified = await classifyIntentWithLlm(query);
      if (llmClassified) {
        return buildDecisionFromIntents({
          primary: llmClassified.intent,
          secondary: [],
          isMixed: false,
          confidence: llmClassified.confidence,
          classifiedBy: 'llm_fallback',
          query,
          q,
          requestedConcept,
          problemResolution,
          historyGate,
          extractedTasks,
          companyFilter,
          matchesExplicitLastSubmission,
        });
      }
    } catch (err) {
      console.warn('[DecisionEngine] LLM fallback classifier failed, using deterministic safe fallback:', err);
    }
  }

  // Safe deterministic fallback: if personal pronouns ("my", "i") appear, inspect history; otherwise general technical
  const hasPersonalPronoun = /\b(i|my|me|mine)\b/i.test(q);
  const fallbackIntent: DecisionIntent = hasPersonalPronoun
    ? 'PERSONAL_CODING_HISTORY'
    : isStandardInternalConcept(requestedConcept) || wordCount >= 2
      ? 'GENERAL_TECHNICAL_QUESTION'
      : 'AMBIGUOUS_QUESTION';

  if (fallbackIntent === 'AMBIGUOUS_QUESTION') {
    const options = historyGate.problemSummaries.slice(0, 4).map((p) => p.title);
    return {
      intent: 'AMBIGUOUS_QUESTION',
      secondaryIntents: [],
      isMixedIntent: false,
      action: 'clarify',
      confidence: 0.65,
      classifiedBy: 'deterministic',
      reasoning: 'Query too short/ambiguous to determine target problem or concept.',
      requestedProblem: null,
      requestedConcept,
      problemAttemptedByStudent: false,
      requiresPersonalEvidence: false,
      hasSufficientPersonalEvidence: true,
      permittedSources: [],
      shouldUsePersonalSubmissions: false,
      shouldUseFailureGraph: false,
      shouldUseExternalDatasets: false,
      shouldUseWebResearch: false,
      shouldInvokeLlmForAnswer: false,
      clarificationPrompt:
        'Could you provide more detail? For example, ask about one of your attempted problems, request a concept explanation, or ask what to practise next.',
      clarificationOptions: options,
      extractedTasks,
    };
  }

  return buildDecisionFromIntents({
    primary: fallbackIntent,
    secondary: [],
    isMixed: false,
    confidence: 0.72,
    classifiedBy: 'deterministic',
    query,
    q,
    requestedConcept,
    problemResolution,
    historyGate,
    extractedTasks,
    companyFilter,
    matchesExplicitLastSubmission,
  });
}

function buildDecisionFromIntents(args: {
  primary: DecisionIntent;
  secondary: DecisionIntent[];
  isMixed: boolean;
  confidence: number;
  classifiedBy: DiagnosisDecision['classifiedBy'];
  query: string;
  q: string;
  requestedConcept: string;
  problemResolution: ProblemResolutionResult;
  historyGate: HistoryGateResult;
  extractedTasks: string[];
  companyFilter?: string;
  matchesExplicitLastSubmission: boolean;
}): DiagnosisDecision {
  const {
    primary,
    secondary,
    isMixed,
    confidence,
    classifiedBy,
    q,
    requestedConcept,
    problemResolution,
    historyGate,
    extractedTasks,
    companyFilter,
    matchesExplicitLastSubmission,
  } = args;

  const allIntents = new Set<DecisionIntent>([primary, ...secondary]);
  const permitted = new Set<PermittedSource>();

  if (allIntents.has('PERSONAL_CODING_HISTORY') || allIntents.has('LEARNING_PROGRESS')) {
    permitted.add('student_submissions');
  }
  if (allIntents.has('PERSONAL_FAILURE_DIAGNOSIS')) {
    permitted.add('student_submissions');
    permitted.add('failure_graph');
    permitted.add('verified_failure_history');
    if (allIntents.has('GENERAL_TECHNICAL_QUESTION') || extractedTasks.includes('concept_explanation')) {
      permitted.add('internal_technical_knowledge');
    }
  }
  if (allIntents.has('PERSONAL_WEAKNESSES')) {
    permitted.add('student_submissions');
    permitted.add('verified_failure_history');
    permitted.add('failure_graph');
  }
  if (allIntents.has('PERSONALISED_RECOMMENDATIONS')) {
    permitted.add('student_submissions');
    permitted.add('verified_failure_history');
    permitted.add('failure_graph');
    permitted.add('external_datasets');
  }
  if (allIntents.has('GENERAL_TECHNICAL_QUESTION')) {
    permitted.add('internal_technical_knowledge');
  }
  if (allIntents.has('EXTERNAL_RESEARCH')) {
    if (companyFilter || /\b(dataset|csv|github|questions?|problems?|interview)\b/i.test(q)) {
      permitted.add('external_datasets');
    }
    if (/\b(articles?|tutorials?|resources?|documentation|docs|cheat\s*sheet|web|online|reference|latest)\b/i.test(q)) {
      permitted.add('external_web_research');
    }
    // If neither specific flag matched inside EXTERNAL_RESEARCH, default to external_datasets + web
    if (!permitted.has('external_datasets') && !permitted.has('external_web_research')) {
      permitted.add('external_datasets');
      permitted.add('external_web_research');
    }
  }

  // Only invoke web research for GENERAL_TECHNICAL_QUESTION if topic is NOT a standard internal DSA concept
  // or if user explicitly requested articles/docs/resources
  const needsExternalWebForGeneral =
    allIntents.has('GENERAL_TECHNICAL_QUESTION') &&
    (!isStandardInternalConcept(requestedConcept) && requestedConcept !== 'General'
      ? /\b(explain|what is|how does|tutorial|reference)\b/i.test(q)
      : /\b(articles?|tutorials?|resources?|documentation|docs|cheat\s*sheet|external\s+links?)\b/i.test(q));
  if (needsExternalWebForGeneral) {
    permitted.add('external_web_research');
  }

  const shouldUsePersonalSubmissions = permitted.has('student_submissions');
  const shouldUseFailureGraph = permitted.has('failure_graph');
  const shouldUseExternalDatasets = permitted.has('external_datasets');
  const shouldUseWebResearch = permitted.has('external_web_research');

  // Avoid unnecessary LLM calls for exact deterministic history/progress counting queries
  const isPureDeterministicSummary =
    !isMixed &&
    (primary === 'PERSONAL_CODING_HISTORY' || primary === 'LEARNING_PROGRESS') &&
    !extractedTasks.includes('optimization');

  const explicitSubmissionFilter: DiagnosisDecision['explicitSubmissionFilter'] = matchesExplicitLastSubmission
    ? {
        status: /\b(wrong|failed|failing|error|wa|tle)\b/i.test(q) ? 'any_failure' : 'any',
        recency: 'latest',
      }
    : undefined;

  return {
    intent: primary,
    secondaryIntents: secondary,
    isMixedIntent: isMixed,
    action: 'answer',
    confidence,
    classifiedBy,
    reasoning: `Routed to ${primary}${isMixed ? ` (+ ${secondary.join(', ')})` : ''} via ${classifiedBy} classification.`,
    requestedProblem: problemResolution.targetProblem,
    requestedConcept,
    problemAttemptedByStudent: problemResolution.userHasAttempted,
    requiresPersonalEvidence: shouldUsePersonalSubmissions || shouldUseFailureGraph,
    hasSufficientPersonalEvidence: historyGate.totalSubmissions > 0,
    permittedSources: Array.from(permitted),
    shouldUsePersonalSubmissions,
    shouldUseFailureGraph,
    shouldUseExternalDatasets,
    shouldUseWebResearch,
    shouldInvokeLlmForAnswer: !isPureDeterministicSummary,
    extractedTasks,
    companyFilter,
    explicitSubmissionFilter,
  };
}

async function classifyIntentWithLlm(
  query: string
): Promise<{ intent: DecisionIntent; confidence: number } | null> {
  const prompt = `Classify this competitive programming chat query into EXACTLY ONE primary intent:
- PERSONAL_CODING_HISTORY: Asking which problems they solved/attempted or submission list
- PERSONAL_FAILURE_DIAGNOSIS: Asking why their code/submission failed or debugging their attempt
- PERSONAL_WEAKNESSES: Asking about recurring mistakes or weakest topics
- LEARNING_PROGRESS: Asking about acceptance rate, streaks, or progress over time
- GENERAL_TECHNICAL_QUESTION: Asking to explain an algorithm, data structure, complexity, or technique
- PERSONALISED_RECOMMENDATIONS: Asking what problems or topics to practise/study next
- EXTERNAL_RESEARCH: Asking for company interview question datasets, external docs, articles, or tutorials
- AMBIGUOUS_QUESTION: Too vague to answer without clarification

Query: "${query}"
Output ONLY JSON: { "intent": "...", "confidence": number }`;

  const response = await groqClient.getChatCompletion({
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.0,
    response_format: { type: 'json_object' },
  });

  let clean = response.content.trim();
  if (clean.startsWith('```json')) clean = clean.slice(7);
  if (clean.startsWith('```')) clean = clean.slice(3);
  if (clean.endsWith('```')) clean = clean.slice(0, -3);
  const parsed = JSON.parse(clean.trim());

  const valid: DecisionIntent[] = [
    'PERSONAL_CODING_HISTORY',
    'PERSONAL_FAILURE_DIAGNOSIS',
    'PERSONAL_WEAKNESSES',
    'LEARNING_PROGRESS',
    'GENERAL_TECHNICAL_QUESTION',
    'PERSONALISED_RECOMMENDATIONS',
    'EXTERNAL_RESEARCH',
    'AMBIGUOUS_QUESTION',
  ];
  if (valid.includes(parsed.intent)) {
    return {
      intent: parsed.intent,
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.78,
    };
  }
  return null;
}
