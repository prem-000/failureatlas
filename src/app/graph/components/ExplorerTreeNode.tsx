'use client';

import React, { memo } from 'react';
import { Handle, Position, type NodeProps } from 'reactflow';
import type { ExplorerTreeNodeData } from '@/lib/dsa-roadmap/tree-layout';
import type { PatternTier } from '@/lib/dsa-roadmap/curriculum-types';

const TIER_STYLES: Record<PatternTier, { border: string; bg: string; badgeBg: string; text: string; label: string }> = {
  foundation: {
    border: 'rgba(56, 189, 248, 0.55)',
    bg: 'rgba(12, 34, 48, 0.85)',
    badgeBg: 'rgba(56, 189, 248, 0.16)',
    text: '#38bdf8',
    label: 'Foundation',
  },
  intermediate: {
    border: 'rgba(251, 191, 36, 0.55)',
    bg: 'rgba(42, 30, 8, 0.85)',
    badgeBg: 'rgba(251, 191, 36, 0.15)',
    text: '#fbbf24',
    label: 'Intermediate',
  },
  advanced: {
    border: 'rgba(192, 132, 252, 0.55)',
    bg: 'rgba(38, 18, 56, 0.85)',
    badgeBg: 'rgba(192, 132, 252, 0.16)',
    text: '#c084fc',
    label: 'Advanced',
  },
};

