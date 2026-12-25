/**
 * src/lib/dsa-roadmap/tree-layout.ts
 *
 * Deterministic React Flow + Dagre drill-down tree builder for Topic Explorer.
 * Groups collections into Foundation / Intermediate / Advanced branches when
 * multiple tiers exist or a topic contains large pattern collections (>= 7).
 * Desktop uses LR branching; mobile (< 900px) uses a compact vertical TB tree.
 */

import dagre from 'dagre';
import { MarkerType, type Edge, type Node } from 'reactflow';
import type { PatternTier, TopicNode } from './curriculum-types';

export type ExplorerTreeNodeKind = 'root' | 'branch' | 'pattern';

export interface ExplorerTreeNodeData {
  kind: ExplorerTreeNodeKind;
  nodeId: string;
  label: string;
  subtitle?: string;
  tier?: PatternTier;
  problemCount?: number;
  isSelected?: boolean;
  isCrossLinked?: boolean;
  crossLinkParentName?: string;
  isMobile?: boolean;
  onSelect?: (nodeId: string) => void;
}

export interface BuildDrillDownTreeInput {
  topic: TopicNode;
  subtopics: TopicNode[];
  crossLinkedPatterns?: TopicNode[];
  selectedNodeId: string | null;
  isMobile: boolean;
  onSelect?: (nodeId: string) => void;
  getParentName?: (parentId: string) => string | undefined;
}

export interface BuildDrillDownTreeResult {
  nodes: Node<ExplorerTreeNodeData>[];
  edges: Edge[];
  groupedCounts: Record<PatternTier, number>;
  usedBranchGrouping: boolean;
  layoutTimeMs: number;
}

const TIER_ORDER: PatternTier[] = ['foundation', 'intermediate', 'advanced'];

const TIER_LABELS: Record<PatternTier, string> = {
  foundation: 'Foundation',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
};

const TIER_EDGE_COLORS: Record<PatternTier, string> = {
  foundation: '#38bdf8',
  intermediate: '#fbbf24',
  advanced: '#c084fc',
};

