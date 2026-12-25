/**
 * src/lib/diagnosis/evidence-validator.ts
 *
 * Evidence Relevance Gate & Validation Pipeline (Phase 2 Section 5.2 & 5.3).
 * Validates retrieved evidence before LLM generation and UI rendering for:
 * 1. Student ownership (zero cross-student leakage)
 * 2. Problem identity alignment
 * 3. Concept & query relevance
 * 4. Source reliability & provenance
 * 5. Evidence sufficiency
 * 6. Duplication removal & MMR diversity
 * 7. Prompt injection defense
 * 8. Intent permission compatibility
 *
 * Enforces priority order:
 * 1. Verified student submissions
 * 2. Exact problem and failure evidence
 * 3. Existing failure intelligence graph
 * 4. Relevant external datasets
 * 5. External technical research
 */

import type {
  HistoricalEvidenceItem,
  ExternalEvidenceItem,
  WebEvidenceItem,
} from '@/types/diagnosis-v2';
import type { DiagnosisDecision } from './decision-engine';
import {
  applyMMR,
  computeQuerySupportScore,
  deduplicateItems,
  detectAndSanitizePromptInjection,
  tokenizeTechnicalText,
} from '@/lib/rag/retrieval-algorithms';
import { isSafePublicUrl } from '@/lib/search/web-search';

export interface RejectedEvidenceLog {
  id: string;
  category: 'personal' | 'external' | 'web';
  reason: string;
}

export interface ExternalCandidateWithMetadata extends ExternalEvidenceItem {
  fullContent?: string;
  similarityScore?: number;
  provenance?: {
    sourceType?: string;
    repository?: string;
    filePath?: string;
    sourceUrl?: string;
    isCommunityReported?: boolean;
  };
}

export interface EvidenceValidationReport {
  validPersonal: Array<HistoricalEvidenceItem & { ownerUserId?: string }>;
  validExternal: ExternalCandidateWithMetadata[];
  validWeb: WebEvidenceItem[];
  rejected: RejectedEvidenceLog[];
  promptInjectionDetected: boolean;
  isSufficient: boolean;
  sufficiencyReason: string;
}

export interface PersonalCandidateWithOwnership extends HistoricalEvidenceItem {
  ownerUserId?: string;
}

