'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import ReactFlow, {
  Background,
  BackgroundVariant,
  ReactFlowProvider,
  useReactFlow,
  type NodeTypes,
} from 'reactflow';
import 'reactflow/dist/style.css';
import {
  ArrowLeft,
  ArrowUpRight,
  BarChart2,
  Binary,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  ChevronUp,
  Clock,
  Compass,
  Cpu,
  ExternalLink,
  Filter,
  FolderTree,
  GitCommit,
  Layers,
  Layers2,
  Link2,
  Maximize2,
  Network,
  Search,
  Sparkles,
  Target,
  Undo2,
  X,
  Zap,
} from 'lucide-react';
import {
  MAIN_TOPICS,
  SUBTOPICS,
  filterMainTopics,
  filterPatternsForTopic,
  getCrossLinkedPatternsForTopic,
  getCurriculumStats,
  getDependentTopics,
  getPrerequisiteTopics,
  getSubtopicsForTopic,
  getTopicById,
  type PatternTier,
  type TopicTier,
} from '@/lib/dsa-roadmap/topic-data';
import { buildTopicDrillDownTree } from '@/lib/dsa-roadmap/tree-layout';
import { useSubmissionsList } from '@/hooks/usePhase3Queries';
import { ExplorerTreeNode } from './ExplorerTreeNode';

const NODE_TYPES: NodeTypes = {
  explorerNode: ExplorerTreeNode,
};

const TOPIC_ICONS: Record<
  string,
  React.ComponentType<{ size?: number; className?: string; style?: React.CSSProperties }>
> = {
  arrays: Layers,
  'binary-search': Search,
  strings: BookOpen,
  'linked-list': GitCommit,
  'stack-queue': Layers2,
  trees: FolderTree,
  'heap-priority-queue': BarChart2,
  greedy: Zap,
  backtracking: Undo2,
  graphs: Network,
  'dynamic-programming': Cpu,
  'bit-manipulation': Binary,
};

const DIFFICULTY_CONFIG = {
  Easy: { bg: 'rgba(34, 197, 94, 0.12)', text: '#4ade80', border: 'rgba(34, 197, 94, 0.25)' },
  Medium: { bg: 'rgba(245, 158, 11, 0.12)', text: '#fbbf24', border: 'rgba(245, 158, 11, 0.25)' },
  Hard: { bg: 'rgba(239, 68, 68, 0.12)', text: '#f87171', border: 'rgba(239, 68, 68, 0.25)' },
};

const TIER_COLORS: Record<TopicTier, { text: string; bg: string; border: string }> = {
  basic: { text: '#38bdf8', bg: 'rgba(56, 189, 248, 0.1)', border: 'rgba(56, 189, 248, 0.22)' },
  intermediate: { text: '#fbbf24', bg: 'rgba(251, 191, 36, 0.1)', border: 'rgba(251, 191, 36, 0.22)' },
  advanced: { text: '#c084fc', bg: 'rgba(192, 132, 252, 0.1)', border: 'rgba(192, 132, 252, 0.22)' },
};

const PATTERN_TIER_COLORS: Record<PatternTier, { text: string; bg: string; border: string; label: string }> = {
  foundation: { text: '#38bdf8', bg: 'rgba(56, 189, 248, 0.12)', border: 'rgba(56, 189, 248, 0.28)', label: 'Foundation' },
  intermediate: { text: '#fbbf24', bg: 'rgba(251, 191, 36, 0.12)', border: 'rgba(251, 191, 36, 0.28)', label: 'Intermediate' },
  advanced: { text: '#c084fc', bg: 'rgba(192, 132, 252, 0.12)', border: 'rgba(192, 132, 252, 0.28)', label: 'Advanced' },
};

interface DrillDownCanvasProps {
  activeTopicId: string;
  selectedNodeId: string | null;
  patternSearch: string;
  patternTierFilter: 'all' | PatternTier;
  isMobile: boolean;
  onSelectNode: (nodeId: string) => void;
  onBackToAll: () => void;
}

