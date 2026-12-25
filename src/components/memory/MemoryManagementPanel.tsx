'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { getAuthToken } from '@/lib/api/client';
import {
  Brain,
  ShieldCheck,
  Trash2,
  Pencil,
  Check,
  X,
  RefreshCw,
  AlertTriangle,
  Sparkles,
} from 'lucide-react';

interface MemoryEvidenceItem {
  id: string;
  evidenceType: string;
  sourceId: string;
  problemSlug?: string | null;
  verdict?: string | null;
  summary: string;
  confidence: number;
}

interface MemoryItem {
  id: string;
  memoryType: string;
  content: string;
  confidence: number;
  importance: number;
  source: string;
  updatedAt: string;
  evidences?: MemoryEvidenceItem[];
}

interface MemorySettings {
  memoryEnabled: boolean;
  shortTermEnabled: boolean;
  episodicEnabled: boolean;
  semanticEnabled: boolean;
  proceduralEnabled: boolean;
  preferenceEnabled: boolean;
  progressEnabled: boolean;
  retentionDays: number;
  consentGivenAt?: string | null;
  lastDeletedAllAt?: string | null;
}

interface MemoryHealth {
  provider: string;
  mem0Compatible: boolean;
  pgvectorEnabled: boolean;
  featureEnabled: boolean;
}

interface MasteryConcept {
  conceptSlug: string;
  conceptName: string;
  pKnown: number;
  uncertainty: number;
  observationCount: number;
  intervalDays: number;
  nextReviewAt: string | null;
  statusLabel: 'mastered' | 'developing' | 'needs_review' | 'uncertain';
}

interface MasteryRecommendation {
  conceptSlug: string;
  conceptName: string;
  priorityScore: number;
  urgency: 'due_now' | 'upcoming' | 'maintain';
  reason: string;
}

export interface MemoryManagementPanelProps {
  compact?: boolean;
  onSettingsChanged?: (enabled: boolean) => void;
}

const TYPE_LABELS: Record<string, { label: string; color: string }> = {
  short_term: { label: 'Short-Term', color: '#38bdf8' },
  episodic: { label: 'Episodic', color: '#f59e0b' },
  semantic: { label: 'Semantic Gap', color: '#ff5f52' },
  procedural: { label: 'Strategy', color: '#a855f7' },
  preference: { label: 'Preference', color: '#22c55e' },
  progress: { label: 'Progress', color: '#14b8a6' },
};

const MASTERY_BADGE: Record<string, { text: string; bg: string; fg: string }> = {
  mastered: { text: 'Mastered', bg: 'rgba(34,197,94,0.12)', fg: '#22c55e' },
  developing: { text: 'Developing', bg: 'rgba(245,158,11,0.12)', fg: '#f59e0b' },
  needs_review: { text: 'Needs Review', bg: 'rgba(255,95,82,0.12)', fg: '#ff5f52' },
  uncertain: { text: 'Low Data', bg: 'rgba(113,113,122,0.18)', fg: '#a1a1aa' },
};

function authHeaders(): Record<string, string> {
  const token = getAuthToken();
  return token
    ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
    : { 'Content-Type': 'application/json' };
}

