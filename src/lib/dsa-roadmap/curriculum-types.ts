/**
 * src/lib/dsa-roadmap/curriculum-types.ts
 *
 * Strongly typed curriculum schema for Praxis Topic Explorer.
 * Preserves backwards compatibility with legacy TopicNode / PracticeProblem
 * consumers while separating topic membership (parentId) from true
 * conceptual prerequisites (prerequisiteIds) and cross-topic links (relatedPatternIds).
 */

export type Difficulty = 'Easy' | 'Medium' | 'Hard';
export type TopicTier = 'basic' | 'intermediate' | 'advanced';
export type PatternTier = 'foundation' | 'intermediate' | 'advanced';

export type ProblemPlatform = 'leetcode' | 'cses' | 'atcoder' | 'geeksforgeeks';
export type VerificationStatus = 'verified' | 'unverified' | 'premium';

export type ResourceSource =
  | 'NeetCode'
  | 'Striver A2Z'
  | 'LeetCode'
  | 'GeeksforGeeks'
  | 'CP-Algorithms'
  | 'USACO Guide'
  | 'CSES'
  | 'AtCoder DP'
  | 'MIT 6.006'
  | 'VisuAlgo'
  | 'Open Data Structures';

export interface LearningResourceRef {
  title: string;
  url: string;
  source: ResourceSource;
  type: 'guide' | 'article' | 'course' | 'visualizer' | 'book' | 'problem-set';
}

export interface ComplexityInfo {
  time: string;
  space: string;
  note?: string;
}

export interface PracticeProblem {
  title: string;
  difficulty: Difficulty;
  url?: string;
  slug?: string;
  platform?: ProblemPlatform;
  /** Canonical cross-platform key, e.g. "leetcode:two-sum", "cses:1648", "atcoder:dp_a" */
  canonicalId?: string;
  sharedWith?: string[];
  verificationStatus?: VerificationStatus;
  isPremium?: boolean;
  /** External practice recommendations are never marked attempted automatically. */
  isExternalRecommendation?: boolean;
}

export interface TopicNode {
  id: string;
  name: string;
  level: 0 | 1 | 2;
  parentId?: string;
  tier?: TopicTier;
  patternTier?: PatternTier;
  icon?: string;
  summary?: string;
  /** True conceptual prerequisites only — kept strictly separate from parentId membership. */
  prerequisiteIds?: string[];
  /** Cross-topic canonical pattern links without duplicating pattern records. */
  relatedPatternIds?: string[];
  learningObjectives?: string[];
  complexity?: ComplexityInfo;
  problems: PracticeProblem[];
  resources?: LearningResourceRef[];
  sources?: ResourceSource[];
  verificationNotes?: string;
}

export interface ProposedDomain {
  id: string;
  name: string;
  status: 'proposed_not_enabled';
  rationale: string;
  proposedSubtopics: Array<{
    id: string;
    name: string;
    tier: PatternTier;
    summary: string;
  }>;
  sources: ResourceSource[];
  resources: LearningResourceRef[];
}

export interface CurriculumStats {
  mainTopics: number;
  subtopics: number;
  patternsByTier: Record<PatternTier, number>;
  totalProblemRefs: number;
  uniqueProblems: number;
  verifiedProblems: number;
  premiumProblems: number;
  unverifiedProblems: number;
  crossTopicLinks: number;
  prerequisiteEdges: number;
  proposedDomains: number;
}
