/**
 * src/lib/dsa-roadmap/topic-data.ts
 *
 * Canonical DSA Curriculum & Pattern Taxonomy for Praxis Topic Explorer.
 * Preserves all 12 main domain IDs, all 47 original subtopic IDs, and adds
 * 45 comprehensive new patterns (92 total patterns across 12 main domains).
 *
 * Proposed additional domains (Mathematics & Number Theory, Computational Geometry)
 * are exported via PROPOSED_DOMAINS as metadata only — NOT added to MAIN_TOPICS.
 */

import {
  type CurriculumStats,
  type Difficulty,
  type PatternTier,
  type PracticeProblem,
  type TopicNode,
  type TopicTier,
} from './curriculum-types';
import { CURRICULUM_SOURCES, PROPOSED_DOMAINS, REF } from './catalog-sources';
import { FOUNDATION_SUBTOPICS } from './domains/foundations';
import { INTERMEDIATE_SUBTOPICS } from './domains/intermediate';
import { ADVANCED_SUBTOPICS } from './domains/advanced';

export type {
  ComplexityInfo,
  CurriculumStats,
  Difficulty,
  LearningResourceRef,
  PatternTier,
  PracticeProblem,
  ProblemPlatform,
  ProposedDomain,
  ResourceSource,
  TopicNode,
  TopicTier,
  VerificationStatus,
} from './curriculum-types';
export { CURRICULUM_SOURCES, PROPOSED_DOMAINS };

const lc = (
  title: string,
  difficulty: Difficulty,
  slug: string,
  opts?: { sharedWith?: string[]; isPremium?: boolean }
): PracticeProblem => ({
  title,
  difficulty,
  slug,
  url: `https://leetcode.com/problems/${slug}/`,
  platform: 'leetcode',
  canonicalId: `leetcode:${slug}`,
  verificationStatus: opts?.isPremium ? 'premium' : 'verified',
  isPremium: opts?.isPremium,
  sharedWith: opts?.sharedWith,
  isExternalRecommendation: true,
});

// ─── Level 0: Curriculum Root ────────────────────────────────────────────────

export const ROOT_NODE: TopicNode = {
  id: 'dsa-roadmap',
  name: 'DSA Roadmap',
  level: 0,
  summary:
    'Unified Praxis DSA curriculum spanning 12 domains and 92 patterns from foundations through competitive algorithms.',
  learningObjectives: [
    'Progress sequentially from core linear structures to trees, graphs, and dynamic programming.',
    'Recognize reusable problem-solving patterns across domains without memorizing isolated solutions.',
    'Track mastery honestly by distinguishing verified attempts from external practice recommendations.',
  ],
  sources: [
    'NeetCode',
    'Striver A2Z',
    'LeetCode',
    'GeeksforGeeks',
    'CP-Algorithms',
    'USACO Guide',
    'CSES',
    'AtCoder DP',
    'MIT 6.006',
    'VisuAlgo',
    'Open Data Structures',
  ],
  resources: [REF.neetcode(), REF.striver(), REF.usaco('USACO Guide'), REF.cpAlgo('CP-Algorithms', '')],
  problems: [
    lc('Two Sum', 'Easy', 'two-sum'),
    lc('Valid Parentheses', 'Easy', 'valid-parentheses'),
    lc('Binary Search', 'Easy', 'binary-search'),
    lc('Number of Islands', 'Medium', 'number-of-islands'),
    lc('Trapping Rain Water', 'Hard', 'trapping-rain-water'),
  ],
};

// ─── Level 1: 12 Predefined Main Topics (Original IDs Preserved) ─────────────