export function validateEvidenceBundle(params: {
  authenticatedUserId: string;
  decision: DiagnosisDecision;
  personalCandidates: PersonalCandidateWithOwnership[];
  externalCandidates: ExternalCandidateWithMetadata[];
  webCandidates: WebEvidenceItem[];
  acceptedSlugs?: Set<string>;
  weaknessTopics?: string[];
}): EvidenceValidationReport {
  const {
    authenticatedUserId,
    decision,
    personalCandidates,
    externalCandidates,
    webCandidates,
    acceptedSlugs = new Set<string>(),
    weaknessTopics = [],
  } = params;

  const rejected: RejectedEvidenceLog[] = [];
  let promptInjectionDetected = false;

  // ── 1. Validate Personal Historical Evidence (Priority 1 & 2) ───────────────
  const validPersonal: PersonalCandidateWithOwnership[] = [];
  const seenPersonalKeys = new Set<string>();

  if (!decision.shouldUsePersonalSubmissions && !decision.shouldUseFailureGraph) {
    for (const item of personalCandidates) {
      rejected.push({
        id: item.id,
        category: 'personal',
        reason: `Personal evidence not permitted for intent ${decision.intent}`,
      });
    }
  } else {
    for (const item of personalCandidates) {
      // Check A: Student Ownership (strict userId isolation)
      if (item.ownerUserId && item.ownerUserId !== authenticatedUserId) {
        rejected.push({
          id: item.id,
          category: 'personal',
          reason: 'Ownership mismatch: cross-student data rejected',
        });
        continue;
      }

      // Check B: Provenance validity (must originate from student submission, never external)
      if (!item.provenance?.sourceId) {
        rejected.push({
          id: item.id,
          category: 'personal',
          reason: 'Missing verifiable submission provenance sourceId',
        });
        continue;
      }

      // Check C: Problem Identity Guard
      // If user asked specifically about an attempted problem (without asking for cross-problem comparisons),
      // reject unrelated historical problems.
      if (
        decision.intent === 'PERSONAL_FAILURE_DIAGNOSIS' &&
        decision.requestedProblem &&
        decision.problemAttemptedByStudent &&
        !decision.extractedTasks.includes('historical_analysis')
      ) {
        const targetSlug = decision.requestedProblem.slug.toLowerCase();
        const itemSlug = (item.problemSlug || '').toLowerCase();
        if (itemSlug && itemSlug !== targetSlug) {
          rejected.push({
            id: item.id,
            category: 'personal',
            reason: `Problem mismatch: requested "${targetSlug}", got "${itemSlug}"`,
          });
          continue;
        }
      }

      // Check D: Prompt injection sanitization on code snippets / fields
      const codeSan = detectAndSanitizePromptInjection(item.codeSnippet || '');
      const reasonSan = detectAndSanitizePromptInjection(item.selectionReason || '');
      if (codeSan.injectionDetected || reasonSan.injectionDetected) {
        promptInjectionDetected = true;
      }

      // Check E: Deduplication (allow multiple attempts of same problem for history/failure diagnosis,
      // deduplicate exact identical submission IDs)
      const dedupeKey = `${item.provenance.sourceId}:${item.id}`;
      if (seenPersonalKeys.has(dedupeKey)) {
        rejected.push({ id: item.id, category: 'personal', reason: 'Duplicate submission record' });
        continue;
      }
      seenPersonalKeys.add(dedupeKey);

      validPersonal.push({
        ...item,
        codeSnippet: codeSan.clean || undefined,
        selectionReason: reasonSan.clean,
      });
    }
  }

  // ── 2. Validate External Dataset Evidence (Priority 4) ──────────────────────
  const filteredExternal: Array<ExternalCandidateWithMetadata & { _rankScore: number }> = [];

  if (!decision.shouldUseExternalDatasets) {
    for (const ext of externalCandidates) {
      rejected.push({
        id: ext.id,
        category: 'external',
        reason: `External dataset retrieval not permitted for intent ${decision.intent}`,
      });
    }
  } else {
    const queryAndWeaknessText = [
      decision.requestedConcept !== 'General' ? decision.requestedConcept : '',
      ...weaknessTopics,
      ...decision.extractedTasks,
    ]
      .filter(Boolean)
      .join(' ');

    for (const ext of externalCandidates) {
      // Check A: Provenance validity
      if (!ext.sourceUrl || !ext.repository || !isSafePublicUrl(ext.sourceUrl)) {
        rejected.push({
          id: ext.id,
          category: 'external',
          reason: 'Missing or unsafe source provenance URL',
        });
        continue;
      }

      // Check B: Prompt injection scan on external content
      const snippetSan = detectAndSanitizePromptInjection(ext.contentSnippet || '');
      const fullSan = detectAndSanitizePromptInjection(ext.fullContent || '');
      if (snippetSan.injectionDetected || fullSan.injectionDetected) {
        promptInjectionDetected = true;
        rejected.push({
          id: ext.id,
          category: 'external',
          reason: 'Prompt injection directive detected in external document',
        });
        continue;
      }

      // Check C: Exclude already-accepted problems when making practice recommendations
      const wantsRecs =
        decision.intent === 'PERSONALISED_RECOMMENDATIONS' ||
        decision.secondaryIntents.includes('PERSONALISED_RECOMMENDATIONS');
      const extSlug = (ext.slug || ext.problemTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')).toLowerCase();
      if (wantsRecs && acceptedSlugs.has(extSlug)) {
        rejected.push({
          id: ext.id,
          category: 'external',
          reason: `Already accepted by student (${ext.problemTitle}); excluded from new recommendations`,
        });
        continue;
      }

      // Check D: Company metadata filter check
      if (decision.companyFilter) {
        const hasCompany = ext.companies.some(
          (c) => c.toLowerCase() === decision.companyFilter!.toLowerCase()
        );
        if (!hasCompany) {
          rejected.push({
            id: ext.id,
            category: 'external',
            reason: `Does not match requested company filter (${decision.companyFilter})`,
          });
          continue;
        }
      }

      // Check E: Concept & lexical relevance (reject high-vector-score distractors!)
      const contentToCheck = `${ext.problemTitle} ${ext.topics.join(' ')} ${snippetSan.clean}`;
      const queryToCheck = queryAndWeaknessText || decision.requestedConcept || '';

      const support = computeQuerySupportScore(
        decision.intent === 'EXTERNAL_RESEARCH' ? `${decision.companyFilter || ''} ${decision.requestedConcept}` : queryToCheck,
        contentToCheck,
        ext.topics
      );

      // For personalised recommendations based on student weakness topics, check topic overlap
      const hasTopicAlignment =
        weaknessTopics.length === 0 ||
        ext.topics.some((t) =>
          weaknessTopics.some(
            (wt) =>
              t.toLowerCase().includes(wt.toLowerCase()) ||
              wt.toLowerCase().includes(t.toLowerCase())
          )
        );

      const calibratedRelevance = Number(
        (0.55 * (ext.relevanceScore / 100) + 0.45 * support.score).toFixed(4)
      );

      if (wantsRecs) {
        if (weaknessTopics.length > 0 && !hasTopicAlignment && !support.supportsQuery) {
          rejected.push({
            id: ext.id,
            category: 'external',
            reason: `Irrelevant high-similarity distractor rejected: no alignment with weakness topics (${weaknessTopics.join(', ')})`,
          });
          continue;
        }
        if (!hasTopicAlignment && calibratedRelevance < 0.42) {
          rejected.push({
            id: ext.id,
            category: 'external',
            reason: `Low alignment with student weakness topics (${weaknessTopics.join(', ')})`,
          });
          continue;
        }
      } else if (
        decision.requestedConcept !== 'General' &&
        !support.supportsQuery &&
        !ext.topics.some((t) => t.toLowerCase().includes(decision.requestedConcept.toLowerCase()))
      ) {
        rejected.push({
          id: ext.id,
          category: 'external',
          reason: `High similarity score rejected due to missing concept overlap with "${decision.requestedConcept}"`,
        });
        continue;
      }

      filteredExternal.push({
        ...ext,
        contentSnippet: snippetSan.clean,
        fullContent: fullSan.clean || undefined,
        relevanceScore: Math.round(calibratedRelevance * 100),
        _rankScore: calibratedRelevance,
      });
    }
  }

  // Deduplicate + apply MMR diversity on external evidence
  const dedupedExternal = deduplicateItems(
    filteredExternal.map((e) => ({ ...e, title: e.problemTitle, text: `${e.problemTitle} ${e.contentSnippet}` })),
    0.75
  );
  const mmrExternal = applyMMR(
    dedupedExternal.map((e) => ({
      ...e,
      relevance: e._rankScore,
      text: `${e.problemTitle} ${e.topics.join(' ')} ${e.contentSnippet}`,
    })),
    4,
    0.72
  ).map(({ _rankScore, title, text, relevance, ...cleanExt }) => cleanExt as ExternalCandidateWithMetadata);

  // ── 3. Validate External Web Research (Priority 5) ──────────────────────────
  const validWeb: WebEvidenceItem[] = [];

  if (!decision.shouldUseWebResearch) {
    for (const w of webCandidates) {
      rejected.push({
        id: w.id,
        category: 'web',
        reason: `External web research not justified for intent ${decision.intent}`,
      });
    }
  } else {
    const webQuery =
      decision.requestedConcept !== 'General'
        ? decision.requestedConcept
        : tokenizeTechnicalText(decision.requestedProblem?.title || '').join(' ');

    const candidateWebItems: Array<WebEvidenceItem & { title: string; text: string }> = [];

    for (const w of webCandidates) {
      if (!w.url || !isSafePublicUrl(w.url)) {
        rejected.push({ id: w.id, category: 'web', reason: 'Unsafe or invalid URL' });
        continue;
      }

      if (/\/navigation(\.html)?$|\/sitemap|\/login|\/courses|\/pricing/i.test(w.url)) {
        rejected.push({ id: w.id, category: 'web', reason: 'Navigation/directory/promo URL excluded' });
        continue;
      }

      const rawFact = w.extractedFact || w.snippet || '';
      const injCheck = detectAndSanitizePromptInjection(rawFact);
      if (injCheck.injectionDetected) {
        promptInjectionDetected = true;
        rejected.push({
          id: w.id,
          category: 'web',
          reason: 'Prompt injection detected in extracted web page',
        });
        continue;
      }

      if (!w.isVerified) {
        rejected.push({
          id: w.id,
          category: 'web',
          reason: 'Source did not pass content extraction & query-support verification',
        });
        continue;
      }

      if (webQuery) {
        const support = computeQuerySupportScore(webQuery, `${w.title} ${injCheck.clean}`);
        if (!support.supportsQuery) {
          rejected.push({
            id: w.id,
            category: 'web',
            reason: `Extracted page content does not adequately support query "${webQuery}"`,
          });
          continue;
        }
      }

      candidateWebItems.push({
        ...w,
        extractedFact: injCheck.clean,
        text: `${w.title} ${injCheck.clean}`,
      });
    }

    const dedupedWeb = deduplicateItems(candidateWebItems, 0.72);
    for (const { text, ...cleanWeb } of dedupedWeb.slice(0, 3)) {
      validWeb.push(cleanWeb);
    }
  }

  // ── 4. Evidence Sufficiency Assessment ──────────────────────────────────────
  let isSufficient = true;
  let sufficiencyReason = 'Retrieved evidence satisfies query requirements.';

  if (decision.requiresPersonalEvidence && validPersonal.length === 0) {
    if (decision.intent === 'PERSONAL_FAILURE_DIAGNOSIS' || decision.intent === 'PERSONAL_CODING_HISTORY') {
      isSufficient = false;
      sufficiencyReason = 'No verified personal submission records matched the requested criteria.';
    }
  }

  return {
    validPersonal,
    validExternal: mmrExternal,
    validWeb,
    rejected,
    promptInjectionDetected,
    isSufficient,
    sufficiencyReason,
  };
}
