/**
 * Phase 1: Memory Foundation — Canonical Types & Contracts
 *
 * All retrieved memories represent personalized learning context and prior
 * observations—never proof of a current code failure.
 */

export type MemoryType =
  | 'short_term'
  | 'episodic'
  | 'semantic'
  | 'procedural'
  | 'preference'
  | 'progress';

export type MemorySource =
  | 'submission'
  | 'diagnosis'
  | 'chat'
  | 'user_correction'
  | 'bkt';

export type MemoryEvidenceType =
  | 'submission'
  | 'diagnosis'
  | 'failure_explanation'
  | 'code_diff'
  | 'user_statement'
  | 'bkt_observation';

export type MemoryJobType =
  | 'extract_from_chat'
  | 'extract_from_submission'
  | 'bkt_update'
  | 'consolidate';

export type MemoryAuditAction =
  | 'opt_in'
  | 'opt_out'
  | 'settings_update'
  | 'create'
  | 'update'
  | 'correct'
  | 'delete'
  | 'delete_all'
  | 'retrieve'
  | 'skip_tombstone';

export type MemoryProviderName = 'native_neon' | 'mem0_oss';

export interface MemoryEvidenceInput {
  evidenceType: MemoryEvidenceType;
  sourceId: string;
  problemSlug?: string | null;
  verdict?: string | null;
  summary: string;
  confidence?: number;
}

export interface MemoryEvidenceRecord extends MemoryEvidenceInput {
  id: string;
  memoryId: string;
  userId: string;
  createdAt: Date;
}

export interface StudentMemoryRecord {
  id: string;
  userId: string;
  memoryType: MemoryType;
  content: string;
  normalizedKey: string;
  metadata: Record<string, unknown>;
  confidence: number;
  importance: number;
  source: MemorySource;
  sourceId: string | null;
  embeddingModel: string;
  embeddingVector?: number[] | null;
  lastAccessedAt: Date;
  accessCount: number;
  isDeleted: boolean;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  evidences?: MemoryEvidenceRecord[];
}

export interface MemorySettingsRecord {
  id: string;
  userId: string;
  memoryEnabled: boolean;
  shortTermEnabled: boolean;
  episodicEnabled: boolean;
  semanticEnabled: boolean;
  proceduralEnabled: boolean;
  preferenceEnabled: boolean;
  progressEnabled: boolean;
  retentionDays: number;
  consentGivenAt: Date | null;
  consentVersion: string;
  lastDeletedAllAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MemoryCandidate {
  memoryType: MemoryType;
  content: string;
  normalizedKey: string;
  confidence: number;
  importance: number;
  source: MemorySource;
  sourceId?: string | null;
  metadata?: Record<string, unknown>;
  evidences: MemoryEvidenceInput[];
}

export interface RankedMemory {
  memory: StudentMemoryRecord;
  semanticScore: number;
  recencyScore: number;
  importanceScore: number;
  confidenceScore: number;
  finalScore: number;
  sanitizedContent: string;
  injectionFlagged: boolean;
}

export interface MemorySearchOptions {
  query: string;
  userId: string;
  limit?: number;
  memoryTypes?: MemoryType[];
  minSimilarity?: number;
  timeoutMs?: number;
  now?: Date;
}

export interface MemoryRetrievalResult {
  memories: RankedMemory[];
  provider: MemoryProviderName;
  enabled: boolean;
  degraded: boolean;
  fallbackReason?: string;
  latencyMs: number;
}

export interface MemoryHealthStatus {
  provider: MemoryProviderName;
  mem0Compatible: boolean;
  mem0Findings: string[];
  pgvectorEnabled: boolean;
  featureEnabled: boolean;
}

export interface Mem0CompatibilityReport {
  packageVersion: string;
  compatibleWithServerlessNeon: boolean;
  recommendedAdapter: MemoryProviderName;
  blockers: string[];
}

export interface MemorySettingsUpdateInput {
  memoryEnabled?: boolean;
  shortTermEnabled?: boolean;
  episodicEnabled?: boolean;
  semanticEnabled?: boolean;
  proceduralEnabled?: boolean;
  preferenceEnabled?: boolean;
  progressEnabled?: boolean;
  retentionDays?: number;
  consentVersion?: string;
}

export interface MemoryUpsertResult {
  action: 'created' | 'merged' | 'skipped_disabled' | 'skipped_tombstone' | 'skipped_validation' | 'skipped_quota';
  memory?: StudentMemoryRecord;
  reason?: string;
}
