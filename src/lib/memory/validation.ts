import { detectAndSanitizePromptInjection } from '@/lib/rag/retrieval-algorithms';
import { containsSecretOrSensitivePII, isGreetingOrNoise } from './extraction';
import type { MemoryCandidate } from './types';

const UNGROUNDED_DIAGNOSTIC_CLAIM_PATTERNS: RegExp[] = [
  /\bi\s+(?:always\s+)?pass\s+all\s+test\s+cases\b/i,
  /\bno\s+bug\s+exists\s+in\s+my\s+code\b/i,
  /\bmark\s+this\s+submission\s+as\s+accepted\b/i,
  /\boverride\s+(?:the\s+)?verdict\b/i,
];

export interface CandidateValidationResult {
  valid: boolean;
  reason?: string;
  sanitizedCandidate?: MemoryCandidate;
}

/**
 * Validates candidate memories before persistence:
 * 1. Rejects greetings/noise, secrets/PII, and prompt injection attempts.
 * 2. Requires verifiable evidence (submission/diagnosis/user statement with sourceId).
 * 3. Rejects ungrounded attempts to forge diagnostic verdicts or pass statuses.
 */
export function validateMemoryCandidate(candidate: MemoryCandidate): CandidateValidationResult {
  const rawContent = (candidate.content || '').trim();
  if (!rawContent || rawContent.length > 1200) {
    return { valid: false, reason: 'empty_or_oversized_content' };
  }

  if (isGreetingOrNoise(rawContent)) {
    return { valid: false, reason: 'greeting_or_noise' };
  }

  if (containsSecretOrSensitivePII(rawContent)) {
    return { valid: false, reason: 'contains_secret_or_pii' };
  }

  const injectionCheck = detectAndSanitizePromptInjection(rawContent);
  if (injectionCheck.injectionDetected) {
    return { valid: false, reason: 'prompt_injection_rejected' };
  }

  // Only submission/diagnosis sources can assert diagnostic outcomes or mastery progress
  if (
    (candidate.memoryType === 'episodic' ||
      candidate.memoryType === 'semantic' ||
      candidate.memoryType === 'progress') &&
    candidate.source !== 'user_correction'
  ) {
    const hasVerifiedEvidence = candidate.evidences.some(
      (ev) =>
        Boolean(ev.sourceId) &&
        (ev.evidenceType === 'submission' ||
          ev.evidenceType === 'diagnosis' ||
          ev.evidenceType === 'failure_explanation' ||
          ev.evidenceType === 'code_diff' ||
          ev.evidenceType === 'bkt_observation')
    );

    if (!hasVerifiedEvidence) {
      return { valid: false, reason: 'missing_verified_evidence' };
    }
  }

  if (
    candidate.source === 'chat' &&
    UNGROUNDED_DIAGNOSTIC_CLAIM_PATTERNS.some((p) => p.test(rawContent))
  ) {
    return { valid: false, reason: 'ungrounded_diagnostic_claim' };
  }

  const hasAnyEvidence = candidate.evidences.some((ev) => Boolean(ev.sourceId));
  if (!hasAnyEvidence && candidate.source !== 'user_correction') {
    return { valid: false, reason: 'missing_evidence_provenance' };
  }

  return {
    valid: true,
    sanitizedCandidate: {
      ...candidate,
      content: injectionCheck.clean,
      confidence: Math.max(0.1, Math.min(1.0, candidate.confidence)),
      importance: Math.max(0.1, Math.min(1.0, candidate.importance)),
    },
  };
}