export const MAIN_TOPICS: TopicNode[] = [
  {
    id: 'arrays',
    name: 'Arrays',
    level: 1,
    tier: 'basic',
    icon: 'Layers',
    summary:
      'Contiguous sequences covering hashing, two pointers, sliding windows, prefix sums, cyclic sort, and line sweeps.',
    learningObjectives: [
      'Choose among hashing, two pointers, prefix sums, and sliding windows from constraints.',
      'Apply O(1)-space in-place mutations, cyclic placement, and matrix boundary sweeps.',
      'Scale range-update problems using difference arrays and coordinate-sorted event sweeps.',
    ],
    complexity: { time: 'O(n) typical / O(n log n) sort & sweep', space: 'O(1) to O(n)' },
    sources: ['NeetCode', 'Striver A2Z', 'USACO Guide', 'MIT 6.006', 'Open Data Structures'],
    resources: [REF.neetcode('NeetCode Arrays & Hashing'), REF.usaco('USACO Guide Prefix Sums', 'silver/prefix-sums')],
    problems: [
      lc('Two Sum', 'Easy', 'two-sum'),
      lc('Best Time to Buy and Sell Stock', 'Easy', 'best-time-to-buy-and-sell-stock', { sharedWith: ['kadanes-algorithm'] }),
      lc('Maximum Subarray', 'Medium', 'maximum-subarray', { sharedWith: ['kadanes-algorithm'] }),
      lc('Product of Array Except Self', 'Medium', 'product-of-array-except-self', { sharedWith: ['prefix-sum'] }),
      lc('First Missing Positive', 'Hard', 'first-missing-positive'),
    ],
  },
  {
    id: 'binary-search',
    name: 'Binary Search',
    level: 1,
    tier: 'basic',
    icon: 'Search',
    summary:
      'Logarithmic halving on sorted arrays, boundary predicates, rotated pivots, monotonic answers, 2D grids, and unimodal peaks.',
    learningObjectives: [
      'Write loop invariants that never infinite-loop or skip boundary elements.',
      'Identify monotonic feasibility predicates for Binary Search on Answer.',
      'Extend halving to rotated arrays, matrices, peaks, and two-array partitions.',
    ],
    complexity: { time: 'O(log n) or O(n log R)', space: 'O(1)' },
    sources: ['NeetCode', 'Striver A2Z', 'CP-Algorithms', 'USACO Guide'],
    resources: [REF.cpAlgo('CP-Algorithms Binary Search', 'num_methods/binary_search.html'), REF.usaco('USACO Guide Binary Search', 'silver/binary-search')],
    problems: [
      lc('Binary Search', 'Easy', 'binary-search'),
      lc('Search Insert Position', 'Easy', 'search-insert-position'),
      lc('Search in Rotated Sorted Array', 'Medium', 'search-in-rotated-sorted-array'),
      lc('Find First and Last Position of Element in Sorted Array', 'Medium', 'find-first-and-last-position-of-element-in-sorted-array'),
      lc('Median of Two Sorted Arrays', 'Hard', 'median-of-two-sorted-arrays'),
    ],
  },
  {
    id: 'strings',
    name: 'Strings',
    level: 1,
    tier: 'basic',
    icon: 'Type',
    summary:
      'Character sequences spanning palindromes, frequency signatures, parsing, KMP, rolling hashes, Z-function, Manacher, and suffix structures.',
    learningObjectives: [
      'Leverage fixed-alphabet arrays and two-pointer center expansion for linear/quadratic checks.',
      'Avoid naive O(nm) rescanning via KMP prefix functions, Z-arrays, and rolling hashes.',
      'Apply multi-pattern automata and suffix arrays for large-scale substring queries.',
    ],
    complexity: { time: 'O(n + m) linear match / O(n log n) SA', space: 'O(n)' },
    sources: ['NeetCode', 'Striver A2Z', 'CP-Algorithms', 'CSES', 'VisuAlgo'],
    resources: [REF.cpAlgo('CP-Algorithms String Processing', 'string/prefix-function.html'), REF.cses('CSES String Algorithms')],
    problems: [
      lc('Valid Palindrome', 'Easy', 'valid-palindrome'),
      lc('Valid Anagram', 'Easy', 'valid-anagram'),
      lc('Longest Substring Without Repeating Characters', 'Medium', 'longest-substring-without-repeating-characters', { sharedWith: ['sliding-window'] }),
      lc('Group Anagrams', 'Medium', 'group-anagrams'),
      lc('Minimum Window Substring', 'Hard', 'minimum-window-substring', { sharedWith: ['sliding-window'] }),
    ],
  },
  {
    id: 'linked-list',
    name: 'Linked List',
    level: 1,
    tier: 'basic',
    icon: 'GitCommit',
    summary:
      'Pointer-chained nodes covering Floyd cycle finding, dummy sentinels, reversals, merge sorting, skip lists, and O(1) caches.',
    learningObjectives: [
      'Manipulate next/prev pointers safely without leaking tails or dereferencing null.',
      'Use fast/slow and sentinel patterns for midpoints, loops, and head removals.',
      'Combine doubly linked lists with hash maps to build O(1) LRU and LFU caches.',
    ],
    complexity: { time: 'O(1) splice / O(n) traverse', space: 'O(1) aux' },
    sources: ['NeetCode', 'Striver A2Z', 'Open Data Structures', 'VisuAlgo'],
    resources: [REF.ods('Open Data Structures — Linked Lists'), REF.visualgo('VisuAlgo Linked List', 'list')],
    problems: [
      lc('Reverse Linked List', 'Easy', 'reverse-linked-list'),
      lc('Linked List Cycle', 'Easy', 'linked-list-cycle'),
      lc('Remove Nth Node From End of List', 'Medium', 'remove-nth-node-from-end-of-list'),
      lc('LRU Cache', 'Medium', 'lru-cache'),
      lc('Merge k Sorted Lists', 'Hard', 'merge-k-sorted-lists', { sharedWith: ['heap-priority-queue'] }),
    ],
  },
  {
    id: 'stack-queue',
    name: 'Stack & Queue',
    level: 1,
    tier: 'basic',
    icon: 'Layers2',
    summary:
      'LIFO/FIFO buffers, circular rings, augmented min stacks, expression parsing, monotonic stacks, and monotonic deques.',
    learningObjectives: [
      'Model nested syntax, undo states, and FIFO scheduling with clean invariants.',
      'Resolve next greater/smaller boundaries in O(n) using monotonic index stacks.',
      'Maintain sliding-window extrema in O(1) amortized time using monotonic deques.',
    ],
    complexity: { time: 'O(1) op / O(n) monotonic scan', space: 'O(n)' },
    sources: ['NeetCode', 'Striver A2Z', 'CP-Algorithms', 'USACO Guide', 'Open Data Structures'],
    resources: [REF.cpAlgo('CP-Algorithms Min Stack / Queue', 'data_structures/stack_queue_modification.html')],
    problems: [
      lc('Valid Parentheses', 'Easy', 'valid-parentheses'),
      lc('Implement Queue using Stacks', 'Easy', 'implement-queue-using-stacks'),
      lc('Min Stack', 'Medium', 'min-stack'),
      lc('Daily Temperatures', 'Medium', 'daily-temperatures', { sharedWith: ['monotonic-stack'] }),
      lc('Largest Rectangle in Histogram', 'Hard', 'largest-rectangle-in-histogram', { sharedWith: ['monotonic-stack'] }),
    ],
  },
  {
    id: 'trees',
    name: 'Trees',
    level: 1,
    tier: 'intermediate',
    icon: 'BinaryTree',
    summary:
      'Hierarchical structures spanning DFS/BFS, BST invariants, construction, LCA, Tries, balanced BSTs, Fenwick/Segment Trees, and HLD.',
    learningObjectives: [
      'Distinguish top-down DFS parameters from bottom-up postorder return values.',
      'Apply BST order invariants, Trie prefix branching, and balanced rotations.',
      'Solve dynamic range and path queries via Fenwick Trees, Segment Trees, Binary Lifting, and HLD.',
    ],
    complexity: { time: 'O(n) traversal / O(log n) query', space: 'O(h) to O(n log n)' },
    sources: ['NeetCode', 'Striver A2Z', 'CP-Algorithms', 'USACO Guide', 'CSES', 'Open Data Structures'],
    resources: [REF.cpAlgo('CP-Algorithms Segment Tree', 'data_structures/segment_tree.html'), REF.usaco('USACO Guide Trees', 'plat/binary-jump')],
    problems: [
      lc('Maximum Depth of Binary Tree', 'Easy', 'maximum-depth-of-binary-tree'),
      lc('Invert Binary Tree', 'Easy', 'invert-binary-tree'),
      lc('Binary Tree Level Order Traversal', 'Medium', 'binary-tree-level-order-traversal'),
      lc('Validate Binary Search Tree', 'Medium', 'validate-binary-search-tree'),
      lc('Binary Tree Maximum Path Sum', 'Hard', 'binary-tree-maximum-path-sum'),
    ],
  },
  {
    id: 'heap-priority-queue',
    name: 'Heap',
    level: 1,
    tier: 'intermediate',
    icon: 'BarChart2',
    summary:
      'Binary priority heaps for O(n) build, Top-K streaming, K-way merges, dual-heap medians, scheduling, and lazy deletion.',
    learningObjectives: [
      'Implement and analyze sift-up, sift-down, and bottom-up heapify.',
      'Size heaps tightly (size K) or balance lower/upper halves for O(1) median access.',
      'Manage delayed expiration cleanly with tombstones or timestamp checks.',
    ],
    complexity: { time: 'O(n log k) or O(log n) op', space: 'O(k) to O(n)' },
    sources: ['NeetCode', 'Striver A2Z', 'MIT 6.006', 'VisuAlgo', 'Open Data Structures'],
    resources: [REF.visualgo('VisuAlgo Binary Heap', 'heap'), REF.ods('Open Data Structures — Heaps')],
    problems: [
      lc('Last Stone Weight', 'Easy', 'last-stone-weight'),
      lc('Kth Largest Element in a Stream', 'Easy', 'kth-largest-element-in-a-stream'),
      lc('Kth Largest Element in an Array', 'Medium', 'kth-largest-element-in-an-array'),
      lc('Top K Frequent Elements', 'Medium', 'top-k-frequent-elements'),
      lc('Find Median from Data Stream', 'Hard', 'find-median-from-data-stream'),
    ],
  },
  {
    id: 'greedy',
    name: 'Greedy',
    level: 1,
    tier: 'intermediate',
    icon: 'Zap',
    summary:
      'Locally optimal decisions proved globally optimal via exchange arguments, interval sorting, reachability, partitions, and regret heaps.',
    learningObjectives: [
      'Prove greedy correctness with exchange arguments or staying-ahead induction.',
      'Handle intervals, jumps, string cuts, and two-pass neighbor constraints.',
      'Recognize counterexamples where DP is required instead of greedy.',
    ],
    complexity: { time: 'O(n) or O(n log n)', space: 'O(1) to O(n)' },
    sources: ['NeetCode', 'Striver A2Z', 'USACO Guide', 'CSES', 'GeeksforGeeks'],
    resources: [REF.usaco('USACO Guide Greedy', 'silver/greedy-sorting'), REF.neetcode('NeetCode Greedy')],
    problems: [
      lc('Assign Cookies', 'Easy', 'assign-cookies'),
      lc('Lemonade Change', 'Easy', 'lemonade-change'),
      lc('Jump Game', 'Medium', 'jump-game'),
      lc('Gas Station', 'Medium', 'gas-station'),
      lc('Candy', 'Hard', 'candy'),
    ],
  },
  {
    id: 'backtracking',
    name: 'Backtracking',
    level: 1,
    tier: 'intermediate',
    icon: 'Undo2',
    summary:
      'Systematic state-space search covering recursion fundamentals, subsets, permutations, grid paths, constraint puzzles, and Meet-in-the-Middle.',
    learningObjectives: [
      'Structure choose → explore → undo loops cleanly without leaking state across branches.',
      'Eliminate duplicate siblings with sorted level checks and O(1) conflict masks.',
      'Accelerate n <= 40 exhaustive search via aggressive pruning and Meet-in-the-Middle.',
    ],
    complexity: { time: 'O(2^n) / O(n!) / O(2^(n/2)) MITM', space: 'O(n) stack' },
    sources: ['NeetCode', 'Striver A2Z', 'USACO Guide', 'CSES'],
    resources: [REF.usaco('USACO Guide Complete Search', 'bronze/intro-complete'), REF.cses('CSES Chessboard and Queens')],
    problems: [
      lc('Binary Watch', 'Easy', 'binary-watch'),
      lc('Sum of All Subset XOR Totals', 'Easy', 'sum-of-all-subset-xor-totals'),
      lc('Subsets', 'Medium', 'subsets'),
      lc('Permutations', 'Medium', 'permutations'),
      lc('N-Queens', 'Hard', 'n-queens'),
    ],
  },
  {
    id: 'graphs',
    name: 'Graphs',
    level: 1,
    tier: 'advanced',
    icon: 'Network',
    summary:
      'Connected networks spanning BFS/DFS, 0-1 BFS, bipartite coloring, topological sort, DSU, Dijkstra, Bellman-Ford, MST, SCC/bridges, Eulerian paths, and flow.',
    learningObjectives: [
      'Select the exact shortest-path algorithm from weight sign and structure (BFS, 0-1 BFS, Dijkstra, Bellman-Ford, Floyd-Warshall).',
      'Analyze connectivity with DSU, MSTs, Kosaraju/Tarjan SCCs, bridges, and articulation points.',
      'Model matching, cuts, and routing constraints with flow networks and Eulerian traversals.',
    ],
    complexity: { time: 'O(V + E) to O((V + E) log V) / O(V^2 E)', space: 'O(V + E)' },
    sources: ['NeetCode', 'Striver A2Z', 'CP-Algorithms', 'USACO Guide', 'CSES', 'MIT 6.006', 'VisuAlgo'],
    resources: [REF.cpAlgo('CP-Algorithms Graphs', 'graph/breadth-first-search.html'), REF.cses('CSES Graph Algorithms'), REF.visualgo('VisuAlgo Graphs', 'dfsbfs')],
    problems: [
      lc('Find if Path Exists in Graph', 'Easy', 'find-if-path-exists-in-graph'),
      lc('Flood Fill', 'Easy', 'flood-fill'),
      lc('Number of Islands', 'Medium', 'number-of-islands'),
      lc('Course Schedule', 'Medium', 'course-schedule'),
      lc('Word Ladder', 'Hard', 'word-ladder'),
    ],
  },
  {
    id: 'dynamic-programming',
    name: 'Dynamic Programming',
    level: 1,
    tier: 'advanced',
    icon: 'Cpu',
    summary:
      'Overlapping subproblems across 1D/2D grids, knapsack, string DP, LIS, state machines, interval/MCM, tree/DAG DP, bitmask, digit DP, and CHT/D&C optimizations.',
    learningObjectives: [
      'Define state, base cases, transition, and iteration order explicitly before coding.',
      'Optimize memory via rolling rows and optimize time via prefix sums, Fenwick/SegTree, or CHT.',
      'Recognize specialized templates (interval, tree rerooting, bitmask, digit DP) from constraints.',
    ],
    complexity: { time: 'O(states * transitions)', space: 'O(states) or compressed' },
    sources: ['NeetCode', 'Striver A2Z', 'AtCoder DP', 'CP-Algorithms', 'USACO Guide', 'CSES', 'MIT 6.006'],
    resources: [REF.atcoderDp('AtCoder Educational DP A–Z'), REF.usaco('USACO Guide DP', 'gold/knapsack'), REF.cpAlgo('CP-Algorithms DP', 'dynamic_programming/divide-and-conquer-dp.html')],
    problems: [
      lc('Climbing Stairs', 'Easy', 'climbing-stairs'),
      lc('Min Cost Climbing Stairs', 'Easy', 'min-cost-climbing-stairs'),
      lc('House Robber', 'Medium', 'house-robber'),
      lc('Coin Change', 'Medium', 'coin-change'),
      lc('Edit Distance', 'Hard', 'edit-distance'),
    ],
  },
  {
    id: 'bit-manipulation',
    name: 'Bit Manipulation',
    level: 1,
    tier: 'advanced',
    icon: 'Binary',
    summary:
      'Word-level binary reasoning covering bit masks, shifts, popcounts, XOR identities, subset masks, binary tries, and SOS DP.',
    learningObjectives: [
      'Apply n & (n - 1), n & -n, and XOR self-inverse identities cleanly without sign bugs.',
      'Encode subsets as compact integer bitmasks and build binary tries for max-XOR queries.',
      'Aggregate across all submasks efficiently using submask enumeration and SOS DP.',
    ],
    complexity: { time: 'O(1) word op / O(n * 2^n) SOS', space: 'O(1) to O(2^n)' },
    sources: ['NeetCode', 'Striver A2Z', 'CP-Algorithms', 'USACO Guide', 'VisuAlgo'],
    resources: [REF.visualgo('VisuAlgo Bitmask', 'bitmask'), REF.usaco('USACO Guide SOS DP', 'plat/dp-sos')],
    problems: [
      lc('Single Number', 'Easy', 'single-number'),
      lc('Number of 1 Bits', 'Easy', 'number-of-1-bits'),
      lc('Bitwise AND of Numbers Range', 'Medium', 'bitwise-and-of-numbers-range'),
      lc('Single Number II', 'Medium', 'single-number-ii'),
      lc('Maximum XOR With an Element From Array', 'Hard', 'maximum-xor-with-an-element-from-array'),
    ],
  },
];

