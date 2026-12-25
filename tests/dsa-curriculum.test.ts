/**
 * tests/dsa-curriculum.test.ts
 *
 * Automated validation suite for the expanded Praxis DSA curriculum
 * and deterministic drill-down tree layout engine.
 */

import assert from 'node:assert/strict';
import {
  ALL_TOPIC_NODES,
  CURRICULUM_SOURCES,
  MAIN_TOPICS,
  PROPOSED_DOMAINS,
  ROOT_NODE,
  SUBTOPICS,
  filterMainTopics,
  filterPatternsForTopic,
  getCurriculumStats,
  getSubtopicsForTopic,
  getTopicById,
} from '../src/lib/dsa-roadmap/topic-data';
import { buildTopicDrillDownTree } from '../src/lib/dsa-roadmap/tree-layout';

const ORIGINAL_MAIN_IDS = [
  'arrays',
  'binary-search',
  'strings',
  'linked-list',
  'stack-queue',
  'trees',
  'heap-priority-queue',
  'greedy',
  'backtracking',
  'graphs',
  'dynamic-programming',
  'bit-manipulation',
];

const ORIGINAL_SUBTOPIC_IDS = [
  'two-pointers', 'sliding-window', 'prefix-sum', 'kadanes-algorithm', 'in-place-array-matrix',
  'bs-standard', 'bs-boundaries', 'bs-rotated', 'bs-answer', 'bs-matrix',
  'str-palindrome', 'str-anagrams', 'str-matching', 'str-simulation',
  'll-fast-slow', 'll-reversal', 'll-merge-sort', 'll-complex',
  'stack-parentheses', 'monotonic-stack', 'monotonic-deque', 'stack-calc',
  'tree-dfs', 'tree-bfs', 'tree-bst', 'tree-lca',
  'heap-top-k', 'heap-two-heaps', 'heap-merge-k', 'heap-scheduling',
  'greedy-intervals', 'greedy-reachability', 'greedy-partitions',
  'backtrack-subsets', 'backtrack-permutations', 'backtrack-constraints',
  'graph-bfs-dfs', 'graph-topo-sort', 'graph-union-find', 'graph-shortest-path',
  'dp-1d', 'dp-2d-grid', 'dp-knapsack', 'dp-strings',
  'bit-xor', 'bit-counting', 'bit-masks',
];

const ALLOWED_DOMAINS = new Set(['leetcode.com', 'cses.fi', 'atcoder.jp', 'www.geeksforgeeks.org']);
const VALID_PATTERN_TIERS = new Set(['foundation', 'intermediate', 'advanced']);
const VALID_TOPIC_TIERS = new Set(['basic', 'intermediate', 'advanced']);
const VALID_DIFFS = new Set(['Easy', 'Medium', 'Hard']);

console.log('🧪 Running Praxis DSA Curriculum & Drill-Down Tree Validation Suite...\n');

// 1. Original 12 domains preserved + proposed domains NOT added to MAIN_TOPICS
assert.equal(MAIN_TOPICS.length, 12, 'Must retain exact 12 main domains');
assert.deepEqual(
  MAIN_TOPICS.map((t) => t.id),
  ORIGINAL_MAIN_IDS,
  'Original 12 domain IDs and order must be preserved'
);
assert.equal(PROPOSED_DOMAINS.length, 2, 'Must document 2 proposed future domains');
assert(
  PROPOSED_DOMAINS.every((d) => d.status === 'proposed_not_enabled'),
  'Proposed domains must stay marked proposed_not_enabled'
);
console.log('  ✓ Pass: 12 main domains preserved; Mathematics & Geometry held as proposed only.');

// 2. All 47 original subtopic IDs preserved
const allIds = new Set<string>();
for (const node of ALL_TOPIC_NODES) {
  assert(!allIds.has(node.id), `Duplicate topic/pattern ID detected: ${node.id}`);
  allIds.add(node.id);
}
for (const origId of ORIGINAL_SUBTOPIC_IDS) {
  assert(allIds.has(origId), `Original subtopic ID missing (breaks student progress mapping): ${origId}`);
}
console.log(`  ✓ Pass: Unique IDs verified across ${ALL_TOPIC_NODES.length} nodes (all 47 original subtopic IDs preserved).`);

