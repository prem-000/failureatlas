/**
 * tests/diagnosis-mermaid-auto.test.ts
 *
 * Regression tests for context-aware automatic Mermaid diagram generation
 * in Diagnosis Chat using real generateDiagnosisV2(), mermaid-planner,
 * query-explainer, answer-verifier, and Markdown/Mermaid sanitization.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { generateDiagnosisV2 } from '../src/lib/diagnosis/generator-v2';
import { escapeMermaidLabel, attachMermaidOnce, stripMermaidBlocks } from '../src/lib/diagnosis/mermaid-planner';
import { hasMermaidBlock, parseMarkdownBlocks } from '../src/components/diagnosis/DiagnosisMarkdown';
import { sanitizeMermaidSource, sanitizeRenderedMermaidSvg } from '../src/components/diagnosis/SafeMermaidDiagram';
import { verifyAndSelfCorrectAnswer } from '../src/lib/diagnosis/answer-verifier';
import { interpretDeterministically } from '../src/lib/diagnosis/query-interpreter';
import type { HistoryGateResult } from '../src/lib/diagnosis/history-gate';
import type { ExternalEvidenceItem } from '../src/lib/rag/external-retrieval';
import type { WeaknessScore } from '../src/lib/graph/pagerank';

function extractFirstMermaid(markdown: string): string {
  const m = markdown.match(/```mermaid\s*([\s\S]*?)```/i);
  assert(m && m[1], 'Expected a closed ```mermaid fenced code block');
  return m[1].trim();
}

const studentId = 'student_auto_mmd_1';

const eligibleHistory: HistoryGateResult = {
  status: 'eligible',
  userId: studentId,
  totalSubmissions: 2,
  distinctProblemsCount: 2,
  acceptedProblemsCount: 1,
  unresolvedProblemsCount: 1,
  problemSummaries: [
    {
      problemId: 'prob_two_sum',
      slug: 'two-sum',
      title: '1. Two Sum',
      platform: 'leetcode',
      difficulty: 'Easy',
      topics: ['Array', 'Hash Table'],
      attemptCount: 1,
      acceptedCount: 1,
      failedCount: 0,
      hasAccepted: true,
      latestStatus: 'Accepted',
      effectiveStatus: 'Accepted',
      latestTimestamp: new Date('2026-11-10T10:00:00Z'),
      statuses: ['Accepted'],
    },
    {
      problemId: 'prob_container',
      slug: 'container-with-most-water',
      title: '11. Container With Most Water',
      platform: 'leetcode',
      difficulty: 'Medium',
      topics: ['Two Pointers', 'Array'],
      attemptCount: 1,
      acceptedCount: 0,
      failedCount: 1,
      hasAccepted: false,
      latestStatus: 'Wrong Answer',
      effectiveStatus: 'Wrong Answer',
      latestTimestamp: new Date('2026-11-12T12:00:00Z'),
      statuses: ['Wrong Answer'],
    },
  ],
  submissions: [
    {
      id: 'sub_ok_1',
      eventId: 'ev_ok_1',
      userId: studentId,
      problemId: 'prob_two_sum',
      platform: 'leetcode',
      status: 'Accepted',
      language: 'python3',
      code: 'seen = {}\nfor i, x in enumerate(nums):\n  if target - x in seen: return [seen[target - x], i]\n  seen[x] = i',
      failedTestCase: null,
      runtime: 48,
      memory: 17,
      testCasesPassed: 63,
      totalTestCases: 63,
      attemptNumber: 1,
      timestamp: new Date('2026-11-10T10:00:00Z'),
      problem: {
        id: 'prob_two_sum',
        slug: 'two-sum',
        title: '1. Two Sum',
        platform: 'leetcode',
        difficulty: 'Easy',
        topics: ['Array', 'Hash Table'],
        url: 'https://leetcode.com/problems/two-sum/',
      },
    },
    {
      id: 'sub_wa_2',
      eventId: 'ev_wa_2',
      userId: studentId,
      problemId: 'prob_container',
      platform: 'leetcode',
      status: 'Wrong Answer',
      language: 'python3',
      code: 'l, r = 0, len(height) - 1\nwhile l < r:\n  l += 1',
      failedTestCase: null,
      runtime: null,
      memory: null,
      testCasesPassed: 22,
      totalTestCases: 62,
      attemptNumber: 1,
      timestamp: new Date('2026-11-12T12:00:00Z'),
      problem: {
        id: 'prob_container',
        slug: 'container-with-most-water',
        title: '11. Container With Most Water',
        platform: 'leetcode',
        difficulty: 'Medium',
        topics: ['Two Pointers', 'Array'],
        url: 'https://leetcode.com/problems/container-with-most-water/',
      },
      failureExplanation: {
        rootCause: 'Boundary Pointer Convergence Error',
        rootCauseCategory: 'Logic Error',
        reason: 'Left pointer always increments instead of moving the shorter wall.',
        logicBreakdown: 'Greedy invariant violated.',
        learningConcept: 'Two Pointers',
        recommendation: 'Advance the pointer at the smaller height.',
        confidence: 87,
      },
    },
  ],
};

const emptyHistory: HistoryGateResult = {
  status: 'no_history',
  userId: 'no_history_user',
  totalSubmissions: 0,
  distinctProblemsCount: 0,
  acceptedProblemsCount: 0,
  unresolvedProblemsCount: 0,
  problemSummaries: [],
  submissions: [],
  message:
    'You do not have any coding practice history yet. Complete a coding problem and submit your solution to unlock AI Chat and Failure Diagnosis.',
};

const mockWeaknesses: WeaknessScore[] = [
  {
    id: 'w_tp',
    name: 'Two Pointers Boundary Condition',
    pageRankScore: 0.42,
    frequency: 3,
    lastOccurrence: new Date('2026-11-12T12:00:00Z'),
  },
];

const mockExternal: ExternalEvidenceItem[] = [
  {
    id: 'ext_3sum',
    documentId: 'doc_3sum',
    problemTitle: '3Sum',
    slug: '3sum',
    difficulty: 'Medium',
    topics: ['Two Pointers', 'Array'],
    companies: ['Amazon'],
    isCompanyVerified: false,
    contentSnippet: 'Sort array and fix one element while converging two pointers.',
    fullContent: 'Sort array and fix one element while converging two pointers.',
    sourceUrl: 'https://leetcode.com/problems/3sum/',
    repository: 'azl397985856/leetcode',
    filePath: 'problems/15.3sum.md',
    similarityScore: 0.84,
    relevanceScore: 84,
    retrievalPath: 'hybrid',
    provenance: {
      sourceType: 'github',
      repository: 'azl397985856/leetcode',
      filePath: 'problems/15.3sum.md',
      sourceUrl: 'https://leetcode.com/problems/3sum/',
      isCommunityReported: true,
    },
  },
  {
    id: 'ext_trapping',
    documentId: 'doc_trapping',
    problemTitle: 'Trapping Rain Water',
    slug: 'trapping-rain-water',
    difficulty: 'Hard',
    topics: ['Two Pointers', 'Stack'],
    companies: ['Google'],
    isCompanyVerified: false,
    contentSnippet: 'Maintain left_max and right_max invariants with two inward pointers.',
    fullContent: 'Maintain left_max and right_max invariants with two inward pointers.',
    sourceUrl: 'https://leetcode.com/problems/trapping-rain-water/',
    repository: 'azl397985856/leetcode',
    filePath: 'problems/42.trapping-rain-water.md',
    similarityScore: 0.78,
    relevanceScore: 78,
    retrievalPath: 'hybrid',
    provenance: {
      sourceType: 'github',
      repository: 'azl397985856/leetcode',
      filePath: 'problems/42.trapping-rain-water.md',
      sourceUrl: 'https://leetcode.com/problems/trapping-rain-water/',
      isCommunityReported: true,
    },
  },
];

async function run() {
  console.log('🧪 Running Automatic Mermaid Diagram Generation Regression Suite...\n');

  const commonOverrides = {
    allowLlm: false,
    preloadedHistoryGate: eligibleHistory,
    pageRankOverride: async () => mockWeaknesses,
    externalRetrieverOverride: async () => mockExternal,
  };

  // 1. Personalised recommendations WITHOUT explicit diagram keywords
  console.log('1. Personalised recommendations (no diagram keywords)...');
  const recDiag = await generateDiagnosisV2({
    userId: studentId,
    userQuery: 'What should I practice next based on my weaknesses?',
    ...commonOverrides,
  });
  assert.equal(recDiag.kind, 'dynamic_query');
  if (recDiag.kind === 'dynamic_query') {
    assert.equal(recDiag.diagram, undefined, 'Interactive Canvas diagram payload must stay omitted');
    assert.equal(hasMermaidBlock(recDiag.explanation), true, 'Recommendations must automatically include Mermaid');
    const mmd = extractFirstMermaid(recDiag.explanation);
    assert(mmd.includes('Verified: Container With Most Water'), 'Must include verified unresolved attempt');
    assert(mmd.includes('Graph Signal: Two Pointers Boundary Condition'), 'Must include failure graph signal');
    assert(mmd.includes('External: 3Sum'), 'Must include external recommendation');
    assert(mmd.includes('Recommended External - Not Attempted'), 'Must clearly mark external subgraph as not attempted');
    assert(!mmd.includes('OtherStudent'), 'Must never leak unrelated users');
    console.log('  ✓ Pass\n--- GENERATED: recommendations ---\n' + mmd + '\n');
  }

  // 2. Learning roadmap
  console.log('2. Learning roadmap / study plan...');
  const roadmapDiag = await generateDiagnosisV2({
    userId: studentId,
    userQuery: 'Give me a weekly study plan for Two Pointers',
    ...commonOverrides,
  });
  assert.equal(roadmapDiag.kind, 'dynamic_query');
  if (roadmapDiag.kind === 'dynamic_query') {
    assert.equal(hasMermaidBlock(roadmapDiag.explanation), true, 'Study plan must include Mermaid roadmap');
    const mmd = extractFirstMermaid(roadmapDiag.explanation);
    assert(mmd.includes('Verified: Resolve Container With Most Water'), 'Roadmap should ground step 1 in unresolved problem');
    assert(mmd.includes('External: 3Sum'), 'Roadmap should include external practice problem');
    assert(mmd.includes('External Practice - Not Attempted'), 'Roadmap should distinguish external practice problems');
    console.log('  ✓ Pass\n--- GENERATED: roadmap ---\n' + mmd + '\n');
  }

  // 3. Failure diagnosis (no diagram keywords)
  console.log('3. Failure diagnosis (no diagram keywords)...');
  const failDiag = await generateDiagnosisV2({
    userId: studentId,
    userQuery: 'Why did my Container With Most Water attempt fail?',
    ...commonOverrides,
  });
  assert.equal(failDiag.kind, 'dynamic_query');
  if (failDiag.kind === 'dynamic_query') {
    assert.equal(hasMermaidBlock(failDiag.explanation), true, 'Failure reasoning must include Mermaid');
    const mmd = extractFirstMermaid(failDiag.explanation);
    assert(mmd.includes('Verified: Container With Most Water - Wrong Answer'), 'Must cite verified status');
    assert(mmd.includes('Diagnostic Hypotheses - Not Confirmed Trace'), 'Must label hypotheses explicitly');
    assert(mmd.includes('Boundary Pointer Convergence Error'), 'Must use actual retrieved failure hypothesis');
    console.log('  ✓ Pass\n--- GENERATED: failure_reasoning ---\n' + mmd + '\n');
  }

  // 4. Algorithm explanation (no diagram keywords)
  console.log('4. Algorithm explanation (no diagram keywords)...');
  const algoDiag = await generateDiagnosisV2({
    userId: studentId,
    userQuery: 'Explain binary search from basics',
    ...commonOverrides,
  });
  assert.equal(algoDiag.kind, 'dynamic_query');
  if (algoDiag.kind === 'dynamic_query') {
    assert.equal(hasMermaidBlock(algoDiag.explanation), true, 'Algorithm explanation must include Mermaid');
    const mmd = extractFirstMermaid(algoDiag.explanation);
    assert(mmd.includes('left <= right'), 'Binary search flowchart must be topic-specific');
    assert(!mmd.includes('Container With Most Water'), 'General concept explanation must not inject personal history');
    console.log('  ✓ Pass\n--- GENERATED: algorithm_explanation ---\n' + mmd + '\n');
  }

  // 5. Concept dependencies
  console.log('5. Concept dependencies...');
  const depDiag = await generateDiagnosisV2({
    userId: studentId,
    userQuery: 'What prerequisites do I need before Dynamic Programming?',
    ...commonOverrides,
  });
  assert.equal(depDiag.kind, 'dynamic_query');
  if (depDiag.kind === 'dynamic_query') {
    assert.equal(hasMermaidBlock(depDiag.explanation), true, 'Concept dependencies must include Mermaid');
    const mmd = extractFirstMermaid(depDiag.explanation);
    assert(mmd.startsWith('flowchart TD'), 'Dependency diagram must use flowchart TD');
    console.log('  ✓ Pass\n--- GENERATED: concept_dependencies ---\n' + mmd + '\n');
  }

  // 6. Multi-step strategy
  console.log('6. Multi-step problem-solving strategy...');
  const stratDiag = await generateDiagnosisV2({
    userId: studentId,
    userQuery: 'How to solve and debug Greedy interval problems?',
    ...commonOverrides,
  });
  assert.equal(stratDiag.kind, 'dynamic_query');
  if (stratDiag.kind === 'dynamic_query') {
    assert.equal(hasMermaidBlock(stratDiag.explanation), true, 'Multi-step strategy must include Mermaid');
    console.log('  ✓ Pass\n');
  }

  // 7. Simple questions that do NOT require diagrams
  console.log('7. Simple questions must omit Mermaid diagrams...');
  const simpleQueries = [
    'What is the time complexity of binary search?',
    'What does TLE mean?',
    'What problems have I solved?',
    'What is my learning progress?',
  ];
  for (const q of simpleQueries) {
    const simpleDiag = await generateDiagnosisV2({
      userId: studentId,
      userQuery: q,
      ...commonOverrides,
    });
    assert.equal(simpleDiag.kind, 'dynamic_query');
    if (simpleDiag.kind === 'dynamic_query') {
      assert.equal(
        hasMermaidBlock(simpleDiag.explanation),
        false,
        `Simple query "${q}" must not force a Mermaid diagram`
      );
    }
  }
  console.log('  ✓ Pass\n');

  // 8. No-history user gate preserved with zero LLM/embedding/research calls
  console.log('8. No-history gate preserved (zero LLM, embeddings, external/web calls)...');
  const noHistDiag = await generateDiagnosisV2({
    userId: 'no_history_user',
    userQuery: 'What should I practice next based on my weaknesses?',
    preloadedHistoryGate: emptyHistory,
    allowLlm: false,
  });
  assert.equal(noHistDiag.kind, 'dynamic_query');
  if (noHistDiag.kind === 'dynamic_query') {
    assert.equal(noHistDiag.historyState, 'no_history');
    assert.equal(hasMermaidBlock(noHistDiag.explanation), false, 'No-history gate must not emit diagram');
    assert.equal(noHistDiag.telemetry?.llmCalls, 0);
    assert.equal(noHistDiag.telemetry?.embeddingCalls, 0);
    assert.equal(noHistDiag.telemetry?.externalDatasetCalls, 0);
    assert.equal(noHistDiag.telemetry?.webResearchCalls, 0);
  }
  console.log('  ✓ Pass\n');

  // 9. Grounding & evidence ownership: wrong owner candidate must never appear in diagram
  console.log('9. Evidence ownership isolation...');
  const foreignUserHistory: HistoryGateResult = {
    ...eligibleHistory,
    submissions: [
      {
        ...eligibleHistory.submissions[1]!,
        userId: 'other_user_secret',
        problem: {
          ...eligibleHistory.submissions[1]!.problem,
          title: 'Secret Other User Problem',
          slug: 'secret-other-user-problem',
        },
      },
    ],
  };
  const ownerDiag = await generateDiagnosisV2({
    userId: studentId,
    userQuery: 'Why did my Container With Most Water attempt fail?',
    allowLlm: false,
    preloadedHistoryGate: foreignUserHistory,
    pageRankOverride: async () => [],
    externalRetrieverOverride: async () => [],
  });
  assert.equal(ownerDiag.kind, 'dynamic_query');
  if (ownerDiag.kind === 'dynamic_query') {
    assert(!ownerDiag.explanation.includes('Secret Other User Problem'), 'Foreign submission leaked');
  }
  console.log('  ✓ Pass\n');

  // 10. Locked deterministic Mermaid survives answer-verifier & sanitizes safely
  console.log('10. Answer verifier preserves locked diagram & strips duplicates/unsafe syntax...');
  const lockedMmd = 'flowchart TD\n  vf_1["Verified: Demo"] --> ext_1["External Not Attempted: 3Sum"]';
  const qSimple = interpretDeterministically('What should I practice next?', null, { hasCode: false });
  const verified = await verifyAndSelfCorrectAnswer(
    qSimple,
    {
      title: 'Recommendations',
      explanation: attachMermaidOnce('Here is your plan with https://unverified-example.invalid/bad', lockedMmd),
      tasksAnswered: ['practice_planning'],
      keyConcepts: ['Two Pointers'],
      confidence: 90,
    },
    [],
    [],
    2,
    { allowLlmCorrection: false, lockedDiagramMermaid: lockedMmd }
  );
  const mermaidMatches = verified.finalExplanation.explanation.match(/```mermaid/gi) || [];
  assert.equal(mermaidMatches.length, 1, 'Must keep exactly one locked Mermaid block');
  assert(verified.finalExplanation.explanation.includes('Verified: Demo'));

  // Label escaping & sanitization & streaming unclosed fence check
  assert(!/["<>|{}\[\]#;%]/.test(escapeMermaidLabel('Test "x" <script> [a|b] {c}; #1%')));
  assert.equal(stripMermaidBlocks('A\n```mermaid\nflowchart TD\n  X --> Y\n```\nB'), 'A\n\nB');
  const streamingBlocks = parseMarkdownBlocks('Prose\n```mermaid\nflowchart TD\n  A -->');
  assert.equal(streamingBlocks[1]?.type, 'mermaid');
  if (streamingBlocks[1]?.type === 'mermaid') assert.equal(streamingBlocks[1].closed, false);
  const sanitized = sanitizeMermaidSource('%%{init:{"securityLevel":"loose"}}%%\nflowchart TD\n  A["<img onerror=alert(1)>Safe"]\n  click A "https://evil.com"');
  assert(!sanitized.code.includes('securityLevel'));
  assert(!sanitized.code.includes('click'));
  assert(!sanitized.code.includes('<img'));
  const mathSafe = sanitizeMermaidSource('flowchart TD\n  A{"left <= right?"} --> B["Next"]');
  assert(mathSafe.code.includes('left <= right?') && mathSafe.code.includes('--> B'), 'Math <= must not be stripped as an HTML tag');
  const nestedSafe = sanitizeMermaidSource('flowchart TD\n  A["<<script>script>alert(1)</script>Safe"]');
  assert(!nestedSafe.code.toLowerCase().includes('<script'), 'Nested HTML tag bypass must be stripped');
  assert.equal(sanitizeRenderedMermaidSvg('<svg><script>x</script><a href="https://evil.com"><text>Ok</text></a></svg>')?.includes('<script'), false);
  console.log('  ✓ Pass\n');

  // Optionally persist actual generated payloads for Playwright browser rendering checks
  const dumpPath = process.env.DUMP_DIAGNOSIS_JSON;
  if (dumpPath) {
    fs.mkdirSync(path.dirname(dumpPath), { recursive: true });
    fs.writeFileSync(
      dumpPath,
      JSON.stringify({ recDiag, roadmapDiag, failDiag, algoDiag, depDiag }, null, 2)
    );
  }

  console.log('🎉 ALL 10 AUTOMATIC MERMAID GENERATION REGRESSION TESTS PASSED!');
}

run().catch((err) => {
  console.error('❌ Regression suite failed:', err);
  process.exit(1);
});
