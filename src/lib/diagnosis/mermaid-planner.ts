/**
 * src/lib/diagnosis/mermaid-planner.ts
 *
 * Context-aware, deterministic Mermaid diagram planner for Diagnosis Chat.
 * Uses the existing DiagnosisDecision and validated evidence bundle to decide
 * whether a diagram adds clarity — without relying on explicit "diagram" keywords
 * and without making extra LLM calls when structured evidence suffices.
 *
 * Grounding rules:
 * - Never invents submission history, failing test cases, execution traces, or problems.
 * - Explicitly separates [Verified Fact], [Hypothesis], [Graph Signal], and
 *   [External - Not Attempted] nodes with both text prefixes and dark-theme safe styles.
 * - Preserves non-answer gates (no_history, insufficient_evidence, clarify, db_error).
 */

import type { DiagnosisDecision } from './decision-engine';
import type { StudentProblemSummary } from './history-gate';
import type { HistoricalEvidenceItem } from '@/types/diagnosis-v2';
import type { WeaknessScore } from '@/lib/graph/pagerank';
import type { StructuredDiagram } from '@/types/diagnosis-graph';
import { DynamicGraphGenerator } from './graph-generator';
import { interpretDeterministically } from './query-interpreter';

export type DiagnosisDiagramKind =
  | 'none'
  | 'personalised_recommendations'
  | 'learning_roadmap'
  | 'failure_reasoning'
  | 'algorithm_explanation'
  | 'concept_dependencies'
  | 'multi_step_strategy'
  | 'external_research'
  | 'architecture';

export interface ExternalDiagramCandidate {
  problemTitle: string;
  difficulty: string;
  topics: string[];
  companies: string[];
}

export interface MermaidPlannerInput {
  userQuery: string;
  decision: DiagnosisDecision;
  problemSummaries?: StudentProblemSummary[];
  historicalEvidence?: HistoricalEvidenceItem[];
  weaknessScores?: WeaknessScore[];
  externalEvidence?: ExternalDiagramCandidate[];
  fallbackDiagram?: StructuredDiagram | null;
}

export interface PlannedDiagnosisDiagram {
  shouldInclude: boolean;
  kind: DiagnosisDiagramKind;
  title?: string;
  reason: string;
  mermaid?: string;
  /**
   * When true, the diagram is synthesized directly from validated structured
   * facts/evidence or canonical algorithm steps and MUST be preserved over any
   * LLM-authored Mermaid block.
   */
  isEvidenceGrounded: boolean;
}

const MERMAID_CLASS_DEFS = [
  '  classDef verified fill:#122419,stroke:#22c55e,stroke-width:1.5px,color:#dcfce7',
  '  classDef hypothesis fill:#241d11,stroke:#f59e0b,stroke-width:1.5px,color:#fef3c7',
  '  classDef external fill:#111f2b,stroke:#38bdf8,stroke-width:1.5px,color:#e0f2fe',
  '  classDef concept fill:#1b1b22,stroke:#71717a,stroke-width:1.25px,color:#f4f4f5',
  '  classDef accent fill:#281716,stroke:#ff5f52,stroke-width:1.5px,color:#fee2e2',
];

/**
 * Strips Mermaid syntax breakers, HTML tags, quotes, pipes, braces, and newlines
 * so every emitted label is valid under strict Mermaid parsing with htmlLabels: false.
 */
export function escapeMermaidLabel(raw: string, maxLen: number = 76): string {
  const cleaned = (raw || '')
    .replace(/\r?\n/g, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&/g, 'and')
    .replace(/["'`[\](){}|<>#;%\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return 'Item';
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 3).trimEnd()}...`;
}

export function stripMermaidBlocks(markdown: string): string {
  if (!markdown) return '';
  return markdown
    .replace(/```mermaid[\s\S]*?```/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function attachMermaidOnce(markdown: string, diagramMermaid?: string): string {
  const base = (markdown || '').trim();
  const cleaned = (diagramMermaid || '').trim();
  if (!cleaned) return base;
  if (/```mermaid\b/i.test(base)) return base;
  return base ? `${base}\n\n\`\`\`mermaid\n${cleaned}\n\`\`\`` : `\`\`\`mermaid\n${cleaned}\n\`\`\``;
}

function appendClasses(lines: string[], assignments: Array<{ ids: string[]; className: string }>): void {
  const active = assignments.filter((a) => a.ids.length > 0);
  if (active.length === 0) return;
  lines.push(...MERMAID_CLASS_DEFS);
  for (const a of active) {
    lines.push(`  class ${a.ids.join(',')} ${a.className}`);
  }
}