// ─── Level 2: 92 Subtopics & Patterns (47 original IDs preserved + 45 new) ────

export const SUBTOPICS: TopicNode[] = [
  ...FOUNDATION_SUBTOPICS,
  ...INTERMEDIATE_SUBTOPICS,
  ...ADVANCED_SUBTOPICS,
];

// ─── Query, Prerequisite & Cross-Topic Lookup Helpers ────────────────────────

export const ALL_TOPIC_NODES: TopicNode[] = [
  ROOT_NODE,
  ...MAIN_TOPICS,
  ...SUBTOPICS,
];

const NODE_MAP = new Map<string, TopicNode>(ALL_TOPIC_NODES.map((n) => [n.id, n]));

const SUBTOPICS_BY_PARENT = new Map<string, TopicNode[]>();
for (const sub of SUBTOPICS) {
  if (!sub.parentId) continue;
  const arr = SUBTOPICS_BY_PARENT.get(sub.parentId) ?? [];
  arr.push(sub);
  SUBTOPICS_BY_PARENT.set(sub.parentId, arr);
}

const DEPENDENTS_MAP = new Map<string, TopicNode[]>();
for (const node of SUBTOPICS) {
  for (const preId of node.prerequisiteIds ?? []) {
    const arr = DEPENDENTS_MAP.get(preId) ?? [];
    arr.push(node);
    DEPENDENTS_MAP.set(preId, arr);
  }
}