function DrillDownTreeCanvas({
  activeTopicId,
  selectedNodeId,
  patternSearch,
  patternTierFilter,
  isMobile,
  onSelectNode,
  onBackToAll,
}: DrillDownCanvasProps) {
  const reactFlow = useReactFlow();
  const activeTopic = useMemo(() => getTopicById(activeTopicId), [activeTopicId]);

  const visibleSubtopics = useMemo(
    () => filterPatternsForTopic(activeTopicId, patternSearch, patternTierFilter),
    [activeTopicId, patternSearch, patternTierFilter]
  );

  const crossLinkedPatterns = useMemo(() => {
    if (patternSearch.trim() || patternTierFilter !== 'all') return [];
    return getCrossLinkedPatternsForTopic(activeTopicId);
  }, [activeTopicId, patternSearch, patternTierFilter]);

  const getParentName = useCallback((parentId: string) => getTopicById(parentId)?.name, []);

  const layout = useMemo(() => {
    if (!activeTopic) return null;
    return buildTopicDrillDownTree({
      topic: activeTopic,
      subtopics: visibleSubtopics,
      crossLinkedPatterns,
      selectedNodeId,
      isMobile,
      onSelect: onSelectNode,
      getParentName,
    });
  }, [activeTopic, visibleSubtopics, crossLinkedPatterns, selectedNodeId, isMobile, onSelectNode, getParentName]);

  const fitTree = useCallback(
    (animate = true) => {
      if (isMobile) return;
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      requestAnimationFrame(() => {
        try {
          reactFlow.fitView({
            padding: 0.12,
            duration: animate && !reduced ? 220 : 0,
            maxZoom: 1.15,
            minZoom: 0.25,
          });
        } catch {
          // ignore before mount
        }
      });
    },
    [reactFlow, isMobile]
  );

  useEffect(() => {
    if (isMobile) return;
    const timer = window.setTimeout(() => fitTree(false), 30);
    return () => window.clearTimeout(timer);
  }, [activeTopicId, isMobile, patternTierFilter, patternSearch, fitTree]);

  const mobileGroups = useMemo(() => {
    if (!isMobile) return [];
    const tiers: PatternTier[] = ['foundation', 'intermediate', 'advanced'];
    const groups: Array<{
      id: string;
      label: string;
      color: string;
      bg: string;
      border: string;
      isCrossLinked?: boolean;
      items: typeof visibleSubtopics;
    }> = [];
    for (const tier of tiers) {
      const items = visibleSubtopics.filter((p) => (p.patternTier ?? 'intermediate') === tier);
      if (items.length === 0) continue;
      const info = PATTERN_TIER_COLORS[tier];
      groups.push({
        id: `branch:${activeTopicId}:${tier}`,
        label: info.label,
        color: info.text,
        bg: info.bg,
        border: info.border,
        items,
      });
    }
    if (crossLinkedPatterns.length > 0 && visibleSubtopics.length > 0) {
      groups.push({
        id: `branch:${activeTopicId}:related`,
        label: 'Cross-Topic Links',
        color: '#34d399',
        bg: 'rgba(16, 185, 129, 0.1)',
        border: 'rgba(16, 185, 129, 0.4)',
        isCrossLinked: true,
        items: crossLinkedPatterns,
      });
    }
    return groups;
  }, [isMobile, activeTopicId, visibleSubtopics, crossLinkedPatterns]);

  if (!activeTopic || !layout) return null;

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: isMobile ? 0 : 480,
        display: 'flex',
        flexDirection: 'column',
      }}
      data-testid="drilldown-tree-canvas"
      data-layout-ms={layout.layoutTimeMs}
    >
      {/* Floating Fit-to-View (Desktop React Flow canvas) */}
      {!isMobile && (
        <div
          style={{
            position: 'absolute',
            top: 12,
            right: 12,
            zIndex: 15,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <button
            type="button"
            onClick={() => fitTree(true)}
            aria-label="Fit tree to view"
            className="compact explorer-focus-btn"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '7px 12px',
              borderRadius: 8,
              background: 'rgba(18, 18, 24, 0.92)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              color: '#e4e4e7',
              fontSize: 11,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Maximize2 size={13} />
            <span>Fit View</span>
          </button>
        </div>
      )}

      {/* Empty filter result inside active domain */}
      {visibleSubtopics.length === 0 ? (
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            padding: 24,
            textAlign: 'center',
            color: '#a1a1aa',
          }}
        >
          <Search size={22} style={{ color: '#52525b' }} />
          <p style={{ margin: 0, fontSize: 13, color: '#f4f4f5', fontWeight: 600 }}>
            No patterns in {activeTopic.name} match the current filter.
          </p>
          <button
            type="button"
            onClick={onBackToAll}
            className="compact explorer-focus-btn"
            style={{
              background: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              borderRadius: 8,
              color: '#f4f4f5',
              padding: '7px 14px',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Back to All Topics
          </button>
        </div>
      ) : isMobile ? (
        /* Mobile Vertical Drill-Down Tree: readable full-size nodes with curved spine connectors */
        <div
          className="custom-scrollbar"
          data-testid="mobile-vertical-tree"
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            overflowX: 'hidden',
            padding: '14px 14px 156px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 0,
          }}
        >
          {/* Selected Domain Root Card */}
          <button
            type="button"
            onClick={() => onSelectNode(activeTopic.id)}
            data-testid={`tree-node-${activeTopic.id}`}
            aria-pressed={selectedNodeId === activeTopic.id}
            className="explorer-tree-btn explorer-tree-root"
            style={{
              width: '100%',
              flexShrink: 0,
              minHeight: 74,
              padding: '12px 14px',
              borderRadius: 14,
              background: selectedNodeId === activeTopic.id ? '#0b3b2c' : '#101c18',
              border: `2px solid ${selectedNodeId === activeTopic.id ? '#34d399' : '#10b981'}`,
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#10b981', flexShrink: 0 }} />
              <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: '#34d399' }}>
                Selected Domain
              </span>
            </div>
            <span style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.25 }}>{activeTopic.name}</span>
            <span style={{ fontSize: 11.5, color: '#a7f3d0', opacity: 0.9 }}>
              {visibleSubtopics.length} pattern{visibleSubtopics.length === 1 ? '' : 's'} · {activeTopic.problems.length} starter Qs
            </span>
          </button>

          {/* Indented Tier Branches & Pattern Cards */}
          <div style={{ display: 'flex', flexDirection: 'column', paddingLeft: 14, marginTop: 0, flexShrink: 0 }}>
            {mobileGroups.map((group, gIdx) => {
              const isLastGroup = gIdx === mobileGroups.length - 1;
              return (
                <div
                  key={group.id}
                  style={{
                    position: 'relative',
                    paddingLeft: 18,
                    paddingTop: 14,
                    paddingBottom: isLastGroup ? 4 : 6,
                  }}
                >
                  {/* Vertical Spine */}
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      bottom: isLastGroup ? 'calc(100% - 30px)' : 0,
                      width: 1.5,
                      background: group.isCrossLinked ? 'rgba(16, 185, 129, 0.45)' : 'rgba(161, 161, 170, 0.35)',
                    }}
                  />
                  {/* Curved Elbow to Branch Pill */}
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 16,
                      width: 16,
                      height: 14,
                      borderLeft: `1.5px ${group.isCrossLinked ? 'dashed' : 'solid'} ${group.color}`,
                      borderBottom: `1.5px ${group.isCrossLinked ? 'dashed' : 'solid'} ${group.color}`,
                      borderBottomLeftRadius: 8,
                      opacity: 0.75,
                    }}
                  />

                  <div
                    data-testid={`tree-branch-${group.id}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '5px 11px',
                      borderRadius: 10,
                      background: group.bg,
                      border: `1.5px ${group.isCrossLinked ? 'dashed' : 'solid'} ${group.border}`,
                      color: group.color,
                      fontSize: 12,
                      fontWeight: 700,
                      marginBottom: 8,
                    }}
                  >
                    <span>{group.label}</span>
                    <span style={{ fontSize: 10.5, fontWeight: 500, color: '#d4d4d8', opacity: 0.85 }}>
                      {group.items.length} {group.isCrossLinked ? 'shared' : group.items.length === 1 ? 'pattern' : 'patterns'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingLeft: 10 }}>
                    {group.items.map((pat, pIdx) => {
                      const isSelected = selectedNodeId === pat.id;
                      const isLastItem = pIdx === group.items.length - 1;
                      const parentName = group.isCrossLinked && pat.parentId ? getParentName(pat.parentId) : undefined;
                      const pTierInfo = PATTERN_TIER_COLORS[pat.patternTier ?? 'intermediate'];
                      return (
                        <div key={`${group.id}-${pat.id}`} style={{ position: 'relative', paddingLeft: 14 }}>
                          <span
                            aria-hidden="true"
                            style={{
                              position: 'absolute',
                              left: 0,
                              top: -8,
                              bottom: isLastItem ? '50%' : -8,
                              width: 1.5,
                              background: group.isCrossLinked ? 'rgba(16, 185, 129, 0.35)' : 'rgba(168, 85, 247, 0.32)',
                            }}
                          />
                          <span
                            aria-hidden="true"
                            style={{
                              position: 'absolute',
                              left: 0,
                              top: 'calc(50% - 10px)',
                              width: 13,
                              height: 10,
                              borderLeft: `1.5px ${group.isCrossLinked ? 'dashed' : 'solid'} ${group.color}`,
                              borderBottom: `1.5px ${group.isCrossLinked ? 'dashed' : 'solid'} ${group.color}`,
                              borderBottomLeftRadius: 7,
                              opacity: 0.7,
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => onSelectNode(pat.id)}
                            data-testid={`tree-node-${pat.id}`}
                            aria-pressed={isSelected}
                            className="explorer-tree-btn explorer-tree-pattern"
                            style={{
                              width: '100%',
                              minHeight: 56,
                              padding: '10px 12px',
                              borderRadius: 12,
                              background: isSelected
                                ? group.isCrossLinked
                                  ? 'rgba(16, 185, 129, 0.16)'
                                  : 'rgba(168, 85, 247, 0.18)'
                                : '#13131b',
                              border: `1.5px ${group.isCrossLinked ? 'dashed' : 'solid'} ${
                                isSelected
                                  ? group.isCrossLinked
                                    ? '#34d399'
                                    : '#c084fc'
                                  : group.isCrossLinked
                                    ? 'rgba(16, 185, 129, 0.42)'
                                    : 'rgba(168, 85, 247, 0.28)'
                              }`,
                              color: '#f4f4f5',
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'flex-start',
                              gap: 5,
                              textAlign: 'left',
                              cursor: 'pointer',
                            }}
                          >
                            <span style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.3, whiteSpace: 'normal', wordBreak: 'break-word', width: '100%' }}>
                              {pat.name}
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 6, flexWrap: 'wrap' }}>
                              <span
                                style={{
                                  fontSize: 9.5,
                                  fontWeight: 700,
                                  textTransform: 'uppercase',
                                  letterSpacing: '0.04em',
                                  padding: '1px 6px',
                                  borderRadius: 4,
                                  background: group.isCrossLinked ? 'rgba(16, 185, 129, 0.14)' : pTierInfo.bg,
                                  color: group.isCrossLinked ? '#34d399' : pTierInfo.text,
                                }}
                              >
                                {group.isCrossLinked && parentName ? `Link: ${parentName}` : pTierInfo.label}
                              </span>
                              <span style={{ fontSize: 10.5, color: '#a1a1aa', fontFamily: 'monospace' }}>
                                {pat.problems.length} Qs
                              </span>
                            </div>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <ReactFlow
          nodes={layout.nodes}
          edges={layout.edges}
          nodeTypes={NODE_TYPES}
          onNodeClick={(_evt, node) => {
            if (node.data?.kind !== 'branch' && node.data?.nodeId) {
              onSelectNode(node.data.nodeId);
            }
          }}
          fitView
          fitViewOptions={{ padding: 0.12, minZoom: 0.25, maxZoom: 1.15 }}
          minZoom={0.2}
          maxZoom={1.8}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable
          zoomOnScroll
          panOnScroll={false}
          panOnDrag
          proOptions={{ hideAttribution: true }}
          style={{ background: 'transparent', width: '100%', height: '100%' }}
        >
          <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="rgba(255,255,255,0.06)" />
        </ReactFlow>
      )}
    </div>
  );
}

export function TopicExplorerTab() {
  // Main-topic catalogue filter state (preserved & restored when returning from drill-down)
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTier, setSelectedTier] = useState<'all' | TopicTier>('all');
  const savedFilterRef = useRef<{ search: string; tier: 'all' | TopicTier }>({
    search: '',
    tier: 'all',
  });

  // Active drill-down domain (null = show all 12 main topics)
  const [activeTopicId, setActiveTopicId] = useState<string | null>(null);

  // Scoped pattern search & tier filter inside an active domain tree
  const [patternSearch, setPatternSearch] = useState('');
  const [patternTierFilter, setPatternTierFilter] = useState<'all' | PatternTier>('all');

  // Selected node driving the left-side practice panel
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  // Mobile bottom drawer visibility & viewport detection
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  // Preserved user attempt & accepted status lookup (never marks external recs attempted)
  const { data: userSubmissions } = useSubmissionsList({ limit: 500 });
  const userProgressBySlug = useMemo(() => {
    const map = new Map<string, { attempts: number; accepted: boolean; lastStatus: string }>();
    if (!Array.isArray(userSubmissions)) return map;
    for (const sub of userSubmissions) {
      const slug = (sub.problemSlug || '').toLowerCase();
      if (!slug) continue;
      const prev = map.get(slug);
      const isAcc = sub.submissionStatus === 'Accepted';
      if (!prev) {
        map.set(slug, { attempts: 1, accepted: isAcc, lastStatus: sub.submissionStatus });
      } else {
        map.set(slug, {
          attempts: prev.attempts + 1,
          accepted: prev.accepted || isAcc,
          lastStatus: prev.lastStatus,
        });
      }
    }
    return map;
  }, [userSubmissions]);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 899px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const curriculumStats = useMemo(() => getCurriculumStats(), []);

  const activeTopic = useMemo(
    () => (activeTopicId ? getTopicById(activeTopicId) ?? null : null),
    [activeTopicId]
  );

  const selectedNode = useMemo(
    () => (selectedNodeId ? getTopicById(selectedNodeId) ?? null : null),
    [selectedNodeId]
  );

  const visibleMainTopics = useMemo(
    () => filterMainTopics(searchQuery, selectedTier),
    [searchQuery, selectedTier]
  );

  // Enter drill-down tree for a main topic (hides main-topic catalogue & saves filters)
  const handleEnterTopic = useCallback(
    (topicId: string) => {
      savedFilterRef.current = { search: searchQuery, tier: selectedTier };
      setActiveTopicId(topicId);
      setSelectedNodeId(topicId);
      setPatternSearch('');
      setPatternTierFilter('all');
      if (isMobile) setMobileDrawerOpen(false);
    },
    [searchQuery, selectedTier, isMobile]
  );

  // Return to all 12 main topics and restore previous search & tier filter
  const handleBackToAll = useCallback(() => {
    setActiveTopicId(null);
    setSelectedNodeId(null);
    setPatternSearch('');
    setPatternTierFilter('all');
    setSearchQuery(savedFilterRef.current.search);
    setSelectedTier(savedFilterRef.current.tier);
    setMobileDrawerOpen(false);
  }, []);

  // Select any node (domain root, pattern, or cross-linked canonical pattern)
  const handleSelectTreeNode = useCallback(
    (nodeId: string) => {
      setSelectedNodeId(nodeId);
      if (isMobile) {
        setMobileDrawerOpen(true);
      }
    },
    [isMobile]
  );

  // Jump directly to a prerequisite or cross-linked pattern inside its owning domain tree
  const handleJumpToPattern = useCallback(
    (targetId: string) => {
      const target = getTopicById(targetId);
      if (!target) return;
      if (target.level === 2 && target.parentId) {
        if (!activeTopicId) {
          savedFilterRef.current = { search: searchQuery, tier: selectedTier };
        }
        setActiveTopicId(target.parentId);
        setPatternSearch('');
        setPatternTierFilter('all');
        setSelectedNodeId(target.id);
      } else if (target.level === 1) {
        handleEnterTopic(target.id);
      } else {
        setSelectedNodeId(target.id);
      }
      if (isMobile) setMobileDrawerOpen(true);
    },
    [activeTopicId, searchQuery, selectedTier, handleEnterTopic, isMobile]
  );

  // Keyboard shortcut: Escape exits drill-down (or closes mobile drawer first)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (mobileDrawerOpen) {
        setMobileDrawerOpen(false);
      } else if (activeTopicId) {
        handleBackToAll();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileDrawerOpen, activeTopicId, handleBackToAll]);

  const selectedPrerequisites = useMemo(
    () => (selectedNodeId ? getPrerequisiteTopics(selectedNodeId) : []),
    [selectedNodeId]
  );
  const selectedDependents = useMemo(
    () => (selectedNodeId ? getDependentTopics(selectedNodeId) : []),
    [selectedNodeId]
  );

  const renderProblemsContent = (isDrawer = false) => {
    if (!selectedNode) {
      return (
        <div
          style={{
            padding: isDrawer ? '24px 16px' : '36px 24px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: 16,
            marginTop: isDrawer ? 0 : 'auto',
            marginBottom: isDrawer ? 0 : 'auto',
          }}
        >
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: '50%',
              background: 'rgba(16, 185, 129, 0.08)',
              border: '1px solid rgba(16, 185, 129, 0.2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#10b981',
            }}
          >
            <Compass size={22} />
          </div>

          <div>
            <h3 style={{ fontSize: 15, fontWeight: 600, color: '#f4f4f5', margin: '0 0 6px 0' }}>
              Select a Topic or Pattern
            </h3>
            <p style={{ fontSize: 12, color: '#a1a1aa', margin: 0, lineHeight: 1.55 }}>
              Explore {curriculumStats.mainTopics} domains and {curriculumStats.subtopics} patterns.
              Select any domain to open its interactive drill-down tree and practice set.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setSelectedNodeId('dsa-roadmap');
              if (isDrawer) setMobileDrawerOpen(true);
            }}
            className="compact explorer-focus-btn"
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: '#34d399',
              background: 'rgba(16, 185, 129, 0.08)',
              border: '1px solid rgba(16, 185, 129, 0.25)',
              borderRadius: 8,
              padding: '8px 14px',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Sparkles size={12} /> Explore Starter Set
          </button>
        </div>
      );
    }

    const patternTierInfo = selectedNode.patternTier
      ? PATTERN_TIER_COLORS[selectedNode.patternTier]
      : null;

    return (
      <div
        data-testid="practice-panel"
        style={{
          padding: isDrawer ? '16px 18px 28px 18px' : '22px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        {/* Header Badges & Clear Button */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  letterSpacing: '0.07em',
                  textTransform: 'uppercase',
                  padding: '3px 8px',
                  borderRadius: 4,
                  background:
                    selectedNode.level === 0
                      ? 'rgba(16, 185, 129, 0.15)'
                      : selectedNode.level === 1
                        ? 'rgba(56, 189, 248, 0.15)'
                        : 'rgba(168, 85, 247, 0.15)',
                  color:
                    selectedNode.level === 0
                      ? '#34d399'
                      : selectedNode.level === 1
                        ? '#38bdf8'
                        : '#c084fc',
                  border: `1px solid ${
                    selectedNode.level === 0
                      ? 'rgba(16, 185, 129, 0.3)'
                      : selectedNode.level === 1
                        ? 'rgba(56, 189, 248, 0.3)'
                        : 'rgba(168, 85, 247, 0.3)'
                  }`,
                }}
              >
                {selectedNode.level === 0
                  ? 'Curriculum Root'
                  : selectedNode.level === 1
                    ? 'Main Domain'
                    : 'Pattern / Subtopic'}
              </span>

              {patternTierInfo && (
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    padding: '3px 7px',
                    borderRadius: 4,
                    background: patternTierInfo.bg,
                    color: patternTierInfo.text,
                    border: `1px solid ${patternTierInfo.border}`,
                  }}
                >
                  {patternTierInfo.label}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                if (isDrawer) {
                  setMobileDrawerOpen(false);
                } else {
                  setSelectedNodeId(activeTopicId);
                }
              }}
              aria-label={isDrawer ? 'Close practice drawer' : 'Clear pattern selection'}
              className="compact explorer-focus-btn"
              style={{
                background: 'transparent',
                border: 'none',
                color: '#71717a',
                cursor: 'pointer',
                padding: 4,
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <X size={15} />
            </button>
          </div>

          <h2 style={{ fontSize: isDrawer ? 17 : 18, fontWeight: 700, color: '#f4f4f5', margin: '0 0 6px 0', lineHeight: 1.3 }}>
            {selectedNode.name}
          </h2>

          {selectedNode.summary && (
            <p style={{ fontSize: 12, color: '#a1a1aa', margin: 0, lineHeight: 1.55 }}>
              {selectedNode.summary}
            </p>
          )}
        </div>

        {/* Complexity Badges */}
        {selectedNode.complexity && (
          <div
            style={{
              background: '#111116',
              border: '1px solid rgba(255,255,255,0.06)',
              borderRadius: 10,
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 11 }}>
              <span style={{ color: '#38bdf8', fontFamily: 'monospace', fontWeight: 600 }}>
                Time: {selectedNode.complexity.time}
              </span>
              <span style={{ color: '#52525b' }}>·</span>
              <span style={{ color: '#c084fc', fontFamily: 'monospace', fontWeight: 600 }}>
                Space: {selectedNode.complexity.space}
              </span>
            </div>
            {selectedNode.complexity.note && (
              <p style={{ margin: 0, fontSize: 11, color: '#71717a', lineHeight: 1.4 }}>
                {selectedNode.complexity.note}
              </p>
            )}
          </div>
        )}

        {/* Learning Objectives */}
        {selectedNode.learningObjectives && selectedNode.learningObjectives.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, fontWeight: 700, letterSpacing: '0.06em', color: '#71717a', textTransform: 'uppercase' }}>
              <Target size={11} />
              <span>Learning Objectives</span>
            </div>
            <ul style={{ margin: 0, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5, color: '#d4d4d8', lineHeight: 1.45 }}>
              {selectedNode.learningObjectives.map((obj, idx) => (
                <li key={idx}>{obj}</li>
              ))}
            </ul>
          </div>
        )}

        {/* True Prerequisites & Related Links (separate from parentId membership) */}
        {(selectedPrerequisites.length > 0 || (selectedNode.relatedPatternIds && selectedNode.relatedPatternIds.length > 0) || selectedDependents.length > 0) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {selectedPrerequisites.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
                <span style={{ fontSize: 9.5, fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Prerequisites:
                </span>
                {selectedPrerequisites.map((pre) => (
                  <button
                    key={pre.id}
                    type="button"
                    onClick={() => handleJumpToPattern(pre.id)}
                    className="compact explorer-focus-btn"
                    style={{
                      fontSize: 10.5,
                      fontWeight: 600,
                      color: '#38bdf8',
                      background: 'rgba(56, 189, 248, 0.1)',
                      border: '1px solid rgba(56, 189, 248, 0.25)',
                      borderRadius: 6,
                      padding: '2px 7px',
                      cursor: 'pointer',
                    }}
                  >
                    {pre.name}
                  </button>
                ))}
              </div>
            )}

            {selectedNode.relatedPatternIds && selectedNode.relatedPatternIds.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
                <span style={{ fontSize: 9.5, fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <Link2 size={10} /> Related:
                </span>
                {selectedNode.relatedPatternIds.map((rid) => {
                  const rel = getTopicById(rid);
                  if (!rel) return null;
                  return (
                    <button
                      key={rid}
                      type="button"
                      onClick={() => handleJumpToPattern(rid)}
                      className="compact explorer-focus-btn"
                      style={{
                        fontSize: 10.5,
                        fontWeight: 600,
                        color: '#34d399',
                        background: 'rgba(16, 185, 129, 0.1)',
                        border: '1px solid rgba(16, 185, 129, 0.25)',
                        borderRadius: 6,
                        padding: '2px 7px',
                        cursor: 'pointer',
                      }}
                    >
                      {rel.name}
                    </button>
                  );
                })}
              </div>
            )}

            {selectedDependents.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
                <span style={{ fontSize: 9.5, fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Unlocks:
                </span>
                {selectedDependents.slice(0, 4).map((dep) => (
                  <button
                    key={dep.id}
                    type="button"
                    onClick={() => handleJumpToPattern(dep.id)}
                    className="compact explorer-focus-btn"
                    style={{
                      fontSize: 10,
                      fontWeight: 500,
                      color: '#c084fc',
                      background: 'rgba(168, 85, 247, 0.08)',
                      border: '1px solid rgba(168, 85, 247, 0.2)',
                      borderRadius: 6,
                      padding: '2px 6px',
                      cursor: 'pointer',
                    }}
                  >
                    {dep.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Practice Problems List */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, gap: 8 }}>
            <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', color: '#71717a', textTransform: 'uppercase' }}>
              Practice Problems ({selectedNode.problems.length})
            </span>
            <span style={{ fontSize: 10, color: '#52525b', fontFamily: 'monospace' }}>
              Easy → Hard
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            {selectedNode.problems.map((prob, idx) => {
              const diff = DIFFICULTY_CONFIG[prob.difficulty] || DIFFICULTY_CONFIG.Medium;
              const userProg = prob.slug ? userProgressBySlug.get(prob.slug.toLowerCase()) : undefined;
              const platformLabel =
                prob.platform === 'cses'
                  ? 'CSES'
                  : prob.platform === 'atcoder'
                    ? 'AtCoder'
                    : prob.platform === 'geeksforgeeks'
                      ? 'GFG'
                      : 'LeetCode';

              return (
                <div
                  key={prob.canonicalId || prob.slug || prob.title}
                  className="problem-card"
                  style={{
                    background: '#111116',
                    border: '1px solid rgba(255, 255, 255, 0.06)',
                    borderRadius: 10,
                    padding: '12px 13px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 7,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 7, minWidth: 0 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#52525b', fontFamily: 'monospace', flexShrink: 0 }}>
                        #{idx + 1}
                      </span>
                      <span style={{ fontSize: 12.5, fontWeight: 600, color: '#f4f4f5', lineHeight: 1.38, wordBreak: 'break-word' }}>
                        {prob.title}
                      </span>
                    </div>

                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: 4,
                        background: diff.bg,
                        color: diff.text,
                        border: `1px solid ${diff.border}`,
                        flexShrink: 0,
                      }}
                    >
                      {prob.difficulty}
                    </span>
                  </div>

                  {/* Status badges: preserves real student progress vs external recommendation */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
                    {userProg?.accepted ? (
                      <span style={{ fontSize: 9.5, fontWeight: 600, color: '#34d399', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <CheckCircle2 size={10} /> Solved ({userProg.attempts} attempt{userProg.attempts === 1 ? '' : 's'})
                      </span>
                    ) : userProg ? (
                      <span style={{ fontSize: 9.5, fontWeight: 600, color: '#fbbf24', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <Clock size={10} /> Attempted ({userProg.lastStatus})
                      </span>
                    ) : (
                      <span style={{ fontSize: 9.5, fontWeight: 500, color: '#71717a' }}>
                        External practice · Not attempted
                      </span>
                    )}

                    {prob.isPremium && (
                      <span
                        style={{
                          fontSize: 9,
                          fontWeight: 700,
                          padding: '1px 5px',
                          borderRadius: 3,
                          background: 'rgba(245, 158, 11, 0.14)',
                          color: '#fbbf24',
                          border: '1px solid rgba(245, 158, 11, 0.25)',
                        }}
                      >
                        Premium
                      </span>
                    )}

                    {prob.sharedWith && prob.sharedWith.length > 0 && prob.sharedWith.map((sw) => {
                      const related = getTopicById(sw);
                      return (
                        <button
                          key={sw}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleJumpToPattern(sw);
                          }}
                          className="compact explorer-focus-btn"
                          style={{
                            fontSize: 9,
                            fontWeight: 600,
                            padding: '1px 5px',
                            borderRadius: 3,
                            background: 'rgba(168, 85, 247, 0.1)',
                            color: '#c084fc',
                            border: '1px solid rgba(168, 85, 247, 0.22)',
                            cursor: 'pointer',
                          }}
                          title={`Jump to ${related?.name || sw}`}
                        >
                          {related?.name || sw}
                        </button>
                      );
                    })}
                  </div>

                  {/* Action Links (Preserves Solve in FailureAtlas / Praxis route) */}
                  <div style={{ display: 'flex', gap: 10, marginTop: 2, alignItems: 'center', flexWrap: 'wrap' }}>
                    {prob.slug && (
                      <Link
                        href={`/problems/${prob.slug}`}
                        className="compact explorer-focus-btn"
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          color: '#10b981',
                          textDecoration: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        Solve in Praxis <ArrowUpRight size={11} />
                      </Link>
                    )}
                    {prob.url && (
                      <a
                        href={prob.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="compact explorer-focus-btn"
                        style={{
                          fontSize: 11,
                          color: '#a1a1aa',
                          textDecoration: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          marginLeft: 'auto',
                        }}
                      >
                        {platformLabel} <ExternalLink size={10} />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Distribution note when not 2/2/1 */}
        {selectedNode.verificationNotes && (
          <p style={{ margin: 0, fontSize: 10.5, color: '#71717a', lineHeight: 1.45, fontStyle: 'italic' }}>
            Note: {selectedNode.verificationNotes}
          </p>
        )}

        {/* Learning Resources (distinct from practice problems) */}
        {selectedNode.resources && selectedNode.resources.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7, paddingTop: 10, borderTop: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, fontWeight: 700, letterSpacing: '0.06em', color: '#71717a', textTransform: 'uppercase' }}>
              <BookOpen size={11} />
              <span>Learning Resources</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {selectedNode.resources.map((res) => (
                <a
                  key={res.url + res.title}
                  href={res.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="compact explorer-focus-btn"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '6px 9px',
                    borderRadius: 7,
                    background: 'rgba(255,255,255,0.025)',
                    border: '1px solid rgba(255,255,255,0.06)',
                    textDecoration: 'none',
                    color: '#d4d4d8',
                    fontSize: 11,
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {res.title}
                  </span>
                  <span style={{ fontSize: 9.5, color: '#71717a', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                    {res.source} <ExternalLink size={9} />
                  </span>
                </a>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      style={{
        display: 'flex',
        flex: 1,
        height: '100%',
        width: '100%',
        background: '#0a0a0c',
        color: '#e4e4e7',
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      <style>{`
        .explorer-sidebar {
          width: 380px;
          flex-shrink: 0;
          background: #0e0e12;
          border-right: 1px solid rgba(255, 255, 255, 0.07);
          display: flex;
          flex-direction: column;
          overflow-y: auto;
          overflow-x: hidden;
        }

        .explorer-main-canvas {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          background: radial-gradient(circle at 50% 0%, rgba(16, 185, 129, 0.03) 0%, transparent 60%), #0a0a0c;
        }

        .explorer-catalog-scroll {
          flex: 1;
          overflow-y: auto;
          overflow-x: hidden;
        }

        .top-control-bar {
          padding: 14px 24px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.06);
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          background: rgba(10, 10, 12, 0.9);
          backdrop-filter: blur(12px);
          z-index: 20;
          flex-shrink: 0;
        }

        .dag-visual-container {
          padding: 32px 28px 64px 28px;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 0;
        }

        .topic-pill-container {
          width: 100%;
          max-width: 1120px;
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
          gap: 12px;
          padding: 4px 0;
        }

        .topic-pill {
          transition: border-color 160ms ease, background 160ms ease, transform 160ms ease;
        }
        .topic-pill:hover {
          transform: translateY(-1px);
          border-color: rgba(56, 189, 248, 0.45) !important;
        }

        .explorer-tree-btn {
          pointer-events: all;
        }
        .explorer-focus-btn:focus-visible,
        .topic-pill:focus-visible,
        .explorer-tree-btn:focus-visible {
          outline: 2px solid #ff5f52;
          outline-offset: 2px;
        }

        .problem-card {
          transition: border-color 150ms ease, background 150ms ease;
        }
        .problem-card:hover {
          background: #15151c !important;
          border-color: rgba(255, 255, 255, 0.14) !important;
        }

        .tier-btn {
          transition: background 140ms ease, color 140ms ease, border-color 140ms ease;
        }
        .tier-btn:hover {
          color: #f4f4f5;
        }

        .mobile-drawer-backdrop,
        .mobile-drawer-sheet,
        .mobile-floating-pill {
          display: none;
        }

        @media (prefers-reduced-motion: reduce) {
          .topic-pill,
          .problem-card,
          .tier-btn,
          .explorer-tree-btn {
            transition: none !important;
          }
          .topic-pill:hover {
            transform: none !important;
          }
        }

        @media (max-width: 899px) {
          .explorer-sidebar {
            display: none !important;
          }
          .explorer-main-canvas {
            width: 100% !important;
            flex: 1 1 100% !important;
          }
          .top-control-bar {
            padding: 10px 12px !important;
            gap: 8px !important;
          }
          .search-input-wrapper {
            max-width: 100% !important;
            width: 100% !important;
          }
          .tier-switcher-wrapper {
            width: 100% !important;
            overflow-x: auto !important;
            -webkit-overflow-scrolling: touch;
            scrollbar-width: none;
          }
          .tier-switcher-wrapper::-webkit-scrollbar {
            display: none;
          }
          .topic-counter-text {
            width: 100% !important;
            text-align: right !important;
          }
          .dag-visual-container {
            padding: 18px 12px 104px 12px !important;
          }
          .topic-pill-container {
            grid-template-columns: 1fr !important;
            gap: 8px !important;
          }
          .mobile-drawer-backdrop {
            display: block !important;
            position: fixed;
            inset: 0;
            background: rgba(0, 0, 0, 0.72);
            backdrop-filter: blur(4px);
            z-index: 10000;
          }
          .mobile-drawer-sheet {
            display: flex !important;
            position: fixed;
            bottom: 0;
            left: 0;
            right: 0;
            max-height: 82dvh;
            background: #0e0e13;
            border-top: 1px solid rgba(255, 255, 255, 0.14);
            border-radius: 20px 20px 0 0;
            z-index: 10001;
            flex-direction: column;
            box-shadow: 0 -12px 40px rgba(0, 0, 0, 0.85);
            overflow: hidden;
          }
          .mobile-floating-pill {
            display: flex !important;
            position: fixed;
            bottom: calc(76px + env(safe-area-inset-bottom, 0px) + 12px);
            left: 50%;
            transform: translateX(-50%);
            z-index: 1000;
            max-width: calc(100vw - 24px);
          }
        }
      `}</style>

      {/* ─── LEFT PRACTICE PANEL (Desktop) ─── */}
      <aside className="explorer-sidebar custom-scrollbar" aria-label="Pattern details and practice problems">
        {renderProblemsContent(false)}
      </aside>

      {/* ─── RIGHT WORKSPACE: Main Topic Catalogue OR Selected Domain Drill-Down Tree ─── */}
      <main className="explorer-main-canvas">
        {!activeTopic ? (
          <>
            {/* Top Control Bar: Main Catalogue Search & Tier Filter */}
            <div className="top-control-bar">
              <div className="search-input-wrapper" style={{ position: 'relative', width: '100%', maxWidth: 320 }}>
                <Search
                  size={14}
                  style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: '#71717a' }}
                />
                <input
                  type="text"
                  aria-label="Search topics and patterns"
                  placeholder="Search topics or patterns (e.g. KMP, Trie)..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="explorer-focus-btn"
                  style={{
                    width: '100%',
                    background: '#141419',
                    border: '1px solid rgba(255, 255, 255, 0.09)',
                    borderRadius: 8,
                    padding: '8px 32px 8px 34px',
                    fontSize: 12,
                    color: '#f4f4f5',
                    outline: 'none',
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery('')}
                    className="compact explorer-focus-btn"
                    style={{
                      position: 'absolute',
                      right: 10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'transparent',
                      border: 'none',
                      color: '#71717a',
                      cursor: 'pointer',
                      padding: 2,
                    }}
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              <div className="tier-switcher-wrapper" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 11, color: '#71717a', fontWeight: 600, marginRight: 2, display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                  <Filter size={11} /> TIER:
                </span>
                {(['all', 'basic', 'intermediate', 'advanced'] as const).map((tier) => {
                  const isActive = selectedTier === tier;
                  return (
                    <button
                      key={tier}
                      type="button"
                      className="compact tier-btn explorer-focus-btn"
                      aria-pressed={isActive}
                      onClick={() => setSelectedTier(tier)}
                      style={{
                        background: isActive ? 'rgba(255, 95, 82, 0.14)' : 'transparent',
                        border: `1px solid ${isActive ? 'rgba(255, 95, 82, 0.38)' : 'transparent'}`,
                        color: isActive ? '#ff5f52' : '#a1a1aa',
                        borderRadius: 6,
                        padding: '5px 10px',
                        fontSize: 11,
                        fontWeight: 600,
                        textTransform: 'capitalize',
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      {tier}
                    </button>
                  );
                })}
              </div>

              <div className="topic-counter-text" style={{ fontSize: 11, color: '#a1a1aa', fontFamily: 'monospace' }}>
                {visibleMainTopics.length} of {MAIN_TOPICS.length} Domains · {SUBTOPICS.length} Patterns
              </div>
            </div>

            {/* Level 0 Root + Level 1 Main Topic Catalogue */}
            <div className="explorer-catalog-scroll custom-scrollbar" data-testid="main-topic-catalogue">
              <div className="dag-visual-container">
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedNodeId('dsa-roadmap');
                      if (isMobile) setMobileDrawerOpen(true);
                    }}
                    className="compact topic-pill explorer-focus-btn"
                    style={{
                      background: selectedNodeId === 'dsa-roadmap' ? '#064e3b' : '#121217',
                      border: `1.5px solid ${selectedNodeId === 'dsa-roadmap' ? '#10b981' : 'rgba(16, 185, 129, 0.4)'}`,
                      boxShadow: selectedNodeId === 'dsa-roadmap' ? '0 0 20px rgba(16, 185, 129, 0.25)' : 'none',
                      borderRadius: 24,
                      padding: '10px 22px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 10,
                      cursor: 'pointer',
                      color: '#f4f4f5',
                    }}
                  >
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        background: '#10b981',
                        boxShadow: '0 0 8px #10b981',
                      }}
                    />
                    <span style={{ fontSize: 14, fontWeight: 700, letterSpacing: '0.02em' }}>
                      DSA Roadmap
                    </span>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 600,
                        color: '#34d399',
                        background: 'rgba(16, 185, 129, 0.15)',
                        padding: '2px 8px',
                        borderRadius: 12,
                      }}
                    >
                      {MAIN_TOPICS.length} Domains
                    </span>
                  </button>

                  <div
                    style={{
                      width: 2,
                      height: 28,
                      background: 'linear-gradient(to bottom, rgba(16, 185, 129, 0.45), rgba(56, 189, 248, 0.25))',
                    }}
                  />
                </div>

                <div className="topic-pill-container">
                  {visibleMainTopics.map((topic) => {
                    const IconComponent = TOPIC_ICONS[topic.id] || BookOpen;
                    const isSelected = selectedNodeId === topic.id;
                    const subCount = getSubtopicsForTopic(topic.id).length;
                    const tierInfo = TIER_COLORS[topic.tier || 'basic'];

                    return (
                      <button
                        key={topic.id}
                        type="button"
                        data-testid={`main-topic-${topic.id}`}
                        onClick={() => handleEnterTopic(topic.id)}
                        className="compact topic-pill explorer-focus-btn"
                        style={{
                          background: isSelected ? '#1c1c24' : '#121217',
                          border: `1.5px solid ${isSelected ? '#38bdf8' : 'rgba(255, 255, 255, 0.08)'}`,
                          boxShadow: isSelected ? '0 0 16px rgba(56, 189, 248, 0.2)' : 'none',
                          borderRadius: 14,
                          padding: '12px 14px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 11,
                          cursor: 'pointer',
                          color: '#f4f4f5',
                          textAlign: 'left',
                          width: '100%',
                        }}
                      >
                        <div
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 9,
                            background: isSelected ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: isSelected ? '#38bdf8' : '#a1a1aa',
                            flexShrink: 0,
                          }}
                        >
                          <IconComponent size={16} />
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1, minWidth: 0 }}>
                          <span style={{ fontSize: 13.5, fontWeight: 600, color: '#f4f4f5', lineHeight: 1.25 }}>
                            {topic.name}
                          </span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 10.5, color: '#a1a1aa' }}>
                              {subCount} patterns
                            </span>
                            {topic.tier && (
                              <span
                                style={{
                                  fontSize: 9,
                                  fontWeight: 700,
                                  textTransform: 'uppercase',
                                  color: tierInfo.text,
                                  background: tierInfo.bg,
                                  border: `1px solid ${tierInfo.border}`,
                                  padding: '0 5px',
                                  borderRadius: 4,
                                }}
                              >
                                {topic.tier}
                              </span>
                            )}
                          </div>
                        </div>

                        <ChevronRight size={15} style={{ color: '#71717a', flexShrink: 0 }} />
                      </button>
                    );
                  })}
                </div>

                {visibleMainTopics.length === 0 && (
                  <div
                    style={{
                      padding: '48px 16px',
                      textAlign: 'center',
                      color: '#a1a1aa',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 12,
                    }}
                  >
                    <Search size={24} style={{ color: '#52525b' }} />
                    <div>
                      <p style={{ margin: '0 0 4px 0', fontSize: 14, color: '#f4f4f5', fontWeight: 600 }}>
                        No topics matching &ldquo;{searchQuery}&rdquo;
                      </p>
                      <p style={{ margin: 0, fontSize: 12 }}>
                        Try another keyword or reset the tier filter.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedTier('all');
                      }}
                      className="compact explorer-focus-btn"
                      style={{
                        background: 'rgba(255, 255, 255, 0.06)',
                        border: '1px solid rgba(255, 255, 255, 0.14)',
                        borderRadius: 8,
                        color: '#f4f4f5',
                        padding: '7px 14px',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Clear Filters
                    </button>
                  </div>
                )}
              </div>
            </div>
          </>
        ) : (
          /* ── Selected Domain Drill-Down Tree View (Main-Topic Catalogue Completely Hidden) ── */
          <>
            <div className="top-control-bar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
                <button
                  type="button"
                  data-testid="back-to-all-topics"
                  onClick={handleBackToAll}
                  className="compact explorer-focus-btn"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 12px',
                    borderRadius: 8,
                    background: 'rgba(255, 95, 82, 0.1)',
                    border: '1px solid rgba(255, 95, 82, 0.35)',
                    color: '#ff5f52',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <ArrowLeft size={14} />
                  <span>Back to All Topics</span>
                </button>

                {/* Breadcrumb Navigation */}
                <nav aria-label="Topic Explorer breadcrumb" style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: '#a1a1aa', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={handleBackToAll}
                    className="compact explorer-focus-btn"
                    style={{ background: 'transparent', border: 'none', color: '#a1a1aa', cursor: 'pointer', fontSize: 12, padding: '2px 4px' }}
                  >
                    All Topics
                  </button>
                  <ChevronRight size={13} style={{ color: '#52525b' }} />
                  <button
                    type="button"
                    onClick={() => handleSelectTreeNode(activeTopic.id)}
                    className="compact explorer-focus-btn"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: selectedNodeId === activeTopic.id ? '#34d399' : '#f4f4f5',
                      fontWeight: 600,
                      cursor: 'pointer',
                      fontSize: 12,
                      padding: '2px 4px',
                    }}
                  >
                    {activeTopic.name}
                  </button>
                  {selectedNode && selectedNode.level === 2 && (
                    <>
                      <ChevronRight size={13} style={{ color: '#52525b' }} />
                      <span style={{ color: '#c084fc', fontWeight: 600 }}>
                        {selectedNode.name}
                      </span>
                    </>
                  )}
                </nav>
              </div>

              {/* Scoped Pattern Search & Tier Filter */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', width: isMobile ? '100%' : 'auto' }}>
                <div className="search-input-wrapper" style={{ position: 'relative', width: isMobile ? '100%' : 210 }}>
                  <Search
                    size={13}
                    style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#71717a' }}
                  />
                  <input
                    type="text"
                    aria-label={`Search patterns inside ${activeTopic.name}`}
                    placeholder={`Filter ${activeTopic.name}...`}
                    value={patternSearch}
                    onChange={(e) => setPatternSearch(e.target.value)}
                    className="explorer-focus-btn"
                    style={{
                      width: '100%',
                      background: '#141419',
                      border: '1px solid rgba(255, 255, 255, 0.09)',
                      borderRadius: 7,
                      padding: '6px 26px 6px 30px',
                      fontSize: 11.5,
                      color: '#f4f4f5',
                      outline: 'none',
                    }}
                  />
                  {patternSearch && (
                    <button
                      type="button"
                      aria-label="Clear pattern search"
                      onClick={() => setPatternSearch('')}
                      className="compact explorer-focus-btn"
                      style={{
                        position: 'absolute',
                        right: 8,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'transparent',
                        border: 'none',
                        color: '#71717a',
                        cursor: 'pointer',
                        padding: 2,
                      }}
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>

                <div className="tier-switcher-wrapper" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  {(['all', 'foundation', 'intermediate', 'advanced'] as const).map((pt) => {
                    const active = patternTierFilter === pt;
                    return (
                      <button
                        key={pt}
                        type="button"
                        className="compact tier-btn explorer-focus-btn"
                        aria-pressed={active}
                        onClick={() => setPatternTierFilter(pt)}
                        style={{
                          background: active ? 'rgba(168, 85, 247, 0.16)' : 'transparent',
                          border: `1px solid ${active ? 'rgba(168, 85, 247, 0.4)' : 'transparent'}`,
                          color: active ? '#c084fc' : '#a1a1aa',
                          borderRadius: 6,
                          padding: '4px 8px',
                          fontSize: 10.5,
                          fontWeight: 600,
                          textTransform: 'capitalize',
                          cursor: 'pointer',
                          flexShrink: 0,
                        }}
                      >
                        {pt}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div style={{ flex: 1, minHeight: 0, width: '100%', overflow: 'hidden' }}>
              <ReactFlowProvider>
                <DrillDownTreeCanvas
                  activeTopicId={activeTopic.id}
                  selectedNodeId={selectedNodeId}
                  patternSearch={patternSearch}
                  patternTierFilter={patternTierFilter}
                  isMobile={isMobile}
                  onSelectNode={handleSelectTreeNode}
                  onBackToAll={handleBackToAll}
                />
              </ReactFlowProvider>
            </div>
          </>
        )}
      </main>

      {/* ─── MOBILE ONLY: Floating Trigger for Practice Drawer ─── */}
      {selectedNode && !mobileDrawerOpen && (
        <div className="mobile-floating-pill">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="compact explorer-focus-btn"
            style={{
              background: 'linear-gradient(135deg, #18181f 0%, #1c1926 100%)',
              border: '1px solid rgba(168, 85, 247, 0.45)',
              boxShadow: '0 6px 20px rgba(0, 0, 0, 0.65)',
              borderRadius: 24,
              padding: '9px 16px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              color: '#f4f4f5',
              cursor: 'pointer',
              fontSize: 12,
              fontWeight: 600,
              maxWidth: '100%',
            }}
          >
            <Sparkles size={13} style={{ color: '#c084fc', flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              Practice: <strong style={{ color: '#38bdf8' }}>{selectedNode.name}</strong>
            </span>
            <ChevronUp size={14} style={{ color: '#a1a1aa', flexShrink: 0 }} />
          </button>
        </div>
      )}

      {/* ─── MOBILE ONLY: Slide-Up Practice Bottom Sheet ─── */}
      {mobileDrawerOpen && (
        <>
          <div className="mobile-drawer-backdrop" onClick={() => setMobileDrawerOpen(false)} />
          <div className="mobile-drawer-sheet" role="dialog" aria-modal="true" aria-label="Practice problems drawer">
            <div
              style={{
                width: 36,
                height: 4,
                background: 'rgba(255, 255, 255, 0.24)',
                borderRadius: 2,
                margin: '10px auto 0 auto',
                flexShrink: 0,
              }}
            />
            <div className="custom-scrollbar" style={{ overflowY: 'auto', flex: 1 }}>
              {renderProblemsContent(true)}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