function buildRecommendationsDiagram(input: MermaidPlannerInput): PlannedDiagnosisDiagram {
  const problemSummaries = input.problemSummaries || [];
  const weaknessScores = input.weaknessScores || [];
  const externalEvidence = input.externalEvidence || [];
  const unresolved = problemSummaries.filter((p) => !p.hasAccepted).slice(0, 3);
  const accepted = problemSummaries.filter((p) => p.hasAccepted).slice(0, 2);

  const lines: string[] = ['flowchart TD'];
  const verifiedIds: string[] = [];
  const signalIds: string[] = [];
  const externalIds: string[] = [];
  const conceptIds: string[] = [];

  lines.push('  subgraph verified["Verified History"]');
  lines.push('    direction TB');
  if (unresolved.length > 0) {
    unresolved.forEach((p, idx) => {
      const id = `vf_u${idx + 1}`;
      verifiedIds.push(id);
      const label = escapeMermaidLabel(
        `Verified: ${p.title.replace(/^\d+\.\s*/, '')} - ${p.effectiveStatus}, ${p.attemptCount} ${p.attemptCount === 1 ? 'try' : 'tries'}`
      );
      lines.push(`    ${id}["${label}"]`);
    });
  } else if (accepted.length > 0) {
    accepted.forEach((p, idx) => {
      const id = `vf_a${idx + 1}`;
      verifiedIds.push(id);
      const label = escapeMermaidLabel(
        `Verified: ${p.title.replace(/^\d+\.\s*/, '')} - Accepted`
      );
      lines.push(`    ${id}["${label}"]`);
    });
  } else {
    verifiedIds.push('vf_sum');
    lines.push(
      `    vf_sum["${escapeMermaidLabel(`Verified: ${problemSummaries.length} attempted problems`)}"]`
    );
  }
  lines.push('  end');

  const topTopics = Array.from(
    new Set(
      (unresolved.length > 0 ? unresolved : problemSummaries)
        .flatMap((p) => p.topics)
        .filter(Boolean)
    )
  ).slice(0, 2);

  lines.push('  subgraph signals["Signals and Focus Areas"]');
  lines.push('    direction TB');
  if (weaknessScores.length > 0 && input.decision.shouldUseFailureGraph) {
    const w = weaknessScores[0]!;
    signalIds.push('sig_w1');
    lines.push(
      `    sig_w1["${escapeMermaidLabel(`Graph Signal: ${w.name} freq ${w.frequency}`)}"]`
    );
  }
  if (topTopics.length > 0) {
    topTopics.forEach((t, idx) => {
      const id = `sig_t${idx + 1}`;
      signalIds.push(id);
      lines.push(`    ${id}["${escapeMermaidLabel(`Focus Topic: ${t}`)}"]`);
    });
  }
  if (signalIds.length === 0) {
    const fallbackTopic =
      input.decision.requestedConcept !== 'General'
        ? input.decision.requestedConcept
        : 'Core Invariants';
    signalIds.push('sig_t1');
    lines.push(`    sig_t1["${escapeMermaidLabel(`Focus Topic: ${fallbackTopic}`)}"]`);
  }
  lines.push('  end');

  lines.push('  subgraph recs["Recommended External - Not Attempted"]');
  lines.push('    direction TB');
  if (externalEvidence.length > 0) {
    externalEvidence.slice(0, 3).forEach((ext, idx) => {
      const id = `ext_r${idx + 1}`;
      externalIds.push(id);
      const topicHint = ext.topics[0] ? `, ${ext.topics[0]}` : '';
      const label = escapeMermaidLabel(
        `External: ${ext.problemTitle} - ${ext.difficulty}${topicHint}`
      );
      lines.push(`    ${id}["${label}"]`);
    });
  } else {
    conceptIds.push('next_retry');
    const retryTarget =
      unresolved.length > 0
        ? `Next Step: Retry ${unresolved[0]!.title.replace(/^\d+\.\s*/, '')}`
        : 'Next Step: Practice targeted Medium variant';
    lines.push(`    next_retry["${escapeMermaidLabel(retryTarget)}"]`);
  }
  lines.push('  end');

  // Chain vertically so diagrams stay compact and legible on mobile & split-pane desktop
  for (let i = 1; i < verifiedIds.length; i++) {
    lines.push(`  ${verifiedIds[i - 1]} --> ${verifiedIds[i]}`);
  }
  lines.push(`  ${verifiedIds[verifiedIds.length - 1]} --> ${signalIds[0]}`);
  for (let i = 1; i < signalIds.length; i++) {
    lines.push(`  ${signalIds[i - 1]} --> ${signalIds[i]}`);
  }
  const targetRecIds = externalIds.length > 0 ? externalIds : conceptIds;
  const lastSignal = signalIds[signalIds.length - 1]!;
  lines.push(`  ${lastSignal} -->|Recommend| ${targetRecIds[0]}`);
  for (let i = 1; i < targetRecIds.length; i++) {
    lines.push(`  ${targetRecIds[i - 1]} --> ${targetRecIds[i]}`);
  }

  appendClasses(lines, [
    { ids: verifiedIds, className: 'verified' },
    { ids: signalIds, className: 'hypothesis' },
    { ids: externalIds, className: 'external' },
    { ids: conceptIds, className: 'accent' },
  ]);

  return {
    shouldInclude: true,
    kind: 'personalised_recommendations',
    title: 'Personalised Practice Path',
    reason: 'Connects verified attempts and weakness signals to external recommendations.',
    mermaid: lines.join('\n'),
    isEvidenceGrounded: true,
  };
}

