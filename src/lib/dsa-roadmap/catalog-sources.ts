/**
 * src/lib/dsa-roadmap/catalog-sources.ts
 *
 * Verified primary curriculum sources and proposed (not yet enabled) domains.
 * Mathematics & Number Theory and Computational Geometry are prepared here
 * as proposals only and are NOT added to MAIN_TOPICS without approval.
 */

import type { LearningResourceRef, ProposedDomain, ResourceSource } from './curriculum-types';

export const CURRICULUM_SOURCES: Record<ResourceSource, { url: string; scope: string }> = {
  NeetCode: {
    url: 'https://neetcode.io/roadmap',
    scope: '18-category interview roadmap (NeetCode 150 & 250 beginner reinforcement)',
  },
  'Striver A2Z': {
    url: 'https://takeuforward.org/strivers-a2z-dsa-course/strivers-a2z-dsa-course-sheet-2/',
    scope: '18-step progressive DSA curriculum from basics through graphs, DP, tries, and advanced strings',
  },
  LeetCode: {
    url: 'https://leetcode.com/problemset/',
    scope: 'Canonical practice problem titles, slugs, topic tags, and difficulty ratings',
  },
  GeeksforGeeks: {
    url: 'https://www.geeksforgeeks.org/dsa/dsa-tutorial-learn-data-structures-and-algorithms/',
    scope: 'Foundational data structure references, classic problems, and interview tutorials',
  },
  'CP-Algorithms': {
    url: 'https://cp-algorithms.com/',
    scope: 'Competitive programming proofs and implementations (DSU, Fenwick, SegTree, KMP, Z, SCC, Flows, DP opts)',
  },
  'USACO Guide': {
    url: 'https://usaco.guide/',
    scope: 'Bronze, Silver, Gold, and Platinum progression for prefix sums, graphs, range queries, trees, and DP',
  },
  CSES: {
    url: 'https://cses.fi/problemset/',
    scope: 'Standard algorithmic benchmark problem set (Sorting, DP, Graphs, Range Queries, Trees, Strings, Math, Geometry)',
  },
  'AtCoder DP': {
    url: 'https://atcoder.jp/contests/dp/tasks',
    scope: 'Educational DP Contest tasks A–Z spanning 1D, Knapsack, DAG, Interval, Bitmask, Tree, Digit, and CHT DP',
  },
  'MIT 6.006': {
    url: 'https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/',
    scope: 'Asymptotic analysis, hashing, sorting lower bounds, AVL trees, heaps, shortest paths, and DP fundamentals',
  },
  VisuAlgo: {
    url: 'https://visualgo.net/en',
    scope: 'Interactive visualizations across sorting, linked lists, heaps, trees, UFDS, segment trees, graphs, flow, and strings',
  },
  'Open Data Structures': {
    url: 'https://opendatastructures.org/',
    scope: 'Open textbook reference by Pat Morin for arrays, linked lists, skiplists, hash tables, BSTs, heaps, and graphs',
  },
};

export const REF = {
  neetcode: (title = 'NeetCode Roadmap'): LearningResourceRef => ({
    title,
    url: 'https://neetcode.io/roadmap',
    source: 'NeetCode',
    type: 'guide',
  }),
  striver: (title = 'Striver A2Z DSA Course'): LearningResourceRef => ({
    title,
    url: 'https://takeuforward.org/strivers-a2z-dsa-course/strivers-a2z-dsa-course-sheet-2/',
    source: 'Striver A2Z',
    type: 'guide',
  }),
  cpAlgo: (title: string, path: string): LearningResourceRef => ({
    title,
    url: `https://cp-algorithms.com/${path}`,
    source: 'CP-Algorithms',
    type: 'article',
  }),
  usaco: (title: string, path = ''): LearningResourceRef => ({
    title,
    url: path ? `https://usaco.guide/${path}` : 'https://usaco.guide/',
    source: 'USACO Guide',
    type: 'guide',
  }),
  cses: (title = 'CSES Problem Set'): LearningResourceRef => ({
    title,
    url: 'https://cses.fi/problemset/',
    source: 'CSES',
    type: 'problem-set',
  }),
  atcoderDp: (title = 'AtCoder Educational DP Contest'): LearningResourceRef => ({
    title,
    url: 'https://atcoder.jp/contests/dp/tasks',
    source: 'AtCoder DP',
    type: 'problem-set',
  }),
  mit6006: (title = 'MIT 6.006 Introduction to Algorithms'): LearningResourceRef => ({
    title,
    url: 'https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/',
    source: 'MIT 6.006',
    type: 'course',
  }),
  visualgo: (title: string, slug: string): LearningResourceRef => ({
    title,
    url: `https://visualgo.net/en/${slug}`,
    source: 'VisuAlgo',
    type: 'visualizer',
  }),
  ods: (title = 'Open Data Structures (Pat Morin)'): LearningResourceRef => ({
    title,
    url: 'https://opendatastructures.org/',
    source: 'Open Data Structures',
    type: 'book',
  }),
  gfg: (title: string, path = 'dsa/dsa-tutorial-learn-data-structures-and-algorithms/'): LearningResourceRef => ({
    title,
    url: `https://www.geeksforgeeks.org/${path}`,
    source: 'GeeksforGeeks',
    type: 'article',
  }),
};