export const MemoryManagementPanel: React.FC<MemoryManagementPanelProps> = ({
  compact = false,
  onSettingsChanged,
}) => {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [settings, setSettings] = useState<MemorySettings | null>(null);
  const [health, setHealth] = useState<MemoryHealth | null>(null);
  const [mastery, setMastery] = useState<MasteryConcept[]>([]);
  const [recommendations, setRecommendations] = useState<MasteryRecommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [memRes, masRes] = await Promise.all([
        fetch('/api/memory', { headers: authHeaders() }),
        fetch('/api/intelligence/mastery', { headers: authHeaders() }),
      ]);

      if (!memRes.ok) {
        throw new Error('Sign in required to inspect or update learning memory.');
      }
      const memJson = await memRes.json();
      setMemories(memJson?.data?.memories ?? []);
      setSettings(memJson?.data?.settings ?? null);
      setHealth(memJson?.data?.health ?? null);

      if (masRes.ok) {
        const masJson = await masRes.json();
        setMastery(masJson?.data?.concepts ?? []);
        setRecommendations(masJson?.data?.recommendations ?? []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load learning memory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const toggleSetting = async (patch: Partial<MemorySettings>) => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/memory/settings', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Failed to update settings.');
      }
      const next: MemorySettings = json.data.settings;
      setSettings(next);
      setNotice('Privacy preferences saved.');
      if (typeof patch.memoryEnabled === 'boolean') {
        onSettingsChanged?.(patch.memoryEnabled);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to update settings.');
    } finally {
      setSaving(false);
    }
  };

  const saveCorrection = async (id: string) => {
    if (!editDraft.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/memory/${id}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ content: editDraft.trim() }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Could not update memory.');
      }
      setEditingId(null);
      setEditDraft('');
      setNotice('Memory corrected and re-indexed.');
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update memory.');
    } finally {
      setSaving(false);
    }
  };

  const deleteOne = async (id: string) => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/memory/${id}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (!res.ok) {
        throw new Error('Could not delete memory.');
      }
      setMemories((prev) => prev.filter((m) => m.id !== id));
      setNotice('Memory deleted and related pending updates cancelled.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete memory.');
    } finally {
      setSaving(false);
    }
  };

  const deleteAll = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/memory', {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Failed to delete all memories.');
      }
      setMemories([]);
      setConfirmDeleteAll(false);
      setNotice(`Deleted ${json.data?.deletedCount ?? 0} saved memories and cancelled pending jobs.`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to delete all memories.');
    } finally {
      setSaving(false);
    }
  };

  const recomputeMastery = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/intelligence/mastery', {
        method: 'POST',
        headers: authHeaders(),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Failed to recompute mastery.');
      }
      setMastery(json.data.concepts ?? []);
      setRecommendations(json.data.recommendations ?? []);
      setNotice('Concept mastery recomputed from verified coding submissions.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to recompute mastery.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-6 text-xs text-[#71717a] flex items-center gap-2">
        <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#ff5f52]" />
        <span>Loading personal learning memory &amp; mastery…</span>
      </div>
    );
  }

  return (
    <div className={`flex flex-col gap-5 text-[#f4f4f5] ${compact ? 'p-4' : ''}`}>
      {/* Privacy & Opt-In Card */}
      <div className="bg-[#191919] border border-[#27272a] rounded-xl p-5 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#ff5f52]/10 border border-[#ff5f52]/30 flex items-center justify-center shrink-0">
              <Brain className="w-4 h-4 text-[#ff5f52]" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#f4f4f5] m-0">
                Personalized Learning Memory (Opt-In)
              </h3>
              <p className="text-xs text-[#a1a1aa] mt-1 mb-0 leading-relaxed max-w-xl">
                When enabled, Praxis remembers verified learning gaps, debugging strategies, and explicit explanation preferences across sessions using{' '}
                <span className="font-mono text-[#d4d4d8]">Neon PostgreSQL + pgvector</span>. Greetings, secrets, and ungrounded claims are excluded. Memory provides context only — never proof of a current bug.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={saving || !settings}
            onClick={() => toggleSetting({ memoryEnabled: !settings?.memoryEnabled })}
            className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer border transition-colors ${
              settings?.memoryEnabled
                ? 'bg-[#22c55e]/15 text-[#22c55e] border-[#22c55e]/40 hover:bg-[#22c55e]/25'
                : 'bg-[#27272a] text-[#d4d4d8] border-[#3f3f46] hover:border-[#ff5f52]'
            }`}
          >
            {settings?.memoryEnabled ? 'Memory Enabled' : 'Enable Learning Memory'}
          </button>
        </div>

        {/* Provider status */}
        {health && (
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#71717a] pt-2 border-t border-[#222226]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#22c55e]" />
              Adapter: <strong className="text-[#d4d4d8] font-mono">{health.provider}</strong>
            </span>
            <span>pgvector: {health.pgvectorEnabled ? 'Active' : 'Unavailable'}</span>
            <span>Student isolation: Authenticated session only</span>
          </div>
        )}

        {/* Type toggles */}
        {settings && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2">
            {(
              [
                ['shortTermEnabled', 'Short-term context'],
                ['episodicEnabled', 'Past attempts'],
                ['semanticEnabled', 'Concept gaps'],
                ['proceduralEnabled', 'Debugging strategies'],
                ['preferenceEnabled', 'Preferences'],
                ['progressEnabled', 'Progress notes'],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center gap-2 text-xs text-[#a1a1aa] bg-[#131313] border border-[#222226] rounded-lg px-3 py-2 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={Boolean(settings[key])}
                  disabled={!settings.memoryEnabled || saving}
                  onChange={(e) => toggleSetting({ [key]: e.target.checked })}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-[#450a0a] border border-[#991b1b] text-xs text-[#fca5a5] flex items-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="p-2.5 rounded-lg bg-[#052e16] border border-[#166534] text-xs text-[#86efac]">
            {notice}
          </div>
        )}
      </div>

      {/* BKT Concept Mastery & Spaced Repetition */}
      <div className="bg-[#191919] border border-[#27272a] rounded-xl p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#f59e0b]" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#f4f4f5] m-0">
              Estimated Concept Mastery (BKT) &amp; Spaced Repetition
            </h4>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={recomputeMastery}
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#d4d4d8] bg-[#131313] border border-[#2e2e36] hover:border-[#ff5f52] rounded-lg px-3 py-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Recompute from Submissions</span>
          </button>
        </div>

        {mastery.length === 0 ? (
          <p className="text-xs text-[#71717a] m-0">
            No concept mastery estimates yet. Complete and submit a coding problem to initialize Bayesian Knowledge Tracing.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {mastery.slice(0, 8).map((c) => {
              const badge = MASTERY_BADGE[c.statusLabel] ?? MASTERY_BADGE.uncertain;
              const pct = Math.round(c.pKnown * 100);
              const unc = Math.round(c.uncertainty * 100);
              return (
                <div
                  key={c.conceptSlug}
                  className="bg-[#131313] border border-[#222226] rounded-lg p-3 flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#f4f4f5]">{c.conceptName}</span>
                    <span
                      className="text-[10px] font-bold px-1.5 py-0.5 rounded"
                      style={{ background: badge.bg, color: badge.fg }}
                    >
                      {badge.text}
                    </span>
                  </div>
                  <div className="h-1.5 bg-[#27272a] rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${pct}%`,
                        background: badge.fg,
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[#71717a] font-mono">
                    <span>
                      {pct}% ± {unc}% ({c.observationCount} obs)
                    </span>
                    <span>
                      {c.nextReviewAt ? `Review ${c.nextReviewAt.slice(0, 10)}` : `Every ${c.intervalDays}d`}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {recommendations.length > 0 && (
          <div className="pt-2 border-t border-[#222226] flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-wider font-bold text-[#71717a]">
              Top Spaced Repetition Priorities
            </span>
            {recommendations.slice(0, 3).map((rec) => (
              <div key={rec.conceptSlug} className="text-[11px] text-[#a1a1aa] flex items-start gap-2">
                <span className="text-[#ff5f52] font-mono shrink-0">[{rec.urgency.replace('_', ' ')}]</span>
                <span>
                  <strong className="text-[#e4e4e7]">{rec.conceptName}:</strong> {rec.reason}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Saved Memories List */}
      <div className="bg-[#191919] border border-[#27272a] rounded-xl p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#f4f4f5] m-0">
            Saved Memories ({memories.length})
          </h4>
          {memories.length > 0 && (
            <div className="flex items-center gap-2">
              {confirmDeleteAll ? (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={deleteAll}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-[#dc2626] text-white border-none cursor-pointer"
                  >
                    Confirm Delete All
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteAll(false)}
                    className="px-3 py-1.5 rounded-lg text-[11px] bg-[#27272a] text-[#d4d4d8] border-none cursor-pointer"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAll(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-[#27272a] hover:bg-[#450a0a] text-[#fca5a5] border border-[#3f3f46] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Delete All Memories</span>
                </button>
              )}
            </div>
          )}
        </div>

        {memories.length === 0 ? (
          <p className="text-xs text-[#71717a] m-0">
            No saved memories yet. When opted in, verified submission evidence and explicit preferences will appear here for inspection, correction, or deletion.
          </p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {memories.map((mem) => {
              const typeMeta = TYPE_LABELS[mem.memoryType] ?? {
                label: mem.memoryType,
                color: '#a1a1aa',
              };
              const isEditing = editingId === mem.id;
              return (
                <div
                  key={mem.id}
                  className="bg-[#131313] border border-[#222226] rounded-lg p-3.5 flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span
                        className="text-[10px] font-bold uppercase px-2 py-0.5 rounded"
                        style={{
                          color: typeMeta.color,
                          background: `${typeMeta.color}1a`,
                          border: `1px solid ${typeMeta.color}40`,
                        }}
                      >
                        {typeMeta.label}
                      </span>
                      <span className="text-[10px] font-mono text-[#71717a]">
                        source={mem.source} · conf={Math.round(mem.confidence * 100)}%
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {!isEditing && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(mem.id);
                              setEditDraft(mem.content);
                            }}
                            title="Correct memory"
                            className="p-1.5 rounded bg-transparent border border-[#27272a] hover:border-[#38bdf8] text-[#a1a1aa] hover:text-[#38bdf8] cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => deleteOne(mem.id)}
                            title="Delete memory"
                            className="p-1.5 rounded bg-transparent border border-[#27272a] hover:border-[#ff5f52] text-[#a1a1aa] hover:text-[#ff5f52] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="flex flex-col gap-2">
                      <textarea
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        rows={2}
                        className="w-full bg-[#191919] border border-[#3f3f46] rounded-lg p-2 text-xs text-[#f4f4f5] outline-none"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => saveCorrection(mem.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#22c55e] text-[#052e16] text-[11px] font-bold border-none cursor-pointer"
                        >
                          <Check className="w-3 h-3" />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#27272a] text-[#d4d4d8] text-[11px] border-none cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                          <span>Cancel</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-[#e4e4e7] leading-relaxed m-0">{mem.content}</p>
                  )}

                  {mem.evidences && mem.evidences.length > 0 && (
                    <div className="text-[10px] text-[#71717a] font-mono">
                      Evidence: {mem.evidences[0]!.summary}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