function difficultyRank(diff: string): number {
  const d = (diff || '').toLowerCase();
  if (d === 'easy') return 0;
  if (d === 'medium') return 1;
  if (d === 'hard') return 2;
  return 1;
}

function buildLearningRoadmapDiagram(input: MermaidPlannerInput): PlannedDiagnosisDiagram {
  const problemSummaries = input.problemSummaries || [];
  const externalEvidence = [...(input.externalEvidence || [])]
    .sort((a, b) => difficultyRank(a.difficulty) - difficultyRank(b.difficulty))
    .slice(0, 3);
  const unresolved = problemSummaries.filter((p) => !p.hasAccepted).slice(0, 2);
  const topic =
    input.decision.requestedConcept !== 'General'
      ? input.decision.requestedConcept
      : unresolved[0]?.topics[0] || 'Core DSA';

  const lines: string[] = ['flowchart TD'];
  const verifiedIds: string[] = [];
  const conceptIds: string[] = [];
  const externalIds: string[] = [];
  const accentIds: string[] = [];

  if (input.decision.requiresPersonalEvidence && unresolved.length > 0) {
    lines.push('  subgraph baseline["Step 1 - Verified Baseline"]');
    unresolved.forEach((p, idx) => {
      const id = `vf_b${idx + 1}`;
      verifiedIds.push(id);
      lines.push(
        `    ${id}["${escapeMermaidLabel(`Verified: Resolve ${p.title.replace(/^\d+\.\s*/, '')} - ${p.effectiveStatus}`)}"]`
      );
    });
    lines.push('  end');
  } else {
    conceptIds.push('rm_start');
    lines.push(
      `  rm_start["${escapeMermaidLabel(`Step 1: Fundamentals of ${topic}`)}"]`
    );
  }

  conceptIds.push('rm_inv', 'rm_pattern');
  lines.push(`  rm_inv["${escapeMermaidLabel(`Step 2: Core Invariant and Complexity for ${topic}`)}"]`);
  lines.push(`  rm_pattern["${escapeMermaidLabel(`Step 3: Trace Small Examples and Boundary Cases`)}"]`);

  const startNode = verifiedIds[0] || 'rm_start';
  if (verifiedIds.length > 1) {
    lines.push(`  ${verifiedIds[1]} --> rm_inv`);
  }
  lines.push(`  ${startNode} --> rm_inv`);
  lines.push(`  rm_inv --> rm_pattern`);

  let tailId = 'rm_pattern';
  if (externalEvidence.length > 0) {
    lines.push('  subgraph practice["Step 4 - External Practice - Not Attempted"]');
    externalEvidence.forEach((ext, idx) => {
      const id = `ext_p${idx + 1}`;
      externalIds.push(id);
      lines.push(
        `    ${id}["${escapeMermaidLabel(`External: ${ext.problemTitle} - ${ext.difficulty}`)}"]`
      );
    });
    lines.push('  end');
    lines.push(`  rm_pattern --> ${externalIds[0]}`);
    for (let i = 1; i < externalIds.length; i++) {
      lines.push(`  ${externalIds[i - 1]} --> ${externalIds[i]}`);
    }
    tailId = externalIds[externalIds.length - 1]!;
  }

  accentIds.push('rm_reflect');
  lines.push(`  rm_reflect["${escapeMermaidLabel('Final Step: Re-test Edge Cases and Review Complexity')}"]`);
  lines.push(`  ${tailId} --> rm_reflect`);

  appendClasses(lines, [
    { ids: verifiedIds, className: 'verified' },
    { ids: conceptIds, className: 'concept' },
    { ids: externalIds, className: 'external' },
    { ids: accentIds, className: 'accent' },
  ]);

  return {
    shouldInclude: true,
    kind: 'learning_roadmap',
    title: `${topic} Learning Roadmap`,
    reason: 'Ordered study progression separating baseline facts from recommended external practice.',
    mermaid: lines.join('\n'),
    isEvidenceGrounded: true,
  };
}

