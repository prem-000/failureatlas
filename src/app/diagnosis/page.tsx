'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import { type DiagnosisData, useFailureExplanation } from '@/hooks/usePhase3Queries';
import { FailureExplanationCard } from '@/components/intelligence/FailureExplanationCard';
import { DiagnosisStatusLine } from '@/components/diagnosis/DiagnosisStatusLine';
import { useDiagnosisData } from '@/hooks/useDiagnosisData';
import { ChatBubbleV2 } from '@/components/diagnosis/ChatBubbleV2';
import { SessionHistoryDropdown } from '@/components/diagnosis/SessionHistoryDropdown';
import { ErrorLocationPanel } from '@/components/diagnosis/panels/ErrorLocationPanel';
import { FailingTestsPanel } from '@/components/diagnosis/panels/FailingTestsPanel';
import { ConceptBulletsPanel } from '@/components/diagnosis/panels/ConceptBulletsPanel';
import { PastFailureTimeline } from '@/components/diagnosis/panels/PastFailureTimeline';
import { FirstOccurrenceEmptyState } from '@/components/diagnosis/panels/FirstOccurrenceEmptyState';
import { PlanDiagramPanel } from '@/components/diagnosis/panels/PlanDiagramPanel';
import { SubmissionReviewPanel } from '@/components/diagnosis/panels/SubmissionReviewPanel';
import { DynamicExplanationPanel } from '@/components/diagnosis/panels/DynamicExplanationPanel';
import { DynamicRAGEvidencePanel } from '@/components/diagnosis/panels/DynamicRAGEvidencePanel';
import type { QueryAwareDiagnosis } from '@/types/diagnosis-v2';
import { ArrowLeft, Brain, PanelRightClose, PanelRightOpen, X } from 'lucide-react';
import { MemoryManagementPanel } from '@/components/memory/MemoryManagementPanel';

type DiagnosisResult = DiagnosisData;

const DIFFICULTY_COLORS: Record<string, string> = {
  Easy: '#22c55e',
  Medium: '#f59e0b',
  Hard: '#ef4444',
  Unknown: '#71717a',
};

function SimilarityBar({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{ flex: 1, height: 4, background: '#2a2a2a', borderRadius: 2, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: '#ff5f52', borderRadius: 2, transition: 'width 0.5s' }} />
      </div>
      <span style={{ fontSize: 11, color: '#a1a1aa', minWidth: 32 }}>{pct}%</span>
    </div>
  );
}