/**
 * Proposed future top-level domains.
 * Intentionally NOT added to MAIN_TOPICS pending approval.
 */
export const PROPOSED_DOMAINS: ProposedDomain[] = [
  {
    id: 'mathematics-number-theory',
    name: 'Mathematics & Number Theory',
    status: 'proposed_not_enabled',
    rationale:
      'Appears as a standalone section in CSES (Mathematics), Striver A2Z (Basic Maths), NeetCode (Math & Geometry), CP-Algorithms (Algebra), and USACO Gold/Platinum. Keeping it separate prevents overloading Arrays or Bit Manipulation.',
    proposedSubtopics: [
      {
        id: 'math-primes-sieve',
        name: 'Primes, GCD & Sieve of Eratosthenes',
        tier: 'foundation',
        summary: 'Euclidean algorithm, prime factorization, divisor enumeration, and linear/segmented sieves.',
      },
      {
        id: 'math-modular-arithmetic',
        name: 'Modular Arithmetic & Binary Exponentiation',
        tier: 'intermediate',
        summary: 'Fast exponentiation, modular inverses via Fermat or extended Euclid, and CRT basics.',
      },
      {
        id: 'math-combinatorics',
        name: 'Combinatorics & Inclusion-Exclusion',
        tier: 'intermediate',
        summary: 'Factorials mod p, binomial coefficients, Catalan numbers, and pigeonhole counting.',
      },
      {
        id: 'math-matrix-fft',
        name: 'Matrix Exponentiation, Probability & FFT',
        tier: 'advanced',
        summary: 'Linear recurrence speedup, expected value DP inputs, Gaussian elimination, and polynomial multiplication.',
      },
    ],
    sources: ['CSES', 'CP-Algorithms', 'USACO Guide', 'Striver A2Z', 'NeetCode'],
    resources: [
      REF.cpAlgo('CP-Algorithms Algebra', 'algebra/binary-exp.html'),
      REF.cses('CSES Mathematics Section'),
      REF.usaco('USACO Guide Math', 'gold/divisibility'),
    ],
  },
  {
    id: 'computational-geometry',
    name: 'Computational Geometry',
    status: 'proposed_not_enabled',
    rationale:
      'Featured explicitly in CSES (Geometry), VisuAlgo (Polygon), USACO Bronze/Platinum (Rectangle Geometry, Convex Hull, Line Sweep), and NeetCode (Math & Geometry). Separated to keep coordinate geometry proofs clean.',
    proposedSubtopics: [
      {
        id: 'geo-primitives',
        name: 'Points, Vectors & Cross Product',
        tier: 'foundation',
        summary: 'Orientation tests, collinearity, Manhattan vs Euclidean distance, and rectangle overlap.',
      },
      {
        id: 'geo-intersections-polygon',
        name: 'Segment Intersection & Polygon Area',
        tier: 'intermediate',
        summary: 'Line-segment intersections, Shoelace area formula, and point-in-polygon ray casting.',
      },
      {
        id: 'geo-convex-hull',
        name: 'Convex Hull & Rotating Calipers',
        tier: 'advanced',
        summary: 'Andrew monotone chain, Graham scan, diameter of point sets, and closest pair of points.',
      },
      {
        id: 'geo-sweep-line',
        name: 'Geometric Sweep Line',
        tier: 'advanced',
        summary: 'Event-sorted vertical sweeps for skyline unions, rectangle area unions, and intersections.',
      },
    ],
    sources: ['CSES', 'VisuAlgo', 'USACO Guide', 'CP-Algorithms', 'NeetCode'],
    resources: [
      REF.cpAlgo('CP-Algorithms Geometry', 'geometry/basic-geometry.html'),
      REF.visualgo('VisuAlgo Computational Geometry', 'polygon'),
      REF.usaco('USACO Guide Geometry', 'plat/convex-hull'),
    ],
  },
];