function buildFailureReasoningDiagram(input: MermaidPlannerInput): PlannedDiagnosisDiagram | null {
  const historical = input.historicalEvidence || [];
  const weaknessScores = input.weaknessScores || [];

  if (historical.length === 0 && weaknessScores.length === 0) {
    return null;
  }

  const lines: string[] = ['flowchart TD'];
  const verifiedIds: string[] = [];
  const hypIds: string[] = [];
  const accentIds: string[] = [];

  if (historical.length > 0) {
    lines.push('  subgraph facts["Verified Submissions"]');
    historical.slice(0, 3).forEach((h, idx) => {
      const id = `vf_f${idx + 1}`;
      verifiedIds.push(id);
      const label = escapeMermaidLabel(
        `Verified: ${h.problemTitle.replace(/^\d+\.\s*/, '')} - ${h.status}`
      );
      lines.push(`    ${id}["${label}"]`);
    });
    lines.push('  end');
  }

  const uniqueCauses = Array.from(
    new Set(
      historical
        .filter((h) => h.status !== 'Accepted')
        .map((h) => h.rootCauseOrPattern)
        .filter(Boolean)
    )
  ).slice(0, 2);

  lines.push('  subgraph hyp["Diagnostic Hypotheses - Not Confirmed Trace"]');
  uniqueCauses.forEach((cause, idx) => {
    const id = `hyp_c${idx + 1}`;
    hypIds.push(id);
    lines.push(`    ${id}["${escapeMermaidLabel(`Hypothesis: ${cause}`)}"]`);
  });

  if (weaknessScores.length > 0 && input.decision.shouldUseFailureGraph) {
    const w = weaknessScores[0]!;
    hypIds.push('hyp_g1');
    lines.push(
      `    hyp_g1["${escapeMermaidLabel(`Graph Signal: ${w.name} freq ${w.frequency}`)}"]`
    );
  }
  if (hypIds.length === 0) {
    hypIds.push('hyp_rev');
    lines.push(`    hyp_rev["${escapeMermaidLabel('Observation: Retrieved attempts are Accepted')}"]`);
  }
  lines.push('  end');

  accentIds.push('ver_check');
  const checkText =
    uniqueCauses.length > 0
      ? 'Verify on actual code with small boundary inputs'
      : 'Review time and space complexity for next variant';
  lines.push(`  ver_check["${escapeMermaidLabel(checkText)}"]`);

  const primaryHyp = hypIds[0]!;
  for (const vid of verifiedIds) {
    lines.push(`  ${vid} --> ${primaryHyp}`);
  }
  for (const hid of hypIds) {
    lines.push(`  ${hid} --> ver_check`);
  }

  appendClasses(lines, [
    { ids: verifiedIds, className: 'verified' },
    { ids: hypIds, className: 'hypothesis' },
    { ids: accentIds, className: 'accent' },
  ]);

  return {
    shouldInclude: true,
    kind: 'failure_reasoning',
    title: 'Failure Reasoning Map',
    reason: 'Separates verified submission statuses from inferred diagnostic hypotheses.',
    mermaid: lines.join('\n'),
    isEvidenceGrounded: true,
  };
}

