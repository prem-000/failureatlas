# Praxis DSA Curriculum

Unified, original Praxis curriculum powering the `/graph` **Topic Explorer** drill-down environment (`src/lib/dsa-roadmap/`).

## Overview & Exact Counts

| Metric | Original | Updated | Delta |
|---|---:|---:|---:|
| Main Domains (Level 1) | 12 | 12 | 0 (IDs preserved) |
| Subtopics / Patterns (Level 2) | 47 | 92 | +45 (+95.7%) |
| Curriculum Root + Nodes | 60 | 105 | +45 |
| Pattern Refs to Practice Problems | 300 | 525 | +225 |
| Unique Canonical Practice Problems | 242 | 417 | +175 (+72.3%) |
| Verified Free Problems | — | 411 | — |
| Explicitly Flagged Premium Problems | — | 6 | — |
| Unverified Problems | — | 0 | — |
| True Prerequisite Edges (`prerequisiteIds`) | 0 | 82 | +82 (acyclic DAG) |
| Cross-Topic Pattern Links (`relatedPatternIds`) | 0 | 44 | +44 |
| Proposed Future Domains (Not Enabled) | 0 | 2 | +2 |

Pattern difficulty tier distribution across the 92 subtopics:
- **Foundation**: 27 patterns
- **Intermediate**: 40 patterns
- **Advanced**: 25 patterns

## Hierarchy & Data Model

The curriculum lives in modular TypeScript files under `src/lib/dsa-roadmap/`:
- `curriculum-types.ts` — Shared types (`TopicNode`, `PracticeProblem`, `LearningResourceRef`, `ComplexityInfo`, `ProposedDomain`, `CurriculumStats`).
- `catalog-sources.ts` — Primary source metadata (`CURRICULUM_SOURCES`), resource builders (`REF`), and `PROPOSED_DOMAINS`.
- `domains/foundations.ts` — Arrays, Binary Search, Strings, Linked List, Stack & Queue (37 patterns).
- `domains/intermediate.ts` — Trees, Heap, Greedy, Backtracking (27 patterns).
- `domains/advanced.ts` — Graphs, Dynamic Programming, Bit Manipulation (28 patterns).
- `topic-data.ts` — Canonical exports (`ROOT_NODE`, `MAIN_TOPICS`, `SUBTOPICS`, `ALL_TOPIC_NODES`) and indexed lookup/filter helpers.
- `tree-layout.ts` — Deterministic Dagre + React Flow drill-down tree layout builder (`buildTopicDrillDownTree`).

### Separating Membership, Prerequisites & Cross-Topic Links

1. **`parentId` (Membership)**: Places each canonical pattern under one owning main domain for navigation and drill-down.
2. **`prerequisiteIds` (Conceptual DAG)**: Connects patterns only where true conceptual mastery precedes another (e.g., `prefix-sum` → `array-difference-sweep`, `graph-union-find` → `graph-mst`, `bit-masks` + `dp-1d` → `dp-bitmask-profile`). Validated cycle-free by `tests/dsa-curriculum.test.ts`.
3. **`relatedPatternIds` (Cross-Topic Links)**: Connects canonical records across domains without duplicating nodes (e.g., `sliding-window` owned by `arrays` cross-links with `str-anagrams` and `monotonic-deque`).

### Practice Problem Grounding & Ownership

- Each curriculum node targets **5 practice problems** (`2 Easy / 2 Medium / 1 Hard`), adjusted honestly where a pattern does not naturally exist at every tier (64 of 92 patterns carry an adjusted split documented in `verificationNotes`).
- Every problem carries a canonical platform identifier (`leetcode:<slug>`, `cses:<id>`, `atcoder:<task>`), HTTPS URL, difficulty, `verificationStatus` (`verified` or `premium`), and `isExternalRecommendation: true`.
- **Zero fabricated attempts**: Topic Explorer joins against live user submissions (`useSubmissionsList`) strictly by slug. Unattempted curriculum items always display `External practice · Not attempted`; attempted/accepted items show real attempt counts and status.
- **Preserved Praxis solve route**: LeetCode items keep direct `Solve in Praxis` links to `/problems/<slug>`.

### Explicitly Flagged Premium Problems (6)

1. `leetcode:encode-and-decode-strings` — `str-subsequence-encoding` (Medium)
2. `leetcode:meeting-rooms` — `greedy-intervals` (Easy)
3. `leetcode:employee-free-time` — `greedy-intervals` (Hard)
4. `leetcode:alien-dictionary` — `graph-topo-sort` (Hard)
5. `leetcode:connecting-cities-with-minimum-cost` — `graph-mst` (Medium)
6. `leetcode:optimize-water-distribution-in-a-village` — `graph-mst` (Hard)

## The 12 Active Main Domains

| # | Domain ID | Tier | Original Patterns | Updated Patterns | F / I / A Split |
|---:|---|---|---:|---:|---|
| 1 | `arrays` | basic | 5 | 10 | 5 / 4 / 1 |
| 2 | `binary-search` | basic | 5 | 7 | 2 / 4 / 1 |
| 3 | `strings` | basic | 4 | 8 | 3 / 3 / 2 |
| 4 | `linked-list` | basic | 4 | 6 | 2 / 3 / 1 |
| 5 | `stack-queue` | basic | 4 | 6 | 2 / 3 / 1 |
| 6 | `trees` | intermediate | 4 | 10 | 3 / 4 / 3 |
| 7 | `heap-priority-queue` | intermediate | 4 | 6 | 2 / 3 / 1 |
| 8 | `greedy` | intermediate | 3 | 5 | 1 / 3 / 1 |
| 9 | `backtracking` | intermediate | 3 | 6 | 2 / 2 / 2 |
| 10 | `graphs` | advanced | 4 | 11 | 1 / 5 / 5 |
| 11 | `dynamic-programming` | advanced | 4 | 11 | 2 / 4 / 5 |
| 12 | `bit-manipulation` | advanced | 3 | 6 | 2 / 2 / 2 |