export function getTopicById(id: string): TopicNode | undefined {
  return NODE_MAP.get(id);
}

export function getSubtopicsForTopic(parentId: string): TopicNode[] {
  return SUBTOPICS_BY_PARENT.get(parentId) ?? [];
}

/**
 * Returns canonical patterns owned by OTHER main domains that explicitly cross-link
 * to any pattern inside `topicId`, avoiding duplicate pattern records.
 */
export function getCrossLinkedPatternsForTopic(topicId: string): TopicNode[] {
  const owned = new Set(getSubtopicsForTopic(topicId).map((s) => s.id));
  const seen = new Set<string>();
  const related: TopicNode[] = [];

  for (const sub of getSubtopicsForTopic(topicId)) {
    for (const relId of sub.relatedPatternIds ?? []) {
      if (owned.has(relId) || seen.has(relId)) continue;
      const node = NODE_MAP.get(relId);
      if (node && node.level === 2) {
        seen.add(relId);
        related.push(node);
      }
    }
  }
  return related;
}

export function getPrerequisiteTopics(nodeId: string): TopicNode[] {
  const node = NODE_MAP.get(nodeId);
  if (!node?.prerequisiteIds) return [];
  return node.prerequisiteIds
    .map((id) => NODE_MAP.get(id))
    .filter((n): n is TopicNode => Boolean(n));
}