function buildAlgorithmExplanationDiagram(concept: string, queryLower: string): PlannedDiagnosisDiagram | null {
  const c = concept.toLowerCase();

  let title = `${concept} Execution Flow`;
  let body: string[] | null = null;

  if (c.includes('binary search')) {
    title = 'Binary Search Execution Flow';
    body = [
      'flowchart TD',
      '  alg_init["Init left = 0, right = n - 1"]',
      '  alg_cond{"left <= right?"}',
      '  alg_mid["Compute mid = left + floor of distance / 2"]',
      '  alg_cmp{"Compare nums mid vs target"}',
      '  alg_hit["Return mid"]',
      '  alg_r["Set left = mid + 1"]',
      '  alg_l["Set right = mid - 1"]',
      '  alg_miss["Return -1"]',
      '  alg_init --> alg_cond',
      '  alg_cond -->|Yes| alg_mid',
      '  alg_cond -->|No| alg_miss',
      '  alg_mid --> alg_cmp',
      '  alg_cmp -->|Equal| alg_hit',
      '  alg_cmp -->|Too small| alg_r',
      '  alg_cmp -->|Too large| alg_l',
      '  alg_r --> alg_cond',
      '  alg_l --> alg_cond',
    ];
  } else if (c.includes('sliding window')) {
    title = 'Sliding Window Execution Flow';
    body = [
      'flowchart TD',
      '  alg_init["Init left = 0, right = 0, state"]',
      '  alg_exp["Expand right and update window state"]',
      '  alg_inv{"Window invariant valid?"}',
      '  alg_shr["Shrink left and update state"]',
      '  alg_ans["Update best answer"]',
      '  alg_more{"More elements?"}',
      '  alg_done["Return best result"]',
      '  alg_init --> alg_exp',
      '  alg_exp --> alg_inv',
      '  alg_inv -->|No| alg_shr',
      '  alg_shr --> alg_inv',
      '  alg_inv -->|Yes| alg_ans',
      '  alg_ans --> alg_more',
      '  alg_more -->|Yes| alg_exp',
      '  alg_more -->|No| alg_done',
    ];
  } else if (c.includes('two pointer')) {
    title = 'Two Pointers Convergence Flow';
    body = [
      'flowchart TD',
      '  alg_init["Init left = 0, right = n - 1"]',
      '  alg_cond{"left < right?"}',
      '  alg_eval["Evaluate pair or invariant"]',
      '  alg_found["Return valid pair or update answer"]',
      '  alg_inc["Move left forward"]',
      '  alg_dec["Move right backward"]',
      '  alg_done["Return result"]',
      '  alg_init --> alg_cond',
      '  alg_cond -->|Yes| alg_eval',
      '  alg_cond -->|No| alg_done',
      '  alg_eval -->|Target met| alg_found',
      '  alg_eval -->|Need larger| alg_inc',
      '  alg_eval -->|Need smaller| alg_dec',
      '  alg_inc --> alg_cond',
      '  alg_dec --> alg_cond',
    ];
  } else if (c.includes('monotonic stack')) {
    title = 'Monotonic Stack Flow';
    body = [
      'flowchart TD',
      '  alg_init["Init empty stack and result array"]',
      '  alg_loop["For each index i in sequence"]',
      '  alg_chk{"Stack non-empty and top breaks order?"}',
      '  alg_pop["Pop top and resolve its answer using i"]',
      '  alg_push["Push index i onto stack"]',
      '  alg_done["Return resolved results"]',
      '  alg_init --> alg_loop',
      '  alg_loop --> alg_chk',
      '  alg_chk -->|Yes| alg_pop',
      '  alg_pop --> alg_chk',
      '  alg_chk -->|No| alg_push',
      '  alg_push -->|Next i| alg_loop',
      '  alg_push -->|End| alg_done',
    ];
  } else if (c.includes('dynamic programming')) {
    title = 'Dynamic Programming Decision Flow';
    body = [
      'flowchart TD',
      '  alg_state["Define minimal state dp and goal"]',
      '  alg_base["Initialize verified base cases"]',
      '  alg_cache{"Subproblem already computed?"}',
      '  alg_reuse["Reuse cached state value"]',
      '  alg_trans["Apply recurrence transition"]',
      '  alg_store["Store result and advance"]',
      '  alg_done["Return final dp answer"]',
      '  alg_state --> alg_base',
      '  alg_base --> alg_cache',
      '  alg_cache -->|Yes| alg_reuse',
      '  alg_cache -->|No| alg_trans',
      '  alg_trans --> alg_store',
      '  alg_reuse --> alg_done',
      '  alg_store --> alg_done',
    ];
  } else if (c.includes('graph') || queryLower.includes('bfs') || queryLower.includes('dfs')) {
    const isDfs = queryLower.includes('dfs') || queryLower.includes('depth first');
    title = isDfs ? 'Depth-First Search (DFS) Flow' : 'Breadth-First Search (BFS) Flow';
    body = isDfs
      ? [
          'flowchart TD',
          '  alg_start["Start at source node and mark visited"]',
          '  alg_push["Enter node via recursion or stack"]',
          '  alg_nbr{"Unvisited neighbor exists?"}',
          '  alg_mark["Mark visited and recurse or push"]',
          '  alg_back["Backtrack to parent frame"]',
          '  alg_done["Traversal complete"]',
          '  alg_start --> alg_push',
          '  alg_push --> alg_nbr',
          '  alg_nbr -->|Yes| alg_mark',
          '  alg_mark --> alg_push',
          '  alg_nbr -->|No| alg_back',
          '  alg_back --> alg_done',
        ]
      : [
          'flowchart TD',
          '  alg_start["Enqueue source and mark visited"]',
          '  alg_empty{"Queue empty?"}',
          '  alg_deq["Dequeue front node"]',
          '  alg_adj["Inspect neighbors"]',
          '  alg_vis{"Already visited?"}',
          '  alg_enq["Mark visited and enqueue"]',
          '  alg_done["Traversal complete"]',
          '  alg_start --> alg_empty',
          '  alg_empty -->|No| alg_deq',
          '  alg_empty -->|Yes| alg_done',
          '  alg_deq --> alg_adj',
          '  alg_adj --> alg_vis',
          '  alg_vis -->|No| alg_enq',
          '  alg_vis -->|Yes| alg_empty',
          '  alg_enq --> alg_empty',
        ];
  } else if (c.includes('tree')) {
    title = 'Tree Traversal Pattern';
    body = [
      'flowchart TD',
      '  alg_root["Start at root node"]',
      '  alg_null{"Node is null?"}',
      '  alg_base["Return base value"]',
      '  alg_sub["Traverse left and right subtrees"]',
      '  alg_comb["Combine child results at current node"]',
      '  alg_done["Return subtree answer"]',
      '  alg_root --> alg_null',
      '  alg_null -->|Yes| alg_base',
      '  alg_null -->|No| alg_sub',
      '  alg_sub --> alg_comb',
      '  alg_comb --> alg_done',
    ];
  } else if (c.includes('backtracking')) {
    title = 'Backtracking Search Flow';
    body = [
      'flowchart TD',
      '  alg_chk{"Valid complete solution?"}',
      '  alg_save["Record solution"]',
      '  alg_choose["Choose next candidate"]',
      '  alg_explore["Explore recursively"]',
      '  alg_undo["Undo choice and prune invalid branch"]',
      '  alg_done["Return collected solutions"]',
      '  alg_chk -->|Yes| alg_save',
      '  alg_chk -->|No| alg_choose',
      '  alg_choose --> alg_explore',
      '  alg_explore --> alg_chk',
      '  alg_explore --> alg_undo',
      '  alg_save --> alg_done',
      '  alg_undo --> alg_done',
    ];
  }

  if (!body) return null;

  return {
    shouldInclude: true,
    kind: 'algorithm_explanation',
    title,
    reason: `Canonical execution flow for ${concept}.`,
    mermaid: body.join('\n'),
    isEvidenceGrounded: true,
  };
}