// ─── Evidence Panel (Legacy Fallback) ──────────────────────────────────────────
function EvidencePanel({ result }: { result: DiagnosisResult | null }) {
  if (!result) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 12, padding: 32 }}>
        <span style={{ fontSize: 40 }}>🔬</span>
        <span style={{ color: '#71717a', fontSize: 14, fontWeight: 600, textAlign: 'center' }}>RAG Evidence</span>
        <span style={{ color: '#3f3f46', fontSize: 12, textAlign: 'center', lineHeight: 1.6 }}>
          Ask a question or paste code to see retrieved similar cases and evidence used in the diagnosis.
        </span>
      </div>
    );
  }

  return (
    <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: 20, overflowY: 'auto', height: '100%' }}>
      {/* Confidence */}
      <div style={{ background: '#1a1a1a', borderRadius: 10, padding: '14px 16px', border: '1px solid #2a2a2a' }}>
        <div style={{ fontSize: 10, color: '#71717a', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 8 }}>
          Diagnosis Confidence
        </div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
          <span style={{ fontSize: 32, fontWeight: 800, color: '#ff5f52' }}>{result.confidence}</span>
          <span style={{ fontSize: 14, color: '#71717a' }}>/ 100</span>
        </div>
        <div style={{ marginTop: 8, height: 6, background: '#2a2a2a', borderRadius: 3, overflow: 'hidden' }}>
          <div style={{ width: `${result.confidence}%`, height: '100%', background: 'linear-gradient(90deg, #ff5f52, #ff8a80)', borderRadius: 3 }} />
        </div>
        <div style={{ marginTop: 8, fontSize: 12, color: '#a1a1aa' }}>
          Primary Weakness: <span style={{ color: '#d8b4fe', fontWeight: 600 }}>
            {result.primaryWeaknessId.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')}
          </span>
        </div>
      </div>

      {/* Similar Failures */}
      {result.similarFailures?.length > 0 && (
        <div>
          <div style={{ fontSize: 10, color: '#71717a', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 10 }}>
            Similar Past Failures ({result.similarFailures.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {result.similarFailures.map((f, i) => (
              <div key={i} style={{
                background: '#1a1a1a', borderRadius: 8, padding: '10px 12px',
                border: '1px solid #2a2a2a',
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
                  <span style={{ fontSize: 12, color: '#f4f4f5', fontWeight: 500, lineHeight: 1.3 }}>{f.problemTitle}</span>
                  <span style={{
                    fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 4,
                    color: DIFFICULTY_COLORS[f.problemDifficulty] || '#71717a',
                    background: `${DIFFICULTY_COLORS[f.problemDifficulty] || '#71717a'}22`,
                  }}>
                    {f.problemDifficulty}
                  </span>
                </div>
                <div style={{ fontSize: 10, color: '#52525b', marginBottom: 6 }}>
                  {f.status} · {new Date(f.timestamp).toLocaleDateString()}
                </div>
                <SimilarityBar value={f.similarity} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Quick Prompts ─────────────────────────────────────────────────────────────
const QUICK_PROMPTS = [
  'Correct answer for the last wrong submission + teach me + hidden test cases',
  'What should I study this week?',
  'Explain my boundary condition errors',
  'Show my past failure history',
];

export default function DiagnosisPage() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const {
    messages,
    entries,
    activeId,
    activeEntry,
    openEntry,
    sendMessage: askDiagnosis,
    currentStage,
    elapsedMs,
    stageTimings,
    isLoading: loading,
    lastResult,
    latestSubmissionId,
    noHistoryNotice,
    retryLastQuery,
    error,
  } = useDiagnosisData();

  const activeDiagnosis: QueryAwareDiagnosis | null = activeEntry?.result ?? null;

  const [input, setInput] = useState('');
  const [activePanel, setActivePanel] = useState<'evidence' | 'explanation'>('explanation');
  const [showDetailPane, setShowDetailPane] = useState(true);
  const [showMemoryDrawer, setShowMemoryDrawer] = useState(false);
  const [memoryOptedIn, setMemoryOptedIn] = useState<boolean | null>(null);
  const [mobileView, setMobileView] = useState<'chat' | 'panel'>('chat');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const { data: failureExplanation, isLoading: explanationLoading } = useFailureExplanation(latestSubmissionId || undefined);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Auto-route tabs based on mode
  useEffect(() => {
    if (activeDiagnosis?.kind === 'history') {
      setActivePanel('evidence');
    } else if (activeDiagnosis) {
      setActivePanel('explanation');
    }
  }, [activeDiagnosis]);

  const handleOpenEntry = (id: string) => {
    openEntry(id);
    setShowDetailPane(true);
    setMobileView('panel');
  };

  const handleSwitchToEvidence = () => {
    setActivePanel('evidence');
    setShowDetailPane(true);
    setMobileView('panel');
  };

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    setInput('');
    await askDiagnosis(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input);
    }
  };

  return (
    <AppShell>
      <div
        className="w-full h-[calc(100dvh-64px-env(safe-area-inset-bottom,0px)-12px)] md:h-screen bg-[#131313] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-[#1f1f1f] flex items-center justify-between gap-3 bg-[#161616] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-2 h-2 rounded-full bg-[#ff5f52] shadow-[0_0_8px_#ff5f52] shrink-0" />
            <span className="text-[17px] font-bold text-[#f4f4f5] tracking-[-0.02em] truncate">
              AI Diagnosis
            </span>
            <span className="hidden sm:inline text-xs text-[#52525b] ml-1 truncate">
              Query-Aware Analysis v2.1 · Session Intelligence
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowMemoryDrawer(true)}
              className="compact inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1f1f24] hover:bg-[#27272e] border border-[#2e2e36] text-[11px] font-semibold text-[#d4d4d8] cursor-pointer transition-colors"
              title="Manage personal learning memory, privacy opt-in, and concept mastery"
            >
              <Brain className={`w-3.5 h-3.5 ${memoryOptedIn ? 'text-[#22c55e]' : 'text-[#a1a1aa]'}`} />
              <span>{memoryOptedIn === null ? 'Memory' : memoryOptedIn ? 'Memory On' : 'Memory Off'}</span>
            </button>
            {/* Desktop toggle to reclaim full chat width while preserving evidence access */}
            <button
              type="button"
              onClick={() => setShowDetailPane((prev) => !prev)}
              className="compact hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1f1f24] hover:bg-[#27272e] border border-[#2e2e36] text-[11px] font-semibold text-[#d4d4d8] cursor-pointer transition-colors"
              title={showDetailPane ? 'Expand chat width' : 'Show Explanation & RAG Evidence panel'}
            >
              {showDetailPane ? (
                <>
                  <PanelRightClose className="w-3.5 h-3.5 text-[#a1a1aa]" />
                  <span>Expand Chat</span>
                </>
              ) : (
                <>
                  <PanelRightOpen className="w-3.5 h-3.5 text-[#ff5f52]" />
                  <span>Explanation &amp; Evidence</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Mobile view switcher — preserves full-height chat while keeping 1-tap Explanation & Evidence access */}
        <div className="flex md:hidden items-center justify-between gap-1 px-3 py-2 border-b border-[#1f1f1f] bg-[#141416] shrink-0">
          <div className="flex items-center gap-1 flex-1">
            <button
              type="button"
              onClick={() => setMobileView('chat')}
              className={`compact flex-1 py-1.5 px-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer border ${
                mobileView === 'chat'
                  ? 'bg-[#27272a] text-[#f4f4f5] border-[#3f3f46]'
                  : 'bg-transparent text-[#71717a] border-transparent'
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => {
                setActivePanel('explanation');
                setMobileView('panel');
              }}
              className={`compact flex-1 py-1.5 px-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer border ${
                mobileView === 'panel' && activePanel === 'explanation'
                  ? 'bg-[#27272a] text-[#f4f4f5] border-[#ff5f52]/50'
                  : 'bg-transparent text-[#71717a] border-transparent'
              }`}
            >
              Explanation
            </button>
            <button
              type="button"
              onClick={() => {
                setActivePanel('evidence');
                setMobileView('panel');
              }}
              className={`compact flex-1 py-1.5 px-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer border ${
                mobileView === 'panel' && activePanel === 'evidence'
                  ? 'bg-[#27272a] text-[#f4f4f5] border-[#ff5f52]/50'
                  : 'bg-transparent text-[#71717a] border-transparent'
              }`}
            >
              Evidence
            </button>
          </div>
        </div>

        {/* Split pane (Desktop: 62%/38% or 100% chat when collapsed; Mobile: full-height active tab) */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0">

          {/* Left: Chat (reclaimed space: 62%+ on desktop, 100% when detail pane collapsed or on mobile Chat tab) */}
          <div
            className={`${
              mobileView === 'chat' ? 'flex' : 'hidden md:flex'
            } flex-1 min-w-0 min-h-0 flex-col ${
              showDetailPane ? 'md:border-r md:border-[#1f1f1f]' : ''
            }`}
          >
            {/* Messages */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 min-h-0">
              <div className={`flex flex-col gap-4 ${showDetailPane ? '' : 'max-w-4xl mx-auto w-full'}`}>
                {messages.map((m) => (
                  <ChatBubbleV2
                    key={m.id}
                    msg={m}
                    mounted={mounted}
                    isActive={activeId === m.id}
                    showInlineDynamic={!showDetailPane}
                    onOpenEntry={handleOpenEntry}
                    onRetry={retryLastQuery}
                  />
                ))}
                {(loading || error) && (
                  <DiagnosisStatusLine
                    currentStage={currentStage}
                    elapsedMs={elapsedMs}
                    isDone={false}
                    stageTimings={stageTimings}
                    error={error}
                    onRetry={retryLastQuery}
                  />
                )}
                {noHistoryNotice && (
                  <div className="rounded-xl bg-[#191919] border border-[#ff5f52]/40 p-4 flex flex-col gap-3">
                    <div className="text-xs font-bold uppercase tracking-wider text-[#ff5f52]">
                      Coding Practice History Required
                    </div>
                    <p className="text-xs text-[#e4e4e7] leading-relaxed m-0">
                      {noHistoryNotice.message}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={noHistoryNotice.practiceUrl}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#ff5f52] hover:bg-[#e14d40] text-white text-xs font-semibold no-underline"
                      >
                        Go to Practice Problems →
                      </Link>
                      <button
                        type="button"
                        onClick={retryLastQuery}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#27272a] hover:bg-[#3f3f46] text-[#d4d4d8] text-xs font-semibold border border-[#3f3f46] cursor-pointer"
                      >
                        Recheck History
                      </button>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>
            </div>

            {/* Quick Prompts */}
            {messages.length === 1 && (
              <div className={`px-4 sm:px-6 pb-3 flex flex-wrap gap-2 ${showDetailPane ? '' : 'max-w-4xl mx-auto w-full'}`}>
                {QUICK_PROMPTS.map((p, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => sendMessage(p)}
                    className="compact bg-[#1a1a1a] border border-[#2a2a2a] hover:border-[#ff5f52] hover:text-[#ff5f52] rounded-full px-3.5 py-1.5 text-xs text-[#a1a1aa] cursor-pointer transition-colors text-left"
                  >
                    {p}
                  </button>
                ))}
              </div>
            )}

            {/* Input */}
            <div className="px-4 sm:px-6 py-3.5 border-t border-[#1f1f1f] bg-[#161616] shrink-0">
              <div className={`flex gap-3 items-end bg-[#1e1e1e] border border-[#2a2a2a] rounded-[14px] px-3.5 py-2.5 ${showDetailPane ? '' : 'max-w-4xl mx-auto w-full'}`}>
                <textarea
                  ref={inputRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Ask about your failures or type: 'last wrong submission', 'what should I study'…"
                  rows={2}
                  style={{
                    flex: 1, background: 'transparent', border: 'none', outline: 'none',
                    color: '#f4f4f5', fontSize: 13, resize: 'none', lineHeight: 1.5,
                    fontFamily: 'inherit',
                  }}
                />
                <button
                  type="button"
                  onClick={() => sendMessage(input)}
                  disabled={loading || !input.trim()}
                  aria-label="Send message"
                  style={{
                    background: loading || !input.trim() ? '#2a2a2a' : '#ff5f52',
                    border: 'none', borderRadius: 10, width: 36, height: 36,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    cursor: loading || !input.trim() ? 'not-allowed' : 'pointer',
                    transition: 'background 0.15s', flexShrink: 0,
                    color: '#fff', fontSize: 16,
                  }}
                >
                  ↑
                </button>
              </div>
            </div>
          </div>

          {/* Right: Specialized Diagnostic Panels (38% on desktop when open, full height on mobile panel view) */}
          {showDetailPane && (
            <div
              className={`${
                mobileView === 'panel' ? 'flex' : 'hidden md:flex'
              } flex-1 md:flex-none md:w-[38%] md:min-w-[340px] md:max-w-[540px] min-w-0 min-h-0 flex-col bg-[#141414]`}
            >
              {/* Tab switcher + Session History Dropdown */}
              <div className="px-4 sm:px-5 border-b border-[#1f1f1f] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileView('chat')}
                    className="compact md:hidden inline-flex items-center gap-1 pr-2 py-2 text-xs font-semibold text-[#a1a1aa] hover:text-[#f4f4f5] bg-transparent border-none cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Chat</span>
                  </button>
                  {(['explanation', 'evidence'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setActivePanel(tab)}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        borderBottom: activePanel === tab ? '2px solid #ff5f52' : '2px solid transparent',
                        padding: '12px 14px',
                        fontSize: 12,
                        fontWeight: activePanel === tab ? 700 : 500,
                        color: activePanel === tab ? '#f4f4f5' : '#52525b',
                        cursor: 'pointer',
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                        transition: 'all 0.15s',
                      }}
                    >
                      {tab === 'explanation' ? '🧠 AI Explanation' : '🔬 RAG Evidence'}
                    </button>
                  ))}
                </div>

                {/* History Dropdown */}
                <SessionHistoryDropdown
                  entries={entries}
                  activeId={activeId}
                  onSelectEntry={handleOpenEntry}
                />
              </div>

              {/* Panel Content Container */}
              <div className="flex-1 overflow-y-auto min-h-0">
                {activePanel === 'explanation' && (
                  <div className="h-full">
                    {/* Mode 1: Code Review */}
                    {activeDiagnosis?.kind === 'code_review' && (
                      <div className="p-5 flex flex-col gap-4">
                        {/* Root Cause Banner */}
                        <div className="flex items-center justify-between pb-3 border-b border-[#222226]">
                          <div className="flex items-center gap-3">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#71717a]">
                              ROOT CAUSE
                            </span>
                            <span className="text-sm font-bold text-[#f4f4f5]">
                              {activeDiagnosis.rootCause.name}
                            </span>
                          </div>
                          <span className="text-xs font-mono font-bold text-[#ff5f52]">
                            {activeDiagnosis.rootCause.confidence}%
                          </span>
                        </div>

                        <ErrorLocationPanel location={activeDiagnosis.location} />

                        {activeDiagnosis.hasHistory && activeDiagnosis.concept && (
                          <ConceptBulletsPanel concept={activeDiagnosis.concept} />
                        )}

                        <FailingTestsPanel tests={activeDiagnosis.tests} />
                      </div>
                    )}

                    {/* Mode 2: Submission Review */}
                    {activeDiagnosis?.kind === 'submission_review' && (
                      <SubmissionReviewPanel review={activeDiagnosis} />
                    )}

                    {/* Mode 2B: Submission Accepted */}
                    {activeDiagnosis?.kind === 'submission_accepted' && (
                      <div className="p-6 flex flex-col gap-4">
                        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-emerald-950/40 border border-emerald-800/40 text-emerald-400 text-xs font-semibold self-start">
                          <span>✓</span>
                          <span>SUBMISSION ACCEPTED</span>
                        </div>
                        <h3 className="text-base font-bold text-[#f4f4f5]">
                          {activeDiagnosis.problem.title}
                        </h3>
                        <p className="text-sm text-[#a1a1aa] leading-relaxed">
                          {activeDiagnosis.message}
                        </p>
                        {(activeDiagnosis.runtime || activeDiagnosis.memory) && (
                          <div className="flex gap-4 p-3 bg-[#18181b] border border-[#27272a] rounded-lg text-xs font-mono text-[#d4d4d8]">
                            {activeDiagnosis.runtime && <span>Runtime: {activeDiagnosis.runtime} ms</span>}
                            {activeDiagnosis.memory && <span>Memory: {(activeDiagnosis.memory / 1024).toFixed(1)} MB</span>}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Mode 2C: No Submission */}
                    {activeDiagnosis?.kind === 'no_submission' && (
                      <div className="p-6 flex flex-col gap-4">
                        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-400 text-xs font-semibold self-start">
                          <span>ℹ</span>
                          <span>NO SUBMISSION CAPTURED</span>
                        </div>
                        <h3 className="text-base font-bold text-[#f4f4f5]">
                          No Submissions Captured Yet
                        </h3>
                        <p className="text-sm text-[#a1a1aa] leading-relaxed">
                          {activeDiagnosis.message}
                        </p>
                      </div>
                    )}

                    {/* Mode 3: Plan */}
                    {activeDiagnosis?.kind === 'plan' && (
                      <PlanDiagramPanel initialPlan={activeDiagnosis} />
                    )}

                    {/* Mode 4: Explain */}
                    {activeDiagnosis?.kind === 'explain' && (
                      <div className="p-5 flex flex-col gap-4">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#ff5f52]">
                          Pattern Breakdown
                        </div>
                        <h3 className="text-sm font-bold text-[#f4f4f5]">
                          {activeDiagnosis.topic}
                        </h3>
                        <div className="flex flex-col gap-3 mt-2">
                          {activeDiagnosis.bullets.map((b, i) => (
                            <div key={i} className="p-3 bg-[#18181b] border border-[#27272a] rounded-lg text-xs">
                              <div className="font-semibold text-[#f4f4f5] mb-1 flex items-center justify-between">
                                <span>{b.label}</span>
                                {b.evidenceIds.length > 0 && (
                                  <span className="text-[10px] text-[#71717a] font-mono">
                                    {b.evidenceIds.length} evidence cited
                                  </span>
                                )}
                              </div>
                              <p className="text-[#a1a1aa] leading-relaxed">{b.text}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Mode 5: History */}
                    {activeDiagnosis?.kind === 'history' && (
                      <div className="p-6 flex flex-col gap-3">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#38bdf8]">
                          Failure Timeline Summary
                        </div>
                        <p className="text-sm text-[#f4f4f5] leading-relaxed">
                          {activeDiagnosis.summary}
                        </p>
                        <button
                          type="button"
                          onClick={() => setActivePanel('evidence')}
                          className="mt-2 text-xs text-[#38bdf8] font-semibold hover:underline self-start cursor-pointer bg-transparent border-none p-0"
                        >
                          View all {activeDiagnosis.count} historical cases in RAG Evidence tab →
                        </button>
                      </div>
                    )}

                    {/* Mode 6: Dynamic Query */}
                    {activeDiagnosis?.kind === 'dynamic_query' && (
                      <DynamicExplanationPanel
                        diagnosis={activeDiagnosis}
                        onSwitchToEvidence={handleSwitchToEvidence}
                      />
                    )}

                    {/* Fallback when no v2 diagnosis available */}
                    {!activeDiagnosis && (
                      <div className="p-4 h-full">
                        {explanationLoading ? (
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 12 }}>
                            <div style={{ width: 24, height: 24, border: '2px solid #1f1f1f', borderTop: '2px solid #ff5f52', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                            <span style={{ fontSize: 13, color: '#52525b' }}>Generating explanation…</span>
                            <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
                          </div>
                        ) : failureExplanation ? (
                          <FailureExplanationCard explanation={failureExplanation as any} />
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 12, padding: 32 }}>
                            <span style={{ fontSize: 40 }}>🧠</span>
                            <span style={{ color: '#71717a', fontSize: 14, fontWeight: 600, textAlign: 'center' }}>AI Diagnosis Ready</span>
                            <span style={{ color: '#3f3f46', fontSize: 12, textAlign: 'center', lineHeight: 1.6 }}>
                              Ask a question or paste your code snippet to see the error location, failing tests, and learning concepts.
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {activePanel === 'evidence' && (
                  <div className="h-full">
                    {/* Code Review Mode */}
                    {activeDiagnosis?.kind === 'code_review' && (
                      <>
                        {activeDiagnosis.hasHistory ? (
                          <PastFailureTimeline
                            headerText={activeDiagnosis.headerText}
                            failures={lastResult?.similarFailures || []}
                          />
                        ) : (
                          <FirstOccurrenceEmptyState />
                        )}
                      </>
                    )}

                    {/* Submission Review Mode */}
                    {activeDiagnosis?.kind === 'submission_review' && (
                      <PastFailureTimeline
                        headerText={`Historical Failures on ${activeDiagnosis.problem.title}`}
                        failures={lastResult?.similarFailures || []}
                      />
                    )}

                    {/* History Mode */}
                    {activeDiagnosis?.kind === 'history' && (
                      <PastFailureTimeline
                        headerText={activeDiagnosis.summary}
                        failures={activeDiagnosis.timeline}
                      />
                    )}

                    {/* Plan Mode: Topics Overview */}
                    {activeDiagnosis?.kind === 'plan' && (
                      <div className="p-5 flex flex-col gap-3">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#a855f7]">
                          Plan Concepts &amp; Focus Areas
                        </div>
                        <div className="flex flex-col gap-2.5">
                          {activeDiagnosis.topics.map((topic, i) => (
                            <div
                              key={i}
                              className="p-3 bg-[#18181b] border border-[#27272a] rounded-lg flex items-center justify-between text-xs"
                            >
                              <span className="font-semibold text-[#f4f4f5]">{topic.name}</span>
                              <span className="text-[#a1a1aa] font-mono text-[11px]">Curated drill</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Explain Mode */}
                    {activeDiagnosis?.kind === 'explain' && (
                      <div className="p-5 flex flex-col gap-3">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#71717a]">
                          Past Failures On This Cause ({activeDiagnosis.pastFailures.length})
                        </div>
                        <div className="flex flex-col gap-2.5">
                          {activeDiagnosis.pastFailures.map((pf) => (
                            <div key={pf.id} className="p-3 bg-[#18181b] border border-[#27272a] rounded-lg text-xs">
                              <div className="flex items-center justify-between font-semibold text-[#f4f4f5]">
                                <span>{pf.problemTitle}</span>
                                <span className="text-[10px] text-[#71717a]">{pf.date}</span>
                              </div>
                              <div className="text-rose-400 text-[11px] mt-1">{pf.status}</div>
                              {pf.snippet && (
                                <div className="font-mono text-[10px] bg-[#121214] text-[#a1a1aa] p-1.5 rounded mt-1.5">
                                  {pf.snippet}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Dynamic Query Mode RAG Evidence */}
                    {activeDiagnosis?.kind === 'dynamic_query' && (
                      <DynamicRAGEvidencePanel diagnosis={activeDiagnosis} />
                    )}

                    {/* Fallback to legacy evidence */}
                    {!activeDiagnosis && <EvidencePanel result={lastResult} />}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Personal Learning Memory & Privacy Modal */}
      {showMemoryDrawer && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setShowMemoryDrawer(false)}
        >
          <div
            className="w-full max-w-3xl max-h-[88vh] overflow-y-auto bg-[#131313] border border-[#27272a] rounded-2xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-3.5 bg-[#161616] border-b border-[#222226]">
              <div className="flex items-center gap-2">
                <Brain className="w-4 h-4 text-[#ff5f52]" />
                <span className="text-sm font-bold text-[#f4f4f5]">
                  Learning Memory, Privacy &amp; Concept Mastery
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowMemoryDrawer(false)}
                className="p-1.5 rounded-lg bg-[#1f1f24] hover:bg-[#27272e] border border-[#2e2e36] text-[#a1a1aa] cursor-pointer"
                aria-label="Close memory panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <MemoryManagementPanel
              compact
              onSettingsChanged={(enabled) => setMemoryOptedIn(enabled)}
            />
          </div>
        </div>
      )}
    </AppShell>
  );
}
