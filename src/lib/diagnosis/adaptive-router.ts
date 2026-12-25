/**
 * src/lib/diagnosis/adaptive-router.ts
 *
 * Adaptive Query Routing and Bounded Self-Correction Engine.
 * Routes between internal failure intelligence, external GitHub/CSV knowledge,
 * and concept graphs ONLY when justified by the query/decision.
 */

import { defaultExternalRetriever, type ExternalEvidenceItem } from '@/lib/rag/external-retrieval';
import { defaultSkillInference, type InferredSkillProfile } from './skill-inference';
import { DynamicGraphGenerator } from './graph-generator';
import type { StructuredDiagram } from '@/types/diagnosis-graph';
import type { InterpretedQuery } from './query-interpreter';

export type AdaptiveRouteTarget =
  | 'personal_failure'
  | 'external_company_dsa'
  | 'concept_and_algorithm'
  | 'combined_learning'
  | 'algorithm_visualization';

export interface AdaptiveRoutingDecision {
  target: AdaptiveRouteTarget;
  inferredSkill: InferredSkillProfile;
  companyTag?: string;
  wantsVisualization: boolean;
  routingReason: string;
}

export interface BoundedRetrievalResult {
  evidenceItems: ExternalEvidenceItem[];
  diagram: StructuredDiagram | null;
  correctionCycles: number;
  isAdequate: boolean;
  uncertaintyNotice?: string;
}

export class AdaptiveQueryRouter {
  /**
   * Determine optimal knowledge route based on query intent and inferred skill
   */
  static async routeQuery(
    userQuery: string,
    interpreted: InterpretedQuery,
    userId: string
  ): Promise<AdaptiveRoutingDecision> {
    const q = (userQuery || '').toLowerCase();

    // 1. Infer skill dynamically
    const inferredSkill = await defaultSkillInference.inferProficiency(userId);

    // 2. Detect company names
    const companies = ['amazon', 'google', 'meta', 'apple', 'microsoft', 'bloomberg', 'uber', 'linkedin', 'netflix'];
    const detectedCompany = companies.find((c) => new RegExp(`\\b${c}\\b`, 'i').test(q));
    const companyTag = detectedCompany ? detectedCompany.charAt(0).toUpperCase() + detectedCompany.slice(1) : undefined;

    // 3. Detect visualization intent
    const wantsVisualization = DynamicGraphGenerator.shouldGenerateDiagram(userQuery, interpreted);

    // 4. Determine routing target
    let target: AdaptiveRouteTarget = 'concept_and_algorithm';
    let routingReason = 'Algorithmic concept analysis';

    if (
      q.includes('my failure') ||
      q.includes('my solution') ||
      q.includes('my code') ||
      q.includes('why did i fail') ||
      q.includes('last wrong submission') ||
      q.includes('my mistakes') ||
      q.includes('what problems have i solved') ||
      q.includes('have i solved')
    ) {
      target = 'personal_failure';
      routingReason = 'Prioritizing internal personal failure intelligence and submission history.';
    } else if (companyTag && (q.includes('question') || q.includes('interview') || q.includes('dsa') || q.includes('common'))) {
      target = 'external_company_dsa';
      routingReason = `Routing to external knowledge RAG for ${companyTag} interview questions and CSV datasets.`;
    } else if (wantsVisualization) {
      target = 'algorithm_visualization';
      routingReason = 'Routing to algorithmic diagram visualization.';
    } else if (q.includes('recommend') || q.includes('practise') || q.includes('practice') || q.includes('study') || q.includes('next')) {
      target = 'combined_learning';
      routingReason = 'Combining personal weakness profile with external DSA practice recommendations.';
    }

    return {
      target,
      inferredSkill,
      companyTag,
      wantsVisualization,
      routingReason,
    };
  }