function buildConceptDependencyDiagram(concept: string): PlannedDiagnosisDiagram {
  const c = concept.toLowerCase();
  let title = `${concept} Prerequisites`;
  let nodes: Array<{ id: string; label: string }> = [];
  let edges: Array<[string, string]> = [];

  if (c.includes('dynamic programming') || c === 'dp') {
    title = 'Dynamic Programming Prerequisites';
    nodes = [
      { id: 'dep_root', label: 'Dynamic Programming' },
      { id: 'dep_1', label: 'Recursion and Call Stack' },
      { id: 'dep_2', label: 'Hash Map or Array State' },
      { id: 'dep_3', label: 'Overlapping Subproblems' },
      { id: 'dep_4', label: 'Memoization and Tabulation' },
      { id: 'dep_5', label: 'State Transition and Base Cases' },
    ];
    edges = [
      ['dep_1', 'dep_3'],
      ['dep_2', 'dep_4'],
      ['dep_3', 'dep_4'],
      ['dep_4', 'dep_5'],
      ['dep_5', 'dep_root'],
    ];
  } else if (c.includes('binary search')) {
    title = 'Binary Search Prerequisites';
    nodes = [
      { id: 'dep_root', label: 'Binary Search' },
      { id: 'dep_1', label: 'Sorted Arrays and Indexing' },
      { id: 'dep_2', label: 'Monotonic Predicate' },
      { id: 'dep_3', label: 'Interval Bounds and Midpoint' },
    ];
    edges = [
      ['dep_1', 'dep_3'],
      ['dep_2', 'dep_3'],
      ['dep_3', 'dep_root'],
    ];
  } else if (c.includes('sliding window') || c.includes('two pointer')) {
    title = `${concept} Prerequisites`;
    nodes = [
      { id: 'dep_root', label: concept },
      { id: 'dep_1', label: 'Array Indexing and Pointers' },
      { id: 'dep_2', label: 'Prefix Sum or Hash Frequency' },
      { id: 'dep_3', label: 'Monotonic Window Invariant' },
    ];
    edges = [
      ['dep_1', 'dep_3'],
      ['dep_2', 'dep_3'],
      ['dep_3', 'dep_root'],
    ];
  } else if (c.includes('graph')) {
    title = 'Graph Traversal Prerequisites';
    nodes = [
      { id: 'dep_root', label: 'Graph Traversal' },
      { id: 'dep_1', label: 'Adjacency List Representation' },
      { id: 'dep_2', label: 'Queue for BFS and Stack for DFS' },
      { id: 'dep_3', label: 'Visited Set for Cycle Safety' },
    ];
    edges = [
      ['dep_1', 'dep_3'],
      ['dep_2', 'dep_3'],
      ['dep_3', 'dep_root'],
    ];
  } else {
    nodes = [
      { id: 'dep_root', label: concept !== 'General' ? concept : 'Target Topic' },
      { id: 'dep_1', label: 'Time and Space Complexity' },
      { id: 'dep_2', label: 'Core Data Structures' },
      { id: 'dep_3', label: 'Loop Invariant and Edge Cases' },
    ];
    edges = [
      ['dep_1', 'dep_3'],
      ['dep_2', 'dep_3'],
      ['dep_3', 'dep_root'],
    ];
  }

  const lines = ['flowchart TD'];
  for (const n of nodes) {
    lines.push(`  ${n.id}["${escapeMermaidLabel(n.label)}"]`);
  }
  for (const [src, dst] of edges) {
    lines.push(`  ${src} --> ${dst}`);
  }
  appendClasses(lines, [
    { ids: nodes.slice(1).map((n) => n.id), className: 'concept' },
    { ids: ['dep_root'], className: 'accent' },
  ]);

  return {
    shouldInclude: true,
    kind: 'concept_dependencies',
    title,
    reason: 'Concept prerequisite and dependency hierarchy.',
    mermaid: lines.join('\n'),
    isEvidenceGrounded: true,
  };
}

function buildMultiStepStrategyDiagram(topic: string, externalEvidence: ExternalDiagramCandidate[]): PlannedDiagnosisDiagram {
  const safeTopic = escapeMermaidLabel(topic !== 'General' ? topic : 'Problem');
  const lines: string[] = [
    'flowchart TD',
    `  st_1["${escapeMermaidLabel(`1. Clarify constraints for ${safeTopic}`)}"]`,
    `  st_2["${escapeMermaidLabel('2. Select matching data structure or invariant')}"]`,
    `  st_3["${escapeMermaidLabel('3. Dry-run empty, single, and boundary cases')}"]`,
    `  st_4["${escapeMermaidLabel('4. Verify time and space complexity')}"]`,
    '  st_1 --> st_2',
    '  st_2 --> st_3',
    '  st_3 --> st_4',
  ];

  const externalIds: string[] = [];
  if (externalEvidence.length > 0) {
    lines.push('  subgraph ext["External Practice References - Not Attempted"]');
    externalEvidence.slice(0, 2).forEach((ext, idx) => {
      const id = `ext_s${idx + 1}`;
      externalIds.push(id);
      lines.push(
        `    ${id}["${escapeMermaidLabel(`External: ${ext.problemTitle} - ${ext.difficulty}`)}"]`
      );
    });
    lines.push('  end');
    for (const eid of externalIds) {
      lines.push(`  st_4 --> ${eid}`);
    }
  }

  appendClasses(lines, [
    { ids: ['st_1', 'st_2', 'st_3', 'st_4'], className: 'concept' },
    { ids: externalIds, className: 'external' },
  ]);

  return {
    shouldInclude: true,
    kind: 'multi_step_strategy',
    title: `${safeTopic} Strategy Steps`,
    reason: 'Multi-step problem-solving workflow.',
    mermaid: lines.join('\n'),
    isEvidenceGrounded: true,
  };
}