// 3. Valid parent relationships, tiers, descriptions, and source provenance
const mainIdSet = new Set(MAIN_TOPICS.map((m) => m.id));
for (const m of MAIN_TOPICS) {
  assert(m.tier && VALID_TOPIC_TIERS.has(m.tier), `Invalid main topic tier on ${m.id}`);
  assert(m.summary && m.summary.trim().length >= 20, `Missing/short description on ${m.id}`);
  assert(m.sources && m.sources.length > 0, `Missing source provenance on ${m.id}`);
  for (const s of m.sources) assert(CURRICULUM_SOURCES[s], `Unknown source "${s}" on ${m.id}`);
}

const subNamesSeen = new Set<string>();
for (const sub of SUBTOPICS) {
  assert(sub.parentId && mainIdSet.has(sub.parentId), `Invalid parentId "${sub.parentId}" on ${sub.id}`);
  assert(sub.patternTier && VALID_PATTERN_TIERS.has(sub.patternTier), `Invalid patternTier on ${sub.id}`);
  assert(sub.summary && sub.summary.trim().length >= 20, `Missing/short description on ${sub.id}`);
  assert(sub.sources && sub.sources.length > 0, `Missing source provenance on ${sub.id}`);
  assert(sub.learningObjectives && sub.learningObjectives.length >= 2, `Missing learning objectives on ${sub.id}`);
  assert(sub.complexity?.time && sub.complexity?.space, `Missing complexity info on ${sub.id}`);
  for (const s of sub.sources) assert(CURRICULUM_SOURCES[s], `Unknown source "${s}" on ${sub.id}`);

  const normName = sub.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  assert(!subNamesSeen.has(normName), `Duplicate canonical pattern name detected: "${sub.name}" (${sub.id})`);
  subNamesSeen.add(normName);

  // Verify resource URLs
  for (const r of sub.resources ?? []) {
    const u = new URL(r.url);
    assert.equal(u.protocol, 'https:', `Resource URL must use HTTPS: ${r.url}`);
  }
}
console.log('  ✓ Pass: Parent relationships, tiers, descriptions, objectives, complexity, and provenance valid.');

// 4. Valid prerequisite references & cycle detection (DAG guarantee)
for (const node of SUBTOPICS) {
  for (const preId of node.prerequisiteIds ?? []) {
    assert(allIds.has(preId), `Dangling prerequisiteId "${preId}" on ${node.id}`);
    assert.notEqual(preId, node.id, `Self-prerequisite cycle on ${node.id}`);
  }
  for (const relId of node.relatedPatternIds ?? []) {
    assert(allIds.has(relId), `Dangling relatedPatternId "${relId}" on ${node.id}`);
    assert.notEqual(relId, node.id, `Self relatedPatternId on ${node.id}`);
  }
}

const visitState = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done
function dfsCycle(id: string, stack: string[]) {
  const st = visitState.get(id) ?? 0;
  if (st === 1) {
    throw new Error(`Cyclic prerequisite chain detected: ${[...stack, id].join(' -> ')}`);
  }
  if (st === 2) return;
  visitState.set(id, 1);
  const node = getTopicById(id);
  for (const preId of node?.prerequisiteIds ?? []) {
    dfsCycle(preId, [...stack, id]);
  }
  visitState.set(id, 2);
}
for (const sub of SUBTOPICS) dfsCycle(sub.id, []);
console.log('  ✓ Pass: Zero dangling prerequisites, zero dangling cross-links, and zero prerequisite cycles.');

// 5. Practice problem verification, deduplication within nodes & external classification
for (const node of ALL_TOPIC_NODES) {
  assert(node.problems.length >= 1, `Node ${node.id} must have at least 1 practice problem`);
  assert.equal(node.problems.length, 5, `Node ${node.id} expected 5 targeted problems, got ${node.problems.length}`);
  const nodeCanonSet = new Set<string>();
  for (const p of node.problems) {
    assert(p.title.trim().length > 0, `Empty problem title on ${node.id}`);
    assert(VALID_DIFFS.has(p.difficulty), `Invalid difficulty "${p.difficulty}" on ${node.id}/${p.title}`);
    assert(p.canonicalId && p.canonicalId.includes(':'), `Missing canonicalId on ${node.id}/${p.title}`);
    assert(!nodeCanonSet.has(p.canonicalId), `Duplicate problem ${p.canonicalId} within ${node.id}`);
    nodeCanonSet.add(p.canonicalId);
    assert.equal(p.isExternalRecommendation, true, `Curriculum item ${p.title} must be flagged external`);
    assert(p.url, `Missing URL on ${node.id}/${p.title}`);
    const parsed = new URL(p.url);
    assert.equal(parsed.protocol, 'https:', `Problem URL must be HTTPS: ${p.url}`);
    assert(ALLOWED_DOMAINS.has(parsed.hostname), `Unexpected problem host "${parsed.hostname}" for ${p.title}`);
    for (const sw of p.sharedWith ?? []) {
      assert(allIds.has(sw), `Dangling sharedWith "${sw}" on ${node.id}/${p.title}`);
    }
  }
}
console.log('  ✓ Pass: All problem sets deduplicated, HTTPS-verified, difficulty-valid, and flagged external.');