export function buildTopicDrillDownTree(
  input: BuildDrillDownTreeInput
): BuildDrillDownTreeResult {
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const {
    topic,
    subtopics,
    crossLinkedPatterns = [],
    selectedNodeId,
    isMobile,
    onSelect,
    getParentName,
  } = input;

  const groupedCounts: Record<PatternTier, number> = {
    foundation: 0,
    intermediate: 0,
    advanced: 0,
  };
  const buckets: Record<PatternTier, TopicNode[]> = {
    foundation: [],
    intermediate: [],
    advanced: [],
  };

  for (const sub of subtopics) {
    const tier: PatternTier = sub.patternTier ?? 'intermediate';
    groupedCounts[tier] += 1;
    buckets[tier].push(sub);
  }

  const nonEmptyTiers = TIER_ORDER.filter((t) => buckets[t].length > 0);
  const usedBranchGrouping = subtopics.length >= 6 || nonEmptyTiers.length >= 2;

  const rootWidth = isMobile ? 272 : 228;
  const rootHeight = isMobile ? 74 : 84;
  const branchWidth = isMobile ? 252 : 168;
  const branchHeight = isMobile ? 48 : 54;
  const patternWidth = isMobile ? 232 : 244;
  const patternHeight = isMobile ? 68 : 72;

  const g = new dagre.graphlib.Graph();
  g.setGraph({
    rankdir: 'LR',
    nodesep: 14,
    ranksep: 64,
    marginx: 20,
    marginy: 20,
  });
  g.setDefaultEdgeLabel(() => ({}));

  const nodes: Node<ExplorerTreeNodeData>[] = [];
  const edges: Edge[] = [];

  // 1. Root Node (selected Main Topic)
  g.setNode(topic.id, { width: rootWidth, height: rootHeight });
  nodes.push({
    id: topic.id,
    type: 'explorerNode',
    position: { x: 0, y: 0 },
    draggable: false,
    selectable: false,
    data: {
      kind: 'root',
      nodeId: topic.id,
      label: topic.name,
      subtitle: `${subtopics.length} pattern${subtopics.length === 1 ? '' : 's'}`,
      problemCount: topic.problems.length,
      isSelected: selectedNodeId === topic.id,
      isMobile,
      onSelect,
    },
  });

  if (usedBranchGrouping) {
    // 2. Group into Foundation / Intermediate / Advanced branches
    for (const tier of nonEmptyTiers) {
      const branchId = `branch:${topic.id}:${tier}`;
      const tierPatterns = buckets[tier];
      const edgeColor = TIER_EDGE_COLORS[tier];

      g.setNode(branchId, { width: branchWidth, height: branchHeight });
      nodes.push({
        id: branchId,
        type: 'explorerNode',
        position: { x: 0, y: 0 },
        draggable: false,
        selectable: false,
        data: {
          kind: 'branch',
          nodeId: branchId,
          label: TIER_LABELS[tier],
          subtitle: `${tierPatterns.length} pattern${tierPatterns.length === 1 ? '' : 's'}`,
          tier,
          isMobile,
        },
      });

      g.setEdge(topic.id, branchId);
      edges.push({
        id: `e:${topic.id}->${branchId}`,
        source: topic.id,
        target: branchId,
        type: 'default',
        animated: false,
        markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: edgeColor },
        style: { stroke: edgeColor, strokeOpacity: 0.65, strokeWidth: 1.75 },
      });

      for (const pat of tierPatterns) {
        const isSelected = selectedNodeId === pat.id;
        g.setNode(pat.id, { width: patternWidth, height: patternHeight });
        nodes.push({
          id: pat.id,
          type: 'explorerNode',
          position: { x: 0, y: 0 },
          draggable: false,
          selectable: false,
          data: {
            kind: 'pattern',
            nodeId: pat.id,
            label: pat.name,
            tier,
            problemCount: pat.problems.length,
            isSelected,
            isMobile,
            onSelect,
          },
        });

        g.setEdge(branchId, pat.id);
        edges.push({
          id: `e:${branchId}->${pat.id}`,
          source: branchId,
          target: pat.id,
          type: 'default',
          animated: false,
          style: {
            stroke: isSelected ? '#c084fc' : 'rgba(168, 85, 247, 0.45)',
            strokeWidth: isSelected ? 2.25 : 1.5,
          },
        });
      }
    }
  } else {
    // Small filtered view: attach patterns directly from root
    for (const pat of subtopics) {
      const isSelected = selectedNodeId === pat.id;
      const tier = pat.patternTier ?? 'intermediate';
      g.setNode(pat.id, { width: patternWidth, height: patternHeight });
      nodes.push({
        id: pat.id,
        type: 'explorerNode',
        position: { x: 0, y: 0 },
        draggable: false,
        selectable: false,
        data: {
          kind: 'pattern',
          nodeId: pat.id,
          label: pat.name,
          tier,
          problemCount: pat.problems.length,
          isSelected,
          isMobile,
          onSelect,
        },
      });
      g.setEdge(topic.id, pat.id);
      edges.push({
        id: `e:${topic.id}->${pat.id}`,
        source: topic.id,
        target: pat.id,
        type: 'default',
        animated: false,
        style: {
          stroke: isSelected ? '#c084fc' : 'rgba(56, 189, 248, 0.5)',
          strokeWidth: isSelected ? 2.25 : 1.5,
        },
      });
    }
  }

  // 3. Optional compact cross-topic related patterns branch (linked, never duplicated canonically)
  if (crossLinkedPatterns.length > 0 && subtopics.length > 0) {
    const crossBranchId = `branch:${topic.id}:related`;
    g.setNode(crossBranchId, { width: branchWidth, height: branchHeight });
    nodes.push({
      id: crossBranchId,
      type: 'explorerNode',
      position: { x: 0, y: 0 },
      draggable: false,
      selectable: false,
      data: {
        kind: 'branch',
        nodeId: crossBranchId,
        label: 'Cross-Topic Links',
        subtitle: `${crossLinkedPatterns.length} shared`,
        tier: 'intermediate',
        isCrossLinked: true,
        isMobile,
      },
    });
    g.setEdge(topic.id, crossBranchId);
    edges.push({
      id: `e:${topic.id}->${crossBranchId}`,
      source: topic.id,
      target: crossBranchId,
      type: 'default',
      animated: false,
      style: { stroke: 'rgba(16, 185, 129, 0.5)', strokeDasharray: '5 4', strokeWidth: 1.5 },
    });

    for (const rel of crossLinkedPatterns) {
      const nodeId = `cross:${rel.id}`;
      const isSelected = selectedNodeId === rel.id;
      const parentName = rel.parentId ? getParentName?.(rel.parentId) : undefined;
      g.setNode(nodeId, { width: patternWidth, height: patternHeight });
      nodes.push({
        id: nodeId,
        type: 'explorerNode',
        position: { x: 0, y: 0 },
        draggable: false,
        selectable: false,
        data: {
          kind: 'pattern',
          nodeId: rel.id,
          label: rel.name,
          tier: rel.patternTier ?? 'intermediate',
          problemCount: rel.problems.length,
          isSelected,
          isCrossLinked: true,
          crossLinkParentName: parentName,
          isMobile,
          onSelect,
        },
      });
      g.setEdge(crossBranchId, nodeId);
      edges.push({
        id: `e:${crossBranchId}->${nodeId}`,
        source: crossBranchId,
        target: nodeId,
        type: 'default',
        animated: false,
        style: {
          stroke: isSelected ? '#34d399' : 'rgba(16, 185, 129, 0.45)',
          strokeDasharray: '4 4',
          strokeWidth: isSelected ? 2 : 1.35,
        },
      });
    }
  }

  if (isMobile) {
    // Vertical indented spine layout keeps nodes readable on 320px–899px screens without horizontal sprawl.
    let cursorY = 16;
    for (const node of nodes) {
      if (node.data.kind === 'root') {
        node.position = { x: 16, y: cursorY };
        cursorY += rootHeight + 18;
      } else if (node.data.kind === 'branch') {
        cursorY += cursorY > rootHeight + 34 ? 8 : 0;
        node.position = { x: 36, y: cursorY };
        cursorY += branchHeight + 10;
      } else {
        node.position = { x: 56, y: cursorY };
        cursorY += patternHeight + 10;
      }
    }
    for (const edge of edges) {
      edge.type = 'smoothstep';
    }
  } else {
    dagre.layout(g);

    for (const node of nodes) {
      const pos = g.node(node.id);
      if (pos) {
        node.position = {
          x: Math.round(pos.x - pos.width / 2),
          y: Math.round(pos.y - pos.height / 2),
        };
      }
    }
  }

  const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    nodes,
    edges,
    groupedCounts,
    usedBranchGrouping,
    layoutTimeMs: Math.round((end - start) * 100) / 100,
  };
}