  /**
   * Execute bounded external dataset retrieval with self-correction.
   * Never falls back to querying "General" to avoid pulling unrelated problems.
   */
  static async retrieveWithSelfCorrection(
    userQuery: string,
    interpreted: InterpretedQuery,
    decision: AdaptiveRoutingDecision,
    maxCycles: number = 2,
    options?: {
      excludeSlugs?: string[];
      topicHints?: string[];
      skipExternalRetrieval?: boolean;
    }
  ): Promise<BoundedRetrievalResult> {
    const topicHints =
      options?.topicHints && options.topicHints.length > 0
        ? options.topicHints
        : interpreted.mainTopic && interpreted.mainTopic !== 'General'
          ? [interpreted.mainTopic]
          : undefined;

    let items: ExternalEvidenceItem[] = [];
    let correctionCycles = 0;
    let isAdequate = false;

    if (!options?.skipExternalRetrieval) {
      let currentQuery = userQuery;
      let currentFilters: import('@/lib/rag/external-retrieval').ExternalRetrievalFilters = {
        company: decision.companyTag,
        topics: topicHints,
        excludeSlugs: options?.excludeSlugs,
        limit: 5,
        minSimilarity: 0.25,
      };

      for (let cycle = 0; cycle <= maxCycles; cycle++) {
        items = await defaultExternalRetriever.retrieve(currentQuery, currentFilters);

        const mainTopicLower = (interpreted.mainTopic || '').toLowerCase();
        const hasTopicOrCompanyMatch = items.some(
          (item) =>
            (decision.companyTag && item.companies.some((c) => c.toLowerCase() === decision.companyTag!.toLowerCase())) ||
            (topicHints &&
              topicHints.some((hint) =>
                item.topics.some((t) => t.toLowerCase().includes(hint.toLowerCase()))
              )) ||
            (mainTopicLower !== 'general' &&
              (item.topics.some((t) => t.toLowerCase().includes(mainTopicLower)) ||
                item.problemTitle.toLowerCase().includes(mainTopicLower)))
        );

        const hasHighRelevance = items.some((item) => item.relevanceScore >= 50);

        if (items.length > 0 && (hasTopicOrCompanyMatch || hasHighRelevance)) {
          isAdequate = true;
          break;
        }

        // Only reformulate when we have a real non-"General" topic or weakness hint
        if (cycle < maxCycles && topicHints && topicHints.length > 0) {
          correctionCycles++;
          if (cycle === 0) {
            currentFilters = {
              company: undefined,
              topics: topicHints,
              excludeSlugs: options?.excludeSlugs,
              limit: 5,
              minSimilarity: 0.25,
            };
            currentQuery = topicHints.join(' ');
          } else {
            currentFilters = {
              excludeSlugs: options?.excludeSlugs,
              limit: 5,
              minSimilarity: 0.30,
            };
            currentQuery = topicHints[0]!;
          }
        } else {
          break;
        }
      }

      if (!isAdequate) {
        // Do not return low-confidence unrelated external records
        items = [];
      }
    }

    // Generate dynamic diagram only when helpful (Interactive Canvas / Mermaid preserved untouched)
    let diagram: StructuredDiagram | null = null;
    if (
      decision.wantsVisualization ||
      decision.target === 'algorithm_visualization' ||
      DynamicGraphGenerator.shouldGenerateDiagram(userQuery, interpreted)
    ) {
      diagram = DynamicGraphGenerator.generateDiagram(
        userQuery,
        interpreted,
        items,
        decision.inferredSkill
      );
    }

    let uncertaintyNotice: string | undefined = undefined;
    if (!options?.skipExternalRetrieval && (!isAdequate || items.length === 0)) {
      uncertaintyNotice =
        'Direct external repository records for this exact combination are limited. Providing verified conceptual fundamentals without asserting unverified company interview frequency.';
    } else if (decision.companyTag && items.some((i) => !i.isCompanyVerified)) {
      uncertaintyNotice = `Company tags for ${decision.companyTag} are community-reported dataset entries rather than official verified disclosures.`;
    }

    return {
      evidenceItems: items,
      diagram,
      correctionCycles,
      isAdequate,
      uncertaintyNotice,
    };
  }
}
