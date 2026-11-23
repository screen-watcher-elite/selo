import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  FolderKanban,
  Maximize2,
  RefreshCw,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { NoteGraphData } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { cn } from '../../lib/utils';
import { Badge, Button, EmptyState, IconButton, Input, Skeleton } from '../../components/ui';

export interface KnowledgeGraphProps {
  onSelectNote?: (noteId: string) => void;
  onSelectProject?: (projectId: string) => void;
  activeNoteId?: string | null;
  className?: string;
}

interface PositionedNode {
  id: string;
  label: string;
  type: 'note' | 'project';
  folder?: string;
  color?: string;
  linkCount: number;
  x: number;
  y: number;
  radius: number;
}

const CANVAS_W = 960;
const CANVAS_H = 580;

function computeDeterministicLayout(
  rawNodes: NoteGraphData['nodes'],
  rawEdges: NoteGraphData['edges'],
): PositionedNode[] {
  if (rawNodes.length === 0) return [];

  // Deterministic ordering by type, connectivity, and id
  const sorted = [...rawNodes].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'project' ? -1 : 1;
    if (b.linkCount !== a.linkCount) return b.linkCount - a.linkCount;
    return a.id.localeCompare(b.id);
  });

  const cx = CANVAS_W / 2;
  const cy = CANVAS_H * 0.46;
  const n = sorted.length;
  const minX = 88;
  const maxX = CANVAS_W - 88;
  const minY = 56;
  const maxY = CANVAS_H - 96;

  const clampPosition = (x: number, y: number): { x: number; y: number } => {
    const cxVal = Math.max(minX, Math.min(maxX, x));
    let cyVal = Math.max(minY, Math.min(maxY, y));
    // Keep bottom-left legend pill area clear of nodes and labels
    if (cxVal < 360 && cyVal > CANVAS_H - 118) {
      cyVal = CANVAS_H - 118;
    }
    return { x: cxVal, y: cyVal };
  };

  const positions = sorted.map((node, idx) => {
    // Golden-angle spiral initialization keeps projects near center and notes balanced radially
    const angle = idx * 2.399963229728653;
    const baseRadius =
      node.type === 'project'
        ? Math.min(115, 38 + idx * 34)
        : Math.min(Math.min(CANVAS_W, CANVAS_H) * 0.36, 70 + Math.sqrt(idx + 1) * 54);
    const initial = clampPosition(
      cx + Math.cos(angle) * (n === 1 ? 0 : baseRadius),
      cy + Math.sin(angle) * (n === 1 ? 0 : baseRadius),
    );
    return {
      ...node,
      x: initial.x,
      y: initial.y,
      vx: 0,
      vy: 0,
      radius:
        node.type === 'project'
          ? 12 + Math.min(6, node.linkCount)
          : 7 + Math.min(7, node.linkCount * 1.2),
    };
  });

  const indexMap = new Map<string, number>();
  positions.forEach((p, idx) => indexMap.set(p.id, idx));

  const area = (maxX - minX) * (maxY - minY);
  const k = Math.sqrt(area / Math.max(1, n)) * 0.72;
  const iterations = Math.min(160, 80 + n * 4);

  for (let iter = 0; iter < iterations; iter++) {
    const temp = Math.max(1.5, (1 - iter / iterations) * 32);

    for (let i = 0; i < n; i++) {
      positions[i].vx = 0;
      positions[i].vy = 0;
    }

    // Repulsion
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = positions[i].x - positions[j].x;
        let dy = positions[i].y - positions[j].y;
        let distSq = dx * dx + dy * dy;
        if (distSq < 1) {
          dx = (i % 2 === 0 ? 1 : -1) * 0.5;
          dy = (j % 2 === 0 ? 1 : -1) * 0.5;
          distSq = dx * dx + dy * dy;
        }
        const dist = Math.sqrt(distSq);
        const force = (k * k) / dist;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        positions[i].vx += fx;
        positions[i].vy += fy;
        positions[j].vx -= fx;
        positions[j].vy -= fy;
      }
    }

    // Spring attraction along edges
    for (const edge of rawEdges) {
      const si = indexMap.get(edge.source);
      const ti = indexMap.get(edge.target);
      if (si === undefined || ti === undefined || si === ti) continue;
      const src = positions[si];
      const tgt = positions[ti];
      const dx = src.x - tgt.x;
      const dy = src.y - tgt.y;
      const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
      const idealFactor = edge.type === 'wikilink' ? 0.75 : 1.05;
      const force = (dist * dist) / (k * idealFactor);
      const fx = (dx / dist) * force * 0.45;
      const fy = (dy / dist) * force * 0.45;
      src.vx -= fx;
      src.vy -= fy;
      tgt.vx += fx;
      tgt.vy += fy;
    }

    // Mild gravity toward center & apply capped displacement
    for (let i = 0; i < n; i++) {
      const p = positions[i];
      p.vx += (cx - p.x) * 0.04;
      p.vy += (cy - p.y) * 0.04;
      const disp = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
      if (disp > 0) {
        const capped = Math.min(disp, temp);
        p.x += (p.vx / disp) * capped;
        p.y += (p.vy / disp) * capped;
      }
      const clamped = clampPosition(p.x, p.y);
      p.x = clamped.x;
      p.y = clamped.y;
    }
  }

  return positions.map(({ vx: _vx, vy: _vy, ...rest }) => rest);
}