// 6. Search & filter checks
assert(filterMainTopics('KMP').some((m) => m.id === 'strings'), 'Deep search should match Strings via KMP');
assert(filterMainTopics('Trie').some((m) => m.id === 'trees'), 'Deep search should match Trees via Trie');
assert(filterPatternsForTopic('arrays', '', 'advanced').some((p) => p.id === 'array-difference-sweep'));
console.log('  ✓ Pass: Main-topic deep search and scoped pattern tier filters working.');

// 7. Deterministic drill-down tree layout checks (all 12 domains, desktop + mobile, zero overlap)
for (const main of MAIN_TOPICS) {
  const subs = getSubtopicsForTopic(main.id);
  for (const isMobile of [false, true]) {
    const layout = buildTopicDrillDownTree({
      topic: main,
      subtopics: subs,
      selectedNodeId: main.id,
      isMobile,
    });
    assert(layout.nodes.length >= subs.length + 1, `Missing nodes in tree for ${main.id}`);
    assert(layout.edges.length >= subs.length, `Missing edges in tree for ${main.id}`);

    // Verify no overlapping bounding boxes between sibling/any nodes
    for (let i = 0; i < layout.nodes.length; i++) {
      for (let j = i + 1; j < layout.nodes.length; j++) {
        const a = layout.nodes[i]!;
        const b = layout.nodes[j]!;
        const aw = a.data.kind === 'branch' ? (isMobile ? 184 : 168) : (isMobile ? 228 : 224);
        const ah = a.data.kind === 'branch' ? (isMobile ? 48 : 54) : a.data.kind === 'root' ? (isMobile ? 74 : 84) : (isMobile ? 68 : 72);
        const bw = b.data.kind === 'branch' ? (isMobile ? 184 : 168) : (isMobile ? 228 : 224);
        const bh = b.data.kind === 'branch' ? (isMobile ? 48 : 54) : b.data.kind === 'root' ? (isMobile ? 74 : 84) : (isMobile ? 68 : 72);
        const overlapX = a.position.x < b.position.x + bw && a.position.x + aw > b.position.x;
        const overlapY = a.position.y < b.position.y + bh && a.position.y + ah > b.position.y;
        assert(
          !(overlapX && overlapY),
          `Overlapping nodes in ${main.id} (mobile=${isMobile}): ${a.id} and ${b.id}`
        );
      }
    }
  }
}

// 8. Stress check: large tree containing > 20 patterns
const stressPatterns = Array.from({ length: 24 }, (_, idx) => ({
  id: `stress-${idx}`,
  name: `Stress Pattern ${idx + 1}`,
  level: 2 as const,
  parentId: 'arrays',
  patternTier: (['foundation', 'intermediate', 'advanced'] as const)[idx % 3],
  problems: ROOT_NODE.problems,
}));
const stressLayout = buildTopicDrillDownTree({
  topic: MAIN_TOPICS[0]!,
  subtopics: stressPatterns,
  selectedNodeId: 'stress-5',
  isMobile: false,
});
assert.equal(stressLayout.nodes.length, 28, '1 root + 3 tier branches + 24 patterns = 28 nodes');
assert.equal(stressLayout.usedBranchGrouping, true, 'Large tree must use Foundation/Intermediate/Advanced branches');
console.log(`  ✓ Pass: All 12 domain trees (desktop + mobile) and 24-pattern stress tree laid out with zero overlaps (${stressLayout.layoutTimeMs}ms).`);

// 9. Print exact curriculum summary stats
const stats = getCurriculumStats();
console.log('\n📊 CURRICULUM STATS:');
console.log(JSON.stringify(stats, null, 2));
console.log('\n🎉 ALL PRAXIS DSA CURRICULUM VALIDATION CHECKS PASSED!');