function buildExternalResearchDiagram(
  input: MermaidPlannerInput
): PlannedDiagnosisDiagram | null {
  const ext = input.externalEvidence || [];
  if (ext.length === 0) return null;

  const heading = input.decision.companyFilter
    ? `${input.decision.companyFilter} ${input.decision.requestedConcept !== 'General' ? input.decision.requestedConcept : 'DSA'} Research`
    : `${input.decision.requestedConcept !== 'General' ? input.decision.requestedConcept : 'External'} Dataset Matches`;

  const lines: string[] = [
    'flowchart TD',
    `  q_root["${escapeMermaidLabel(heading)}"]`,
    '  subgraph ext["External Dataset - Not Attempted by Student"]',
  ];

  const extIds: string[] = [];
  ext.slice(0, 4).forEach((item, idx) => {
    const id = `ext_q${idx + 1}`;
    extIds.push(id);
    const topicLabel = item.topics[0] ? `, ${item.topics[0]}` : '';
    lines.push(
      `    ${id}["${escapeMermaidLabel(`External: ${item.problemTitle} - ${item.difficulty}${topicLabel}`)}"]`
    );
  });
  lines.push('  end');

  for (const eid of extIds) {
    lines.push(`  q_root --> ${eid}`);
  }

  appendClasses(lines, [
    { ids: ['q_root'], className: 'concept' },
    { ids: extIds, className: 'external' },
  ]);

  return {
    shouldInclude: true,
    kind: 'external_research',
    title: heading,
    reason: 'Maps external dataset matches while distinguishing them from personal attempts.',
    mermaid: lines.join('\n'),
    isEvidenceGrounded: true,
  };
}

function isSimpleNoDiagramQuestion(userQuery: string, decision: DiagnosisDecision): boolean {
  const q = (userQuery || '').trim().toLowerCase();
  const explicitDiagramAsk =
    /\b(diagram|flowchart|visuali[sz]e|visualization|mermaid|draw|chart|map|roadmap|curriculum|plan)\b/i.test(q);
  if (explicitDiagramAsk) return false;

  // Pure factual history/progress counts without recommendation intent
  if (
    !decision.isMixedIntent &&
    (decision.intent === 'PERSONAL_CODING_HISTORY' || decision.intent === 'LEARNING_PROGRESS')
  ) {
    return true;
  }

  // Pure complexity lookups (e.g. "What is the time complexity of binary search?")
  if (
    /\b(?:time|space)\s+complexity\s+of\b|\bbig\s*o\s+(?:of|notation)\b/i.test(q) &&
    !/\b(explain|walk\s+through|steps|how\s+does|compare|vs|versus|optimi[sz]e)\b/i.test(q)
  ) {
    return true;
  }

  // Short glossary / verdict / factual lookups
  if (
    /\bwhat\s+(?:does|is)\s+(?:a\s+|an\s+|the\s+)?(?:tle|wa|mle|re|ce|ac|time\s+limit(?:\s+exceeded)?|wrong\s+answer|runtime\s+error|memory\s+limit|compile\s+error|amortized(?:\s+time)?)\b/i.test(
      q
    ) &&
    !/\b(steps|how\s+to|debug|fix|dependency|prerequisite)\b/i.test(q)
  ) {
    return true;
  }

  // Short generic questions without a concrete DSA pattern, dependency, or strategy signal
  const wordCount = q.split(/\s+/).filter(Boolean).length;
  const hasStrategyOrConceptCue =
    /\b(explain|teach|how\s+does|how\s+to|approach|strategy|steps|prerequisite|dependencies|dependency|hierarchy|architecture|pipeline|compare|vs|versus|optimi[sz]e|debug|edge\s+cases?|bfs|dfs|traversal)\b/i.test(
      q
    );
  if (decision.requestedConcept === 'General' && wordCount <= 8 && !hasStrategyOrConceptCue) {
    return true;
  }

  return false;
}

/**
 * Context-aware Mermaid diagram planner backed by DiagnosisDecision and validated evidence.
 */