export const KnowledgeGraph: React.FC<KnowledgeGraphProps> = ({
  onSelectNote,
  onSelectProject,
  activeNoteId,
  className,
}) => {
  const { navigate, toast, refreshKey } = useApp();
  const [graphData, setGraphData] = useState<NoteGraphData | null>(null);
  const [loading, setLoading] = useState(true);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showProjects, setShowProjects] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragOverrides, setDragOverrides] = useState<Record<string, { x: number; y: number }>>({});

  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragStateRef = useRef<{
    kind: 'pan' | 'node';
    nodeId?: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const fetchGraph = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get<NoteGraphData>('/api/notes/graph');
      setGraphData(data);
      setDragOverrides({});
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to load knowledge graph',
        'error',
      );
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void fetchGraph();
  }, [fetchGraph, refreshKey]);

  const filteredData = useMemo(() => {
    if (!graphData) return { nodes: [], edges: [] };
    const nodes = showProjects
      ? graphData.nodes
      : graphData.nodes.filter((n) => n.type === 'note');
    const nodeIds = new Set(nodes.map((n) => n.id));
    const edges = graphData.edges.filter(
      (e) => nodeIds.has(e.source) && nodeIds.has(e.target),
    );
    return { nodes, edges };
  }, [graphData, showProjects]);

  const baseNodes = useMemo(
    () => computeDeterministicLayout(filteredData.nodes, filteredData.edges),
    [filteredData.nodes, filteredData.edges],
  );

  const positionedNodes = useMemo(
    () =>
      baseNodes.map((node) => {
        const override = dragOverrides[node.id];
        return override ? { ...node, x: override.x, y: override.y } : node;
      }),
    [baseNodes, dragOverrides],
  );

  const nodeMap = useMemo(() => {
    const map = new Map<string, PositionedNode>();
    for (const node of positionedNodes) {
      map.set(node.id, node);
    }
    return map;
  }, [positionedNodes]);

  const matchingSearchIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;
    const matched = new Set<string>();
    for (const node of positionedNodes) {
      if (
        node.label.toLowerCase().includes(q) ||
        (node.folder && node.folder.toLowerCase().includes(q))
      ) {
        matched.add(node.id);
      }
    }
    return matched;
  }, [positionedNodes, searchQuery]);

  const connectedToHovered = useMemo(() => {
    if (!hoveredId) return null;
    const set = new Set<string>([hoveredId]);
    for (const edge of filteredData.edges) {
      if (edge.source === hoveredId) set.add(edge.target);
      if (edge.target === hoveredId) set.add(edge.source);
    }
    return set;
  }, [filteredData.edges, hoveredId]);

  const hoveredNode = hoveredId ? nodeMap.get(hoveredId) ?? null : null;

  const handleZoom = (delta: number) => {
    setZoom((prev) => Math.min(2.6, Math.max(0.45, Number((prev + delta).toFixed(2)))));
  };

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setDragOverrides({});
  };

  const handleNodeClick = (node: PositionedNode) => {
    const cleanId = node.id.replace(/^(note|project):/, '');
    if (node.type === 'project') {
      if (onSelectProject) onSelectProject(cleanId);
      else navigate('projects', { projectId: cleanId });
    } else {
      if (onSelectNote) onSelectNote(cleanId);
      else navigate('knowledge', { noteId: cleanId });
    }
  };

  const getSvgScale = () => {
    const el = svgRef.current;
    if (!el) return { sx: 1, sy: 1 };
    const rect = el.getBoundingClientRect();
    return {
      sx: rect.width > 0 ? CANVAS_W / rect.width : 1,
      sy: rect.height > 0 ? CANVAS_H / rect.height : 1,
    };
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-graph-node]')) return;
    dragStateRef.current = {
      kind: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: pan.x,
      origY: pan.y,
      moved: false,
    };
  };

  const handleNodePointerDown = (
    e: React.PointerEvent<SVGGElement>,
    node: PositionedNode,
  ) => {
    e.stopPropagation();
    dragStateRef.current = {
      kind: 'node',
      nodeId: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: node.x,
      origY: node.y,
      moved: false,
    };
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const dxClient = e.clientX - drag.startClientX;
    const dyClient = e.clientY - drag.startClientY;
    if (Math.abs(dxClient) > 3 || Math.abs(dyClient) > 3) {
      drag.moved = true;
    }
    const { sx, sy } = getSvgScale();
    if (drag.kind === 'pan') {
      setPan({
        x: drag.origX + (dxClient * sx) / zoom,
        y: drag.origY + (dyClient * sy) / zoom,
      });
    } else if (drag.kind === 'node' && drag.nodeId) {
      const nextX = drag.origX + (dxClient * sx) / zoom;
      const nextY = drag.origY + (dyClient * sy) / zoom;
      const targetId = drag.nodeId;
      setDragOverrides((prev) => ({
        ...prev,
        [targetId]: { x: nextX, y: nextY },
      }));
    }
  };

  const handleSvgPointerUp = () => {
    dragStateRef.current = null;
  };

  if (loading && !graphData) {
    return (
      <div className={cn('space-y-4', className)}>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-[480px] w-full rounded-xl" />
      </div>
    );
  }

  const noteCount = filteredData.nodes.filter((n) => n.type === 'note').length;
  const projectCount = filteredData.nodes.filter((n) => n.type === 'project').length;

  return (
    <div
      className={cn(
        'flex flex-col rounded-xl border border-hairline bg-surface shadow-subtle overflow-hidden',
        className,
      )}
    >
      {/* Top Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-hairline bg-sidebar/40">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="w-52">
            <Input
              inputSize="sm"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Highlight nodes…"
              leftIcon={<Search className="w-3.5 h-3.5" />}
            />
          </div>
          <Button
            size="sm"
            variant={showProjects ? 'secondary' : 'ghost'}
            onClick={() => setShowProjects((prev) => !prev)}
            leftIcon={<FolderKanban className="w-3.5 h-3.5" />}
          >
            {showProjects ? 'Projects Shown' : 'Notes Only'}
          </Button>
          <div className="hidden sm:flex items-center gap-2 pl-2 text-xs text-muted tabular-nums">
            <span>{noteCount} notes</span>
            {showProjects && <span>· {projectCount} projects</span>}
            <span>· {filteredData.edges.length} links</span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <IconButton
            label="Zoom out"
            size="sm"
            variant="outline"
            onClick={() => handleZoom(-0.2)}
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </IconButton>
          <span className="px-2 text-xs font-mono tabular-nums text-muted min-w-[3.25rem] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <IconButton
            label="Zoom in"
            size="sm"
            variant="outline"
            onClick={() => handleZoom(0.2)}
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </IconButton>
          <Button
            size="sm"
            variant="outline"
            onClick={handleResetView}
            leftIcon={<Maximize2 className="w-3 h-3" />}
          >
            Reset
          </Button>
          <IconButton
            label="Refresh graph"
            size="sm"
            variant="ghost"
            onClick={() => void fetchGraph()}
          >
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
          </IconButton>
        </div>
      </div>

      {/* Interactive SVG Canvas */}
      {positionedNodes.length === 0 ? (
        <div className="p-8">
          <EmptyState
            icon={<FileText className="w-5 h-5" />}
            title="No knowledge connections yet"
            description="Create notes and connect them using [[Wiki Links]] or assign them to projects to watch your graph grow."
          />
        </div>
      ) : (
        <div className="relative bg-canvas/70 min-h-[500px] h-[calc(100vh-17rem)] select-none overflow-hidden">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
            className="w-full h-full cursor-grab active:cursor-grabbing"
            onPointerDown={handleSvgPointerDown}
            onPointerMove={handleSvgPointerMove}
            onPointerUp={handleSvgPointerUp}
            onPointerLeave={handleSvgPointerUp}
            onWheel={(e) => {
              e.preventDefault();
              handleZoom(e.deltaY < 0 ? 0.12 : -0.12);
            }}
          >
            <defs>
              <pattern
                id="knowledge-grid-dots"
                width="24"
                height="24"
                patternUnits="userSpaceOnUse"
              >
                <circle
                  cx="12"
                  cy="12"
                  r="0.85"
                  fill="rgb(var(--muted-rgb))"
                  opacity="0.22"
                />
              </pattern>
            </defs>

            <rect width={CANVAS_W} height={CANVAS_H} fill="url(#knowledge-grid-dots)" />

            <g
              transform={`translate(${CANVAS_W / 2}, ${CANVAS_H / 2}) scale(${zoom}) translate(${-CANVAS_W / 2 + pan.x}, ${-CANVAS_H / 2 + pan.y})`}
            >
              {/* Edges */}
              {filteredData.edges.map((edge, idx) => {
                const src = nodeMap.get(edge.source);
                const tgt = nodeMap.get(edge.target);
                if (!src || !tgt) return null;

                const isHighlighted =
                  hoveredId !== null &&
                  (edge.source === hoveredId || edge.target === hoveredId);
                const isDimmed =
                  (hoveredId !== null && !isHighlighted) ||
                  (matchingSearchIds !== null &&
                    !matchingSearchIds.has(edge.source) &&
                    !matchingSearchIds.has(edge.target));

                return (
                  <line
                    key={`${edge.source}-${edge.target}-${edge.type}-${idx}`}
                    x1={src.x}
                    y1={src.y}
                    x2={tgt.x}
                    y2={tgt.y}
                    stroke={
                      isHighlighted
                        ? 'rgb(var(--accent-rgb))'
                        : edge.type === 'wikilink'
                          ? 'rgb(var(--ink-rgb))'
                          : 'rgb(var(--muted-rgb))'
                    }
                    strokeWidth={isHighlighted ? 2.2 : edge.type === 'wikilink' ? 1.35 : 1}
                    strokeDasharray={edge.type === 'project' ? '4 4' : undefined}
                    strokeOpacity={isDimmed ? 0.1 : isHighlighted ? 0.9 : 0.32}
                    style={{ transition: 'stroke-opacity 150ms ease, stroke-width 150ms ease' }}
                  />
                );
              })}

              {/* Nodes */}
              {positionedNodes.map((node) => {
                const isActive =
                  activeNoteId &&
                  node.id.replace(/^note:/, '') === activeNoteId;
                const isHovered = hoveredId === node.id;
                const isConnected = connectedToHovered?.has(node.id) ?? false;
                const matchesSearch = matchingSearchIds?.has(node.id) ?? false;

                const dimmed =
                  (connectedToHovered !== null && !isConnected) ||
                  (matchingSearchIds !== null && !matchesSearch);

                const fillColor =
                  node.type === 'project'
                    ? node.color || 'rgb(var(--accent-rgb))'
                    : node.color || 'rgb(var(--surface-rgb))';

                const strokeColor =
                  isHovered || isActive || matchesSearch
                    ? 'rgb(var(--accent-rgb))'
                    : node.type === 'project'
                      ? node.color || 'rgb(var(--accent-rgb))'
                      : 'rgb(var(--ink-rgb) / 0.55)';

                const shortLabel =
                  node.label.length > 26
                    ? `${node.label.slice(0, 24)}…`
                    : node.label;

                return (
                  <g
                    key={node.id}
                    data-graph-node="true"
                    transform={`translate(${node.x}, ${node.y})`}
                    style={{
                      cursor: 'pointer',
                      opacity: dimmed ? 0.22 : 1,
                      transition: 'opacity 150ms ease',
                    }}
                    onMouseEnter={() => setHoveredId(node.id)}
                    onMouseLeave={() =>
                      setHoveredId((prev) => (prev === node.id ? null : prev))
                    }
                    onPointerDown={(e) => handleNodePointerDown(e, node)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (dragStateRef.current?.moved) return;
                      handleNodeClick(node);
                    }}
                  >
                    {(isHovered || isActive || matchesSearch) && (
                      <circle
                        r={node.radius + 6}
                        fill="rgb(var(--accent-rgb))"
                        fillOpacity={0.14}
                      />
                    )}
                    {node.type === 'project' ? (
                      <rect
                        x={-node.radius}
                        y={-node.radius}
                        width={node.radius * 2}
                        height={node.radius * 2}
                        rx={4}
                        fill={fillColor}
                        stroke={strokeColor}
                        strokeWidth={isHovered || isActive ? 2.5 : 1.5}
                      />
                    ) : (
                      <circle
                        r={node.radius}
                        fill={
                          isHovered || isActive
                            ? 'rgb(var(--accent-rgb))'
                            : fillColor
                        }
                        stroke={strokeColor}
                        strokeWidth={isHovered || isActive ? 2.4 : 1.6}
                      />
                    )}

                    <text
                      y={node.radius + 14}
                      textAnchor="middle"
                      fontSize={isHovered || isConnected ? 11.5 : 10.5}
                      fontWeight={
                        isHovered || isActive || node.type === 'project'
                          ? 600
                          : 500
                      }
                      fill={
                        isHovered || isActive
                          ? 'rgb(var(--ink-rgb))'
                          : 'rgb(var(--ink-rgb) / 0.85)'
                      }
                      style={{ pointerEvents: 'none' }}
                    >
                      {shortLabel}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>

          {/* Subtle Legend Overlay */}
          <div className="absolute bottom-3 left-3 flex flex-wrap items-center gap-3 rounded-lg border border-hairline bg-surface/90 backdrop-blur-sm px-3 py-1.5 text-[11px] text-muted shadow-subtle pointer-events-none">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full border border-ink/60 bg-surface inline-block" />
              Note
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-accent inline-block" />
              Project
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 border-t border-ink/50 inline-block" />
              Wiki Link
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 border-t border-dashed border-muted inline-block" />
              Project Link
            </span>
          </div>

          {/* Hover Inspection Pill */}
          {hoveredNode && (
            <div className="absolute top-3 right-3 max-w-xs rounded-xl border border-hairline bg-surface/95 backdrop-blur-sm px-3.5 py-2.5 shadow-popover pointer-events-none">
              <div className="flex items-center gap-2">
                <Badge variant={hoveredNode.type === 'project' ? 'accent' : 'default'}>
                  {hoveredNode.type === 'project' ? 'Project' : 'Note'}
                </Badge>
                {hoveredNode.folder && (
                  <span className="text-[11px] text-muted truncate">
                    {hoveredNode.folder}
                  </span>
                )}
              </div>
              <div className="text-sm font-medium text-ink mt-1 truncate">
                {hoveredNode.label}
              </div>
              <div className="text-[11px] text-muted mt-0.5 tabular-nums">
                {hoveredNode.linkCount} connection{hoveredNode.linkCount === 1 ? '' : 's'} · Click to open
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
