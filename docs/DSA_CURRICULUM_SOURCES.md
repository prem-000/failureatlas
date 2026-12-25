# Praxis DSA Curriculum Sources & Provenance

Cross-reference matrix documenting the primary open references used to design the original unified Praxis DSA curriculum (`src/lib/dsa-roadmap/`). No proprietary explanations, paid problem statements, or external UI designs were copied.

## Primary Sources

| Source | Canonical URL | Contribution to Praxis Curriculum |
|---|---|---|
| **NeetCode Roadmap (150 / 250)** | https://neetcode.io/roadmap | 18-category interview grouping confirming coverage of Arrays & Hashing, Two Pointers, Sliding Window, Stack, Binary Search, Linked List, Trees, Tries, Heap/PQ, Backtracking, Graphs, Advanced Graphs, 1D/2D DP, Greedy, Intervals, Bit Manipulation, and Math & Geometry (proposed). |
| **Striver A2Z DSA Sheet** | https://takeuforward.org/strivers-a2z-dsa-course/strivers-a2z-dsa-course-sheet-2/ | 18-step progressive ladder validating foundations (hashing, sorting, recursion, bit fundamentals), binary search on answer/2D, monotonic stack, DP families (stocks, LIS, partition/MCM), tries, and advanced strings (KMP, Z, Rabin-Karp). |
| **LeetCode Topic Tags & Problemset** | https://leetcode.com/problemset/ | Canonical problem titles, URL slugs, official Easy/Medium/Hard difficulties, and explicit LeetCode Premium flags (6 items marked `isPremium: true`). |
| **GeeksforGeeks DSA Tutorial** | https://www.geeksforgeeks.org/dsa/dsa-tutorial-learn-data-structures-and-algorithms/ | Cross-check of cyclic sort, two pointers, sliding window, Kadane, greedy exchange patterns, and classical interview problems (noting non-LeetCode classics such as Count Inversions / Activity Selection / Minimum Platforms). |
| **CP-Algorithms** | https://cp-algorithms.com/ | Rigorous algorithm references for Binary Search, Ternary Search, Min Stack/Queue, Sparse Table, DSU, Fenwick Tree, Segment Tree, KMP, Rolling Hash, Z-Function, Manacher, Suffix Array, Aho-Corasick, 0-1 BFS, Bipartite, Topo Sort, Dijkstra, Bellman-Ford, Floyd-Warshall, Kruskal MST, Bridges/SCC, Eulerian Path, Max Flow/2-SAT, HLD, Broken Profile DP, D&C/Knuth DP, and Submask Enumeration. |
| **USACO Guide** | https://usaco.guide/ | Division-tiered (Bronze/Silver/Gold/Platinum) placement of Complete Search, Prefix Sums, Coordinate Compression, Flood Fill, DSU, MST, Knapsack, Range DP, Digit DP, Tree DP, Bitmask DP, Meet-in-the-Middle, Binary Jumping, HLD, and SOS DP. |
| **CSES Problem Set** | https://cses.fi/problemset/ | Verified competitive-programming benchmark problems for topics underrepresented on LeetCode (Range Queries, Tree Algorithms, String Algorithms, Cycle Finding, Road Reparation, SCC, Eulerian Paths, Max Flow/Min Cut/Matching/2-SAT, Counting Numbers, Hamiltonian Flights) plus evidence for proposing Math & Geometry domains. |
| **AtCoder Educational DP Contest (A–Z)** | https://atcoder.jp/contests/dp/tasks | Verified benchmarks for Knapsack 2 (`dp_e`), Longest Path in DAG (`dp_g`), Candies prefix-sum DP (`dp_m`), Matching bitmask DP (`dp_o`), Independent Set tree DP (`dp_p`), Flowers SegTree DP (`dp_q`), Digit Sum (`dp_s`), Intervals lazy SegTree DP (`dp_w`), and Frog 3 CHT (`dp_z`). |
| **MIT 6.006 Introduction to Algorithms** | https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/ | Asymptotic bounds, peak finding, comparison vs linear sorting, hashing, BSTs, AVL self-balancing trees, binary heaps, shortest paths (Dijkstra, Bellman-Ford), and DP fundamentals. |
| **VisuAlgo** | https://visualgo.net/en | Conceptual alignment and interactive visualizer references across Sorting, Linked List/Stack/Queue, BST/AVL, Binary Heap, UFDS, Segment Tree, Graph Traversal, SSSP, MST, Network Flow, Suffix Array, Bitmask, and Polygon Geometry (proposed). |
| **Open Data Structures (Pat Morin)** | https://opendatastructures.org/ | Textbook reference for Array-Based Lists, Linked Lists, Skiplists, Hash Tables, Binary Trees, Red-Black Trees, Heaps, Sorting, and Graph representations. |

## Domain-to-Source Mapping

| Domain | Primary Cross-Referenced Sources |
|---|---|
| Arrays | NeetCode, Striver A2Z, USACO Guide, MIT 6.006, Open Data Structures, GeeksforGeeks, CSES |
| Binary Search | NeetCode, Striver A2Z, CP-Algorithms, USACO Guide, MIT 6.006, CSES |
| Strings | NeetCode, Striver A2Z, CP-Algorithms, USACO Guide, CSES, VisuAlgo |
| Linked List | NeetCode, Striver A2Z, Open Data Structures, VisuAlgo, GeeksforGeeks |
| Stack & Queue | NeetCode, Striver A2Z, CP-Algorithms, USACO Guide, Open Data Structures, VisuAlgo |
| Trees | NeetCode, Striver A2Z, CP-Algorithms, USACO Guide, CSES, MIT 6.006, Open Data Structures, VisuAlgo |
| Heap | NeetCode, Striver A2Z, MIT 6.006, Open Data Structures, VisuAlgo, USACO Guide |
| Greedy | NeetCode, Striver A2Z, USACO Guide, CSES, GeeksforGeeks |
| Backtracking | NeetCode, Striver A2Z, USACO Guide, CSES, GeeksforGeeks |
| Graphs | NeetCode, Striver A2Z, CP-Algorithms, USACO Guide, CSES, MIT 6.006, VisuAlgo |
| Dynamic Programming | NeetCode, Striver A2Z, AtCoder DP, CP-Algorithms, USACO Guide, CSES, MIT 6.006 |
| Bit Manipulation | NeetCode, Striver A2Z, CP-Algorithms, USACO Guide, VisuAlgo, CSES |
| Mathematics & Number Theory *(Proposed)* | CSES, CP-Algorithms, USACO Guide, Striver A2Z, NeetCode |
| Computational Geometry *(Proposed)* | CSES, VisuAlgo, USACO Guide, CP-Algorithms, NeetCode |

## Verification & Honesty Policy

1. Problem titles, URLs, and difficulty ratings were verified via web search against official/indexed problem pages before inclusion.
2. Problems requiring a paid LeetCode subscription are explicitly marked `verificationStatus: 'premium'` and `isPremium: true` so learners can spot them immediately.
3. No fake slugs, URLs, or company tags were invented. Where LeetCode lacked Easy/Medium coverage for CP topics (e.g., HLD, SCC, Flow, Digit DP, CHT), verified CSES and AtCoder DP links were used instead of forcing mismatched LeetCode items.
4. Curriculum records are tagged `isExternalRecommendation: true`; only genuine `SubmissionEvent` rows returned by `/api/submissions` mark a problem as attempted or solved.