export function planAndBuildDiagnosisMermaid(input: MermaidPlannerInput): PlannedDiagnosisDiagram {
  const { userQuery, decision } = input;
  const q = (userQuery || '').toLowerCase();

  // 1. Strictly preserve non-answer gates (no_history, insufficient_evidence, clarify, db_error)
  if (decision.action !== 'answer') {
    return {
      shouldInclude: false,
      kind: 'none',
      reason: `Skipped for gate action: ${decision.action}`,
      isEvidenceGrounded: false,
    };
  }

  // 2. Learning roadmap / study plan (even without explicit diagram keywords)
  const isRoadmapQuery =
    /\b(study\s+plan|practice\s+plan|weekly\s+plan|roadmap|learning\s+path|step-by-step\s+plan|how\s+to\s+master|curriculum|progression)\b/i.test(
      q
    );
  if (isRoadmapQuery) {
    return buildLearningRoadmapDiagram(input);
  }

  // 3. Personalised practice recommendations (even without explicit diagram keywords)
  const wantsRecommendations =
    decision.intent === 'PERSONALISED_RECOMMENDATIONS' ||
    decision.secondaryIntents.includes('PERSONALISED_RECOMMENDATIONS');
  if (wantsRecommendations) {
    return buildRecommendationsDiagram(input);
  }

  // 4. Failure reasoning & recurring weaknesses (only when validated evidence/signals exist)
  if (
    decision.intent === 'PERSONAL_FAILURE_DIAGNOSIS' ||
    decision.intent === 'PERSONAL_WEAKNESSES'
  ) {
    const failureDiagram = buildFailureReasoningDiagram(input);
    if (failureDiagram) return failureDiagram;
    return {
      shouldInclude: false,
      kind: 'none',
      reason: 'No verified personal evidence or weakness signals available for failure diagram.',
      isEvidenceGrounded: false,
    };
  }

  // 5. Concept dependencies / prerequisite trees (before simple-question check so
  // "What prerequisites do I need before X?" is never dropped by personal pronoun fallback)
  if (
    /\b(prerequisite|prerequisites|dependency|dependencies|hierarchy|taxonomy|foundation|depends\s+on|learn\s+before|building\s+blocks)\b/i.test(
      q
    )
  ) {
    const depTopic =
      decision.requestedConcept !== 'General'
        ? decision.requestedConcept
        : interpretDeterministically(userQuery, null, { hasCode: false }).mainTopic;
    return buildConceptDependencyDiagram(depTopic);
  }

  // 6. Architecture / data flow diagrams
  if (/\b(architecture|system\s+design|component|data\s+flow|pipeline|microservice)\b/i.test(q)) {
    const interpreted = interpretDeterministically(userQuery, null, { hasCode: false });
    interpreted.mainTopic =
      decision.requestedConcept !== 'General' ? decision.requestedConcept : interpreted.mainTopic;
    const arch =
      input.fallbackDiagram?.diagramType === 'architecture_graph'
        ? input.fallbackDiagram
        : DynamicGraphGenerator.generateArchitectureGraph(interpreted.mainTopic, userQuery, []);
    if (arch?.mermaidFallback) {
      return {
        shouldInclude: true,
        kind: 'architecture',
        title: arch.title,
        reason: 'System architecture / data-flow explanation.',
        mermaid: arch.mermaidFallback,
        isEvidenceGrounded: true,
      };
    }
  }

  // 7. Skip simple factual, complexity-lookup, or pure history/progress counting questions
  if (isSimpleNoDiagramQuestion(userQuery, decision)) {
    return {
      shouldInclude: false,
      kind: 'none',
      reason: 'Concise factual/counting answer does not benefit from a diagram.',
      isEvidenceGrounded: false,
    };
  }

  // 8. External research matches (clearly marked external, not attempted)
  if (decision.intent === 'EXTERNAL_RESEARCH') {
    const researchDiagram = buildExternalResearchDiagram(input);
    if (researchDiagram) return researchDiagram;
  }

  // 9. Canonical algorithm explanation flowcharts
  if (decision.requestedConcept !== 'General') {
    const algoDiagram = buildAlgorithmExplanationDiagram(decision.requestedConcept, q);
    if (algoDiagram) return algoDiagram;
  }

  // 10. Multi-step problem-solving strategies
  const wantsStrategy =
    /\b(approach|strategy|how\s+to\s+solve|steps|walk\s+me\s+through|compare|vs|versus|optimi[sz]e|debug|edge\s+cases?)\b/i.test(
      q
    ) || decision.extractedTasks.length >= 2;
  if (wantsStrategy) {
    return buildMultiStepStrategyDiagram(
      decision.requestedConcept,
      input.externalEvidence || []
    );
  }

  // 11. Explicit diagram request fallback using existing graph generator
  const explicitDiagramAsk =
    /\b(diagram|flowchart|visuali[sz]e|visualization|mermaid|draw|chart)\b/i.test(q);
  if (explicitDiagramAsk && input.fallbackDiagram?.mermaidFallback) {
    return {
      shouldInclude: true,
      kind: 'algorithm_explanation',
      title: input.fallbackDiagram.title,
      reason: 'User explicitly requested a visual diagram.',
      mermaid: input.fallbackDiagram.mermaidFallback,
      isEvidenceGrounded: true,
    };
  }

  return {
    shouldInclude: false,
    kind: 'none',
    reason: 'No structural diagram warranted for this query.',
    isEvidenceGrounded: false,
  };
}