All **47 original subtopic IDs** are retained verbatim to preserve student progress references.

## Complete Pattern Additions & Preservations

- **Arrays (`arrays`)**: preserved `two-pointers`, `sliding-window`, `prefix-sum`, `kadanes-algorithm`, `in-place-array-matrix`; added `array-hashing-frequency`, `array-matrix-traversal`, `array-cyclic-sort`, `array-sorting-divide-conquer`, `array-difference-sweep`.
- **Binary Search (`binary-search`)**: preserved `bs-standard`, `bs-boundaries`, `bs-rotated`, `bs-answer`, `bs-matrix`; added `bs-peaks-bitonic`, `bs-parallel-ternary`.
- **Strings (`strings`)**: preserved `str-palindrome`, `str-anagrams`, `str-matching`, `str-simulation`; added `str-subsequence-encoding`, `str-hashing-rabin-karp`, `str-z-function-manacher`, `str-suffix-automaton`.
- **Linked List (`linked-list`)**: preserved `ll-fast-slow`, `ll-reversal`, `ll-merge-sort`, `ll-complex`; added `ll-dummy-arithmetic`, `ll-doubly-circular-skip`.
- **Stack & Queue (`stack-queue`)**: preserved `stack-parentheses`, `monotonic-stack`, `monotonic-deque`, `stack-calc`; added `queue-circular-bfs-design`, `stack-min-nested-design`.
- **Trees (`trees`)**: preserved `tree-dfs`, `tree-bfs`, `tree-bst`, `tree-lca`; added `tree-path-properties`, `tree-construction-serialization`, `tree-trie`, `tree-balanced-bst`, `tree-segment-fenwick`, `tree-binary-lifting-hld`.
- **Heap (`heap-priority-queue`)**: preserved `heap-top-k`, `heap-two-heaps`, `heap-merge-k`, `heap-scheduling`; added `heap-fundamentals-sort`, `heap-lazy-deletion-events`.
- **Greedy (`greedy`)**: preserved `greedy-intervals`, `greedy-reachability`, `greedy-partitions`; added `greedy-exchange-sorting`, `greedy-two-pass-sweep`.
- **Backtracking (`backtracking`)**: preserved `backtrack-subsets`, `backtrack-permutations`, `backtrack-constraints`; added `backtrack-recursion-divide`, `backtrack-grid-dfs`, `backtrack-pruning-partition`.
- **Graphs (`graphs`)**: preserved `graph-bfs-dfs`, `graph-topo-sort`, `graph-union-find`, `graph-shortest-path`; added `graph-01-bfs-multisource`, `graph-bipartite-coloring`, `graph-bellman-floyd`, `graph-mst`, `graph-bridges-scc`, `graph-eulerian-path`, `graph-network-flow-matching`.
- **Dynamic Programming (`dynamic-programming`)**: preserved `dp-1d`, `dp-2d-grid`, `dp-knapsack`, `dp-strings`; added `dp-lis-patience`, `dp-stock-state-machine`, `dp-interval-partition`, `dp-tree-dag`, `dp-bitmask-profile`, `dp-digit`, `dp-optimizations`.
- **Bit Manipulation (`bit-manipulation`)**: preserved `bit-xor`, `bit-counting`, `bit-masks`; added `bit-fundamentals`, `bit-trie-xor`, `bit-submask-sos`.

## Proposed Additional Domains (Not Enabled)

Stored in `PROPOSED_DOMAINS` (`catalog-sources.ts`) with `status: 'proposed_not_enabled'` pending product approval:

1. **Mathematics & Number Theory (`mathematics-number-theory`)**: Primes/GCD/Sieve, Modular Arithmetic & Binary Exponentiation, Combinatorics & Inclusion-Exclusion, Matrix Exponentiation / Probability / FFT.
2. **Computational Geometry (`computational-geometry`)**: Points/Vectors/Cross Product, Segment Intersection & Polygon Area, Convex Hull & Rotating Calipers, Geometric Sweep Line.

## Notable Gaps & Classification Notes

- **64 patterns deviate from 2 Easy / 2 Medium / 1 Hard** where domain reality lacks Easy or Hard canonical problems (e.g., `str-suffix-automaton`, `graph-eulerian-path`, and `graph-network-flow-matching` are `0/0/5`; `bit-counting` is `5/0/0`). Each carries an explicit `verificationNotes` entry.
- **No external runtime fetches or LLM calls** are used to construct or lay out the curriculum tree.
- **Duplicate resolution**: Previously, overlapping concepts such as tree path sums, serialization, tries, and DP optimizations were mixed loosely into `tree-dfs`, `tree-lca`, and `dp-strings`. Each now lives under a single canonical pattern ID with `relatedPatternIds` / `sharedWith` links rather than duplicated pattern records.