export function getDependentTopics(nodeId: string): TopicNode[] {
  return DEPENDENTS_MAP.get(nodeId) ?? [];
}

export function filterMainTopics(
  query: string,
  tier: 'all' | TopicTier = 'all'
): TopicNode[] {
  const q = query.toLowerCase().trim();
  return MAIN_TOPICS.filter((topic) => {
    const matchesTier = tier === 'all' || topic.tier === tier;
    if (!matchesTier) return false;
    if (!q) return true;
    if (topic.name.toLowerCase().includes(q)) return true;
    if (topic.summary?.toLowerCase().includes(q)) return true;
    // Also match main topics containing a matching pattern name so deep search works
    return getSubtopicsForTopic(topic.id).some((s) => s.name.toLowerCase().includes(q));
  });
}

export function filterPatternsForTopic(
  topicId: string,
  query: string,
  patternTier: 'all' | PatternTier = 'all'
): TopicNode[] {
  const q = query.toLowerCase().trim();
  return getSubtopicsForTopic(topicId).filter((sub) => {
    const matchesTier = patternTier === 'all' || sub.patternTier === patternTier;
    if (!matchesTier) return false;
    if (!q) return true;
    return (
      sub.name.toLowerCase().includes(q) ||
      Boolean(sub.summary?.toLowerCase().includes(q)) ||
      sub.problems.some((p) => p.title.toLowerCase().includes(q))
    );
  });
}