function ExplorerTreeNodeInner({ data }: NodeProps<ExplorerTreeNodeData>) {
  const {
    kind,
    nodeId,
    label,
    subtitle,
    tier = 'intermediate',
    problemCount,
    isSelected = false,
    isCrossLinked = false,
    crossLinkParentName,
    isMobile = false,
    onSelect,
  } = data;

  const targetPosition = isMobile ? Position.Top : Position.Left;
  const sourcePosition = isMobile ? Position.Bottom : Position.Right;

  const handleActivate = () => {
    if (onSelect) onSelect(nodeId);
  };

  if (kind === 'root') {
    return (
      <button
        type="button"
        onClick={handleActivate}
        data-testid={`tree-node-${nodeId}`}
        aria-pressed={isSelected}
        className="explorer-tree-btn explorer-tree-root nodrag nopan"
        style={{
          pointerEvents: 'all',
          width: isMobile ? 216 : 228,
          minHeight: isMobile ? 74 : 84,
          padding: '12px 16px',
          borderRadius: 16,
          background: isSelected ? '#0b3b2c' : '#101c18',
          border: `2px solid ${isSelected ? '#34d399' : '#10b981'}`,
          boxShadow: isSelected
            ? '0 0 0 3px rgba(16, 185, 129, 0.25), 0 10px 26px rgba(0, 0, 0, 0.55)'
            : '0 6px 20px rgba(0, 0, 0, 0.45)',
          color: '#f4f4f5',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          justifyContent: 'center',
          gap: 4,
          textAlign: 'left',
          cursor: 'pointer',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: '#10b981',
              boxShadow: '0 0 8px rgba(16, 185, 129, 0.7)',
              flexShrink: 0,
            }}
          />
          <span
            style={{
              fontSize: 9,
              fontWeight: 700,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: '#34d399',
            }}
          >
            Selected Domain
          </span>
        </div>
        <span style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.25, color: '#f4f4f5' }}>
          {label}
        </span>
        {subtitle && (
          <span style={{ fontSize: 11, color: '#a7f3d0', opacity: 0.85 }}>
            {subtitle}
            {typeof problemCount === 'number' ? ` · ${problemCount} starter Qs` : ''}
          </span>
        )}
        <Handle
          type="source"
          position={sourcePosition}
          style={{
            background: '#10b981',
            border: '2px solid #0a0a0c',
            width: 8,
            height: 8,
          }}
        />
      </button>
    );
  }

  if (kind === 'branch') {
    const branchStyle = isCrossLinked
      ? {
          border: 'rgba(16, 185, 129, 0.5)',
          bg: 'rgba(10, 32, 26, 0.9)',
          text: '#34d399',
        }
      : {
          border: TIER_STYLES[tier].border,
          bg: TIER_STYLES[tier].bg,
          text: TIER_STYLES[tier].text,
        };

    return (
      <div
        data-testid={`tree-branch-${nodeId}`}
        style={{
          width: isMobile ? 184 : 168,
          minHeight: isMobile ? 48 : 54,
          padding: '8px 12px',
          borderRadius: 12,
          background: branchStyle.bg,
          border: `1.5px ${isCrossLinked ? 'dashed' : 'solid'} ${branchStyle.border}`,
          color: branchStyle.text,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          gap: 2,
          boxShadow: '0 4px 14px rgba(0, 0, 0, 0.35)',
        }}
      >
        <Handle
          type="target"
          position={targetPosition}
          style={{
            background: branchStyle.text,
            border: '2px solid #0a0a0c',
            width: 7,
            height: 7,
          }}
        />
        <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.02em' }}>
          {label}
        </span>
        {subtitle && (
          <span style={{ fontSize: 10, color: '#a1a1aa' }}>
            {subtitle}
          </span>
        )}
        <Handle
          type="source"
          position={sourcePosition}
          style={{
            background: branchStyle.text,
            border: '2px solid #0a0a0c',
            width: 7,
            height: 7,
          }}
        />
      </div>
    );
  }

  // Pattern leaf node
  const tierInfo = TIER_STYLES[tier];
  const accentColor = isCrossLinked ? '#34d399' : isSelected ? '#c084fc' : '#a855f7';
  const borderColor = isSelected
    ? isCrossLinked
      ? '#34d399'
      : '#c084fc'
    : isCrossLinked
      ? 'rgba(16, 185, 129, 0.45)'
      : 'rgba(168, 85, 247, 0.3)';

  return (
    <button
      type="button"
      onClick={handleActivate}
      data-testid={`tree-node-${nodeId}`}
      aria-pressed={isSelected}
      className="explorer-tree-btn explorer-tree-pattern nodrag nopan"
      style={{
        pointerEvents: 'all',
        width: isMobile ? 232 : 244,
        minHeight: isMobile ? 68 : 72,
        padding: '10px 13px',
        borderRadius: 12,
        background: isSelected
          ? isCrossLinked
            ? 'rgba(16, 185, 129, 0.16)'
            : 'rgba(168, 85, 247, 0.18)'
          : '#13131b',
        border: `1.5px ${isCrossLinked ? 'dashed' : 'solid'} ${borderColor}`,
        boxShadow: isSelected
          ? `0 0 0 2px ${isCrossLinked ? 'rgba(52, 211, 153, 0.22)' : 'rgba(192, 132, 252, 0.24)'}, 0 8px 20px rgba(0, 0, 0, 0.45)`
          : '0 4px 12px rgba(0, 0, 0, 0.3)',
        color: '#f4f4f5',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: 6,
        textAlign: 'left',
        cursor: 'pointer',
      }}
    >
      <Handle
        type="target"
        position={targetPosition}
        style={{
          background: accentColor,
          border: '2px solid #0a0a0c',
          width: 7,
          height: 7,
        }}
      />
      <span
        style={{
          fontSize: 12.5,
          fontWeight: 600,
          lineHeight: 1.28,
          color: '#f4f4f5',
          whiteSpace: 'normal',
          wordBreak: 'break-word',
          width: '100%',
        }}
      >
        {label}
      </span>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          width: '100%',
          flexWrap: 'wrap',
        }}
      >
        <span
          style={{
            fontSize: 9,
            fontWeight: 700,
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
            padding: '1px 6px',
            borderRadius: 4,
            background: isCrossLinked ? 'rgba(16, 185, 129, 0.14)' : tierInfo.badgeBg,
            color: isCrossLinked ? '#34d399' : tierInfo.text,
          }}
        >
          {isCrossLinked && crossLinkParentName ? `Link: ${crossLinkParentName}` : tierInfo.label}
        </span>
        {typeof problemCount === 'number' && (
          <span style={{ fontSize: 10, color: '#a1a1aa', fontFamily: 'monospace' }}>
            {problemCount} Qs
          </span>
        )}
      </div>
    </button>
  );
}

export const ExplorerTreeNode = memo(ExplorerTreeNodeInner);
