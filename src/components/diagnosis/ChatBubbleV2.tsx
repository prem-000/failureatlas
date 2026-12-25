'use client';

import React from 'react';
import type { QueryAwareDiagnosis } from '@/types/diagnosis-v2';
import { DiagnosisStatusLine } from './DiagnosisStatusLine';
import { ChevronRight } from 'lucide-react';
import { DiagnosisMarkdown, hasMermaidBlock, stripMarkdownForPreview } from './DiagnosisMarkdown';

export interface ChatMessageV2 {
  id: string;
  role: 'user' | 'assistant';
  content?: string;
  diagnosisV2?: QueryAwareDiagnosis;
  timestamp: Date;
  elapsedMs?: number;
  isError?: boolean;
  error?: {
    stage: string;
    message: string;
    requestId?: string;
    retryable?: boolean;
  };
}

export interface ChatBubbleV2Props {
  msg: ChatMessageV2;
  mounted: boolean;
  isActive?: boolean;
  showInlineDynamic?: boolean;
  onOpenEntry?: (id: string) => void;
  onRetry?: () => void;
}

export const ChatBubbleV2: React.FC<ChatBubbleV2Props> = ({
  msg,
  mounted,
  isActive = false,
  showInlineDynamic = false,
  onOpenEntry,
  onRetry,
}) => {
  const isUser = msg.role === 'user';

  if (isUser) {
    return (
      <div className="flex flex-col items-end gap-1 min-w-0">
        <div className="max-w-[85%] px-4 py-2.5 rounded-[16px_16px_4px_16px] bg-[#ff5f52] text-white text-xs leading-relaxed font-normal shadow-sm whitespace-pre-wrap break-words">
          {msg.content}
        </div>
        <span
          suppressHydrationWarning
          className="text-[10px] text-[#52525b] mr-1 font-mono"
        >
          {mounted ? msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
        </span>
      </div>
    );
  }

  const v2 = msg.diagnosisV2;
  const dynamicHasDiagram =
    v2?.kind === 'dynamic_query' &&
    (hasMermaidBlock(v2.explanation) || Boolean(v2.diagram?.mermaidFallback));

  return (
    <div className="flex flex-col items-start gap-1.5 max-w-[92%] sm:max-w-[85%] min-w-0">
      {v2 ? (
        <div
          onClick={() => onOpenEntry?.(msg.id)}
          className={`w-full border rounded-[16px_16px_16px_4px] p-4 text-xs flex flex-col gap-2 shadow-sm transition-all cursor-pointer min-w-0 ${
            isActive
              ? 'border-l-4 border-l-[#ff5f52] border-t-[#3f3f46] border-r-[#3f3f46] border-b-[#3f3f46] bg-[#1a1a1e]'
              : 'border-[#27272a] bg-[#18181b] hover:border-[#3f3f46]'
          }`}
        >
          {/* Mode 1: CODE REVIEW */}
          {v2.kind === 'code_review' && (
            <>
              <div className="font-semibold text-[#f4f4f5] text-sm">
                Bug found · line {v2.location.line}
              </div>
              <div className="text-[#a1a1aa] text-xs">
                {v2.rootCause.name} · {v2.rootCause.confidence}%
              </div>
              <div className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#ff5f52] hover:text-[#ff8a80] transition-colors self-start">
                <span>
                  {v2.hasHistory
                    ? `${v2.historyIds?.length || 1} similar past failures · view concept →`
                    : "First time you've hit this →"}
                </span>
                <ChevronRight className="w-3.5 h-3.5" />
              </div>
            </>
          )}

          {/* Mode 2: SUBMISSION REVIEW */}
          {v2.kind === 'submission_review' && (
            <>
              <div className="font-semibold text-[#f4f4f5] text-sm">
                Bug found · line {v2.location.line}
              </div>
              <div className="text-[#a1a1aa] text-xs">
                {v2.problem.title} · {v2.rootCause.name} · {v2.rootCause.confidence}%
              </div>
              <div className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#ff5f52] hover:text-[#ff8a80] transition-colors self-start">
                <span>2 failing tests + dry run →</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </div>
            </>
          )}

          {/* Mode 2B: SUBMISSION ACCEPTED */}
          {v2.kind === 'submission_accepted' && (
            <>
              <div className="font-semibold text-emerald-400 text-sm">
                Latest submission passed
              </div>
              <div className="text-[#a1a1aa] text-xs">
                {v2.problem.title}
                {v2.runtime ? ` · ${v2.runtime} ms` : ''}
              </div>
              <div className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-emerald-300 transition-colors self-start">
                <span>Want a complexity review? →</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </div>
            </>
          )}

          {/* Mode 2C: NO SUBMISSION */}
          {v2.kind === 'no_submission' && (
            <>
              <div className="font-semibold text-[#f4f4f5] text-sm">
                No submissions captured
              </div>
              <div className="text-[#a1a1aa] text-xs">
                {v2.message}
              </div>
              <div className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#ff5f52] hover:text-[#ff8a80] transition-colors self-start">
                <span>Connect extension or paste code →</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </div>
            </>
          )}

          {/* Mode 3: PLAN */}
          {v2.kind === 'plan' && (
            <>
              <div className="font-semibold text-[#f4f4f5] text-sm">
                7-day plan ready
              </div>
              <div className="text-[#a1a1aa] text-xs">
                {v2.focus.name}
                {v2.topics && v2.topics.length > 0 && ` · ${v2.topics[0]?.name}`}
                {v2.topics && v2.topics.length > 1 && ` +${v2.topics.length - 1}`}
              </div>
              <div className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#a855f7] hover:text-[#d8b4fe] transition-colors self-start">
                <span>Open plan →</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </div>
            </>
          )}

          {/* Mode 4: EXPLAIN */}
          {v2.kind === 'explain' && (
            <>
              <div className="font-semibold text-[#f4f4f5] text-sm">
                Pattern found · {v2.pastFailures?.length || 4} failures
              </div>
              <div className="text-[#a1a1aa] text-xs">
                {v2.topic}
              </div>
              <div className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#ff5f52] hover:text-[#ff8a80] transition-colors self-start">
                <span>View breakdown →</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </div>
            </>
          )}

          {/* Mode 5: HISTORY */}
          {v2.kind === 'history' && (
            <>
              <div className="font-semibold text-[#f4f4f5] text-sm">
                Failure history retrieved
              </div>
              <div className="text-[#a1a1aa] text-xs">
                {v2.count} past occurrences found
              </div>
              <div className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#38bdf8] hover:text-[#7dd3fc] transition-colors self-start">
                <span>Explore failure timeline →</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </div>
            </>
          )}

          {/* Mode 6: DYNAMIC QUERY */}
          {v2.kind === 'dynamic_query' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-[#f4f4f5] text-sm">
                  {v2.title}
                </div>
                <div className="flex items-center gap-1.5">
                  {dynamicHasDiagram && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#18222f] text-[#38bdf8] border border-[#38bdf8]/30">
                      Mermaid
                    </span>
                  )}
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-[#ff5f52]/15 text-[#ff5f52] border border-[#ff5f52]/30 uppercase">
                    {v2.route.replace('_', ' ')}
                  </span>
                </div>
              </div>

              {showInlineDynamic ? (
                <div
                  className="pt-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <DiagnosisMarkdown content={v2.explanation} className="text-xs" />
                </div>
              ) : (
                <div className="text-[#a1a1aa] text-xs line-clamp-2 leading-relaxed">
                  {stripMarkdownForPreview(v2.explanation)}
                </div>
              )}

              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[11px] text-[#71717a]">
                  {v2.historicalEvidence?.length > 0
                    ? `${v2.historicalEvidence.length} RAG case${v2.historicalEvidence.length > 1 ? 's' : ''} evaluated`
                    : v2.webEvidence?.length > 0
                    ? `${v2.webEvidence.length} web source${v2.webEvidence.length > 1 ? 's' : ''} cited`
                    : 'Verified technical analysis'}
                </span>
                <div className="inline-flex items-center gap-1 font-semibold text-[#ff5f52] hover:text-[#ff8a80] transition-colors">
                  <span>View diagnosis →</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </div>
              </div>
            </>
          )}
        </div>
      ) : msg.isError ? (
        <div className="px-4 py-3 rounded-[16px_16px_16px_4px] border text-xs leading-relaxed whitespace-pre-wrap break-words bg-rose-950/20 border-rose-900/40 text-rose-300">
          {msg.content}
        </div>
      ) : (
        <div className="w-full px-4 py-3 rounded-[16px_16px_16px_4px] border bg-[#1e1e1e] border-[#2a2a2a] text-[#e4e4e7] min-w-0">
          <DiagnosisMarkdown content={msg.content || ''} className="text-xs" />
        </div>
      )}

      {msg.elapsedMs !== undefined && (
        <DiagnosisStatusLine
          currentStage={null}
          elapsedMs={msg.elapsedMs}
          isDone={!msg.isError}
          error={msg.error}
          onRetry={msg.isError ? onRetry : undefined}
        />
      )}

      <span
        suppressHydrationWarning
        className="text-[10px] text-[#52525b] ml-1 font-mono"
      >
        {mounted ? msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
      </span>
    </div>
  );
};