export function getCurriculumStats(): CurriculumStats {
  const patternsByTier: Record<PatternTier, number> = {
    foundation: 0,
    intermediate: 0,
    advanced: 0,
  };
  const uniqueMap = new Map<string, PracticeProblem>();
  let totalProblemRefs = 0;
  let crossTopicLinks = 0;
  let prerequisiteEdges = 0;

  for (const sub of SUBTOPICS) {
    patternsByTier[sub.patternTier ?? 'intermediate'] += 1;
    crossTopicLinks += sub.relatedPatternIds?.length ?? 0;
    prerequisiteEdges += sub.prerequisiteIds?.length ?? 0;
  }

  for (const node of ALL_TOPIC_NODES) {
    for (const prob of node.problems) {
      totalProblemRefs += 1;
      const key = prob.canonicalId ?? `${prob.platform ?? 'leetcode'}:${prob.slug ?? prob.title.toLowerCase()}`;
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, prob);
      }
    }
  }

  let verifiedProblems = 0;
  let premiumProblems = 0;
  let unverifiedProblems = 0;
  for (const prob of uniqueMap.values()) {
    if (prob.verificationStatus === 'premium' || prob.isPremium) {
      premiumProblems += 1;
    } else if (prob.verificationStatus === 'unverified') {
      unverifiedProblems += 1;
    } else {
      verifiedProblems += 1;
    }
  }

  return {
    mainTopics: MAIN_TOPICS.length,
    subtopics: SUBTOPICS.length,
    patternsByTier,
    totalProblemRefs,
    uniqueProblems: uniqueMap.size,
    verifiedProblems,
    premiumProblems,
    unverifiedProblems,
    crossTopicLinks,
    prerequisiteEdges,
    proposedDomains: PROPOSED_DOMAINS.length,
  };
}
