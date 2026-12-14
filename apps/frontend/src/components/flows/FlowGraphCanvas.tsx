import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type WheelEvent,
} from 'react';
import type { FlowEdgeContract, FlowNodeContract as FlowNode } from '@notifyiq/schemas';
import { FlowNodeCard } from './FlowNodeCard';
import { Icon } from '../ui/Icon';
import { getNodeColor } from './FlowCanvasTypes';

export interface FlowEdgeExtended extends FlowEdgeContract {
  sourceHandle?: string;
  targetHandle?: string;
}

interface Point {
  x: number;
  y: number;
}

interface FlowGraphCanvasProps {
  nodes: FlowNode[];
  edges: FlowEdgeExtended[];
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  highlightedNodeIds: string[];
  onSelectNode: (nodeId: string | null) => void;
  onSelectEdge: (edgeId: string | null) => void;
  onInspectNode: (nodeId: string) => void;
  onMoveNode: (nodeId: string, pos: Point) => void;
  onUpdateNodeData: (nodeId: string, patch: Record<string, any>) => void;
  onDeleteNode: (nodeId: string) => void;
  onConnect: (sourceId: string, sourceHandle: string, targetId: string, label?: string) => void;
  onDeleteEdge: (edgeId: string) => void;
  onOpenTemplatePicker: (nodeId: string) => void;
  onSpawnChildNode?: (sourceNodeId: string, sourceHandle: string, nodeType: FlowNode['type'], label?: string) => void;
}

export function FlowGraphCanvas({
  nodes,
  edges,
  selectedNodeId,
  selectedEdgeId,
  highlightedNodeIds,
  onSelectNode,
  onSelectEdge,
  onInspectNode,
  onMoveNode,
  onUpdateNodeData,
  onDeleteNode,
  onConnect,
  onDeleteEdge,
  onOpenTemplatePicker,
  onSpawnChildNode,
}: FlowGraphCanvasProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);

  const [zoom, setZoom] = useState(0.92);
  const [pan, setPan] = useState<Point>({ x: 36, y: 30 });
  const [isLocked, setIsLocked] = useState(false);

  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const dragNodeOffset = useRef<Point>({ x: 0, y: 0 });

  const [isPanning, setIsPanning] = useState(false);
  const panOrigin = useRef<{ mouseX: number; mouseY: number; panX: number; panY: number }>({
    mouseX: 0,
    mouseY: 0,
    panX: 0,
    panY: 0,
  });

  const [connecting, setConnecting] = useState<{
    sourceId: string;
    sourceHandle: string;
    label?: string;
    startPoint: Point;
    cursorPoint: Point;
  } | null>(null);

  const [edgeCoords, setEdgeCoords] = useState<
    Record<string, { start: Point; end: Point }>
  >({});

  const clientToWorld = useCallback(
    (clientX: number, clientY: number): Point => {
      const vp = viewportRef.current;
      if (!vp) return { x: clientX, y: clientY };
      const rect = vp.getBoundingClientRect();
      return {
        x: (clientX - rect.left - pan.x) / zoom,
        y: (clientY - rect.top - pan.y) / zoom,
      };
    },
    [pan.x, pan.y, zoom],
  );

  // Measure actual DOM port dot centers inside world coordinate space
  const measureEdgeEndpoints = useCallback(() => {
    const worldEl = worldRef.current;
    if (!worldEl) return;
    const worldRect = worldEl.getBoundingClientRect();
    if (worldRect.width === 0 && worldRect.height === 0) return;

    const getElementCenterInWorld = (el: Element | null): Point | null => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        x: (r.left + r.width / 2 - worldRect.left) / zoom,
        y: (r.top + r.height / 2 - worldRect.top) / zoom,
      };
    };

    const nextCoords: Record<string, { start: Point; end: Point }> = {};
    for (const edge of edges) {
      const srcNode = nodes.find((n) => n.id === edge.source);
      const tgtNode = nodes.find((n) => n.id === edge.target);
      if (!srcNode || !tgtNode) continue;

      const handleCandidates = [
        edge.sourceHandle,
        edge.label,
        'start',
        'default',
      ].filter(Boolean) as string[];

      let startPt: Point | null = null;
      for (const hid of handleCandidates) {
        const el = worldEl.querySelector(
          `[data-handle-node="${CSS.escape(edge.source)}"][data-handle-id="${CSS.escape(hid)}"]`,
        );
        startPt = getElementCenterInWorld(el);
        if (startPt) break;
      }
      if (!startPt) {
        const fallbackSource = worldEl.querySelector(
          `[data-handle-node="${CSS.escape(edge.source)}"][data-handle-kind="source"]`,
        );
        startPt = getElementCenterInWorld(fallbackSource) || {
          x: srcNode.position.x + 290,
          y: srcNode.position.y + 40,
        };
      }

      const tgtEl = worldEl.querySelector(
        `[data-handle-node="${CSS.escape(edge.target)}"][data-handle-kind="target"]`,
      );
      const endPt = getElementCenterInWorld(tgtEl) || {
        x: tgtNode.position.x,
        y: tgtNode.position.y + 26,
      };

      nextCoords[edge.id] = { start: startPt, end: endPt };
    }

    setEdgeCoords(nextCoords);
  }, [edges, nodes, zoom]);

  useLayoutEffect(() => {
    measureEdgeEndpoints();
  }, [measureEdgeEndpoints]);

  useEffect(() => {
    const worldEl = worldRef.current;
    if (!worldEl || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measureEdgeEndpoints());
    ro.observe(worldEl);
    return () => ro.disconnect();
  }, [measureEdgeEndpoints]);

  const handleFitView = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp || nodes.length === 0) {
      setZoom(0.92);
      setPan({ x: 36, y: 30 });
      return;
    }
    const minX = Math.min(...nodes.map((n) => n.position.x));
    const minY = Math.min(...nodes.map((n) => n.position.y));
    const maxX = Math.max(...nodes.map((n) => n.position.x + 310));
    const maxY = Math.max(...nodes.map((n) => n.position.y + 390));

    const rect = vp.getBoundingClientRect();
    const contentW = Math.max(maxX - minX, 320);
    const contentH = Math.max(maxY - minY, 260);
    const padding = 56;
    const nextZoom = Math.min(
      Math.max(
        Math.min((rect.width - padding * 2) / contentW, (rect.height - padding * 2) / contentH),
        0.4,
      ),
      1.1,
    );
    setZoom(nextZoom);
    setPan({
      x: Math.round((rect.width - contentW * nextZoom) / 2 - minX * nextZoom),
      y: Math.round(padding - minY * nextZoom),
    });
  }, [nodes]);

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    // Allow normal scrolling inside node textareas unless holding Ctrl/Meta or on canvas
    const target = e.target as HTMLElement | null;
    if (target && ['TEXTAREA', 'SELECT'].includes(target.tagName) && !e.ctrlKey && !e.metaKey) {
      return;
    }
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    const nextZoom = Math.min(Math.max(zoom * factor, 0.35), 1.75);
    const vp = viewportRef.current;
    if (!vp) {
      setZoom(nextZoom);
      return;
    }
    const rect = vp.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const wx = (mx - pan.x) / zoom;
    const wy = (my - pan.y) / zoom;
    setZoom(nextZoom);
    setPan({
      x: mx - wx * nextZoom,
      y: my - wy * nextZoom,
    });
  };

  const handleStartDragNode = (e: MouseEvent, nodeId: string) => {
    if (isLocked) return;
    e.stopPropagation();
    const n = nodes.find((item) => item.id === nodeId);
    if (!n) return;
    const pt = clientToWorld(e.clientX, e.clientY);
    dragNodeOffset.current = { x: pt.x - n.position.x, y: pt.y - n.position.y };
    setDraggingNodeId(nodeId);
    onSelectNode(nodeId);
  };

  const handleStartConnectHandle = (
    e: MouseEvent,
    nodeId: string,
    sourceHandle: string,
    label?: string,
  ) => {
    const worldEl = worldRef.current;
    const btnRect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    let startPt = clientToWorld(e.clientX, e.clientY);
    if (worldEl) {
      const wr = worldEl.getBoundingClientRect();
      startPt = {
        x: (btnRect.left + btnRect.width / 2 - wr.left) / zoom,
        y: (btnRect.top + btnRect.height / 2 - wr.top) / zoom,
      };
    }

    // If user clicked once instead of dragging, toggle or start live wire
    setConnecting({
      sourceId: nodeId,
      sourceHandle,
      label,
      startPoint: startPt,
      cursorPoint: startPt,
    });
  };

  const handleCompleteConnectTarget = (e: MouseEvent, targetNodeId: string) => {
    e.stopPropagation();
    if (!connecting || connecting.sourceId === targetNodeId) {
      setConnecting(null);
      return;
    }
    onConnect(connecting.sourceId, connecting.sourceHandle, targetNodeId, connecting.label);
    setConnecting(null);
  };

  const handleCanvasMouseDown = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('[data-node-id]') || target.closest('[data-canvas-ui]')) return;
    onSelectNode(null);
    onSelectEdge(null);
    setConnecting(null);
    setIsPanning(true);
    panOrigin.current = {
      mouseX: e.clientX,
      mouseY: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  };

  useEffect(() => {
    const onWindowMouseMove = (e: globalThis.MouseEvent) => {
      if (draggingNodeId && !isLocked) {
        const pt = clientToWorld(e.clientX, e.clientY);
        onMoveNode(draggingNodeId, {
          x: Math.round(pt.x - dragNodeOffset.current.x),
          y: Math.round(pt.y - dragNodeOffset.current.y),
        });
      } else if (isPanning) {
        setPan({
          x: panOrigin.current.panX + (e.clientX - panOrigin.current.mouseX),
          y: panOrigin.current.panY + (e.clientY - panOrigin.current.mouseY),
        });
      } else if (connecting) {
        setConnecting((prev) =>
          prev
            ? { ...prev, cursorPoint: clientToWorld(e.clientX, e.clientY) }
            : null,
        );
      }
    };

    const onWindowMouseUp = (e: globalThis.MouseEvent) => {
      setDraggingNodeId(null);
      setIsPanning(false);
      if (connecting) {
        const target = e.target as HTMLElement | null;
        const targetCard = target?.closest('[data-node-id]') as HTMLElement | null;
        const targetNodeId = targetCard?.getAttribute('data-node-id');
        if (targetNodeId && targetNodeId !== connecting.sourceId) {
          onConnect(
            connecting.sourceId,
            connecting.sourceHandle,
            targetNodeId,
            connecting.label,
          );
          setConnecting(null);
        } else if (
          Math.hypot(
            connecting.cursorPoint.x - connecting.startPoint.x,
            connecting.cursorPoint.y - connecting.startPoint.y,
          ) > 25
        ) {
          // Released in empty canvas after drag
          setConnecting(null);
        }
      }
    };

    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
    };
  }, [clientToWorld, connecting, draggingNodeId, isLocked, isPanning, onConnect, onMoveNode]);

  const computeBezier = (p0: Point, p3: Point) => {
    const dx = Math.max(Math.abs(p3.x - p0.x) * 0.5, 65);
    const p1 = { x: p0.x + dx, y: p0.y };
    const p2 = { x: p3.x - dx, y: p3.y };
    const path = `M ${p0.x} ${p0.y} C ${p1.x} ${p1.y}, ${p2.x} ${p2.y}, ${p3.x} ${p3.y}`;
    const mid = {
      x: (p0.x + 3 * p1.x + 3 * p2.x + p3.x) / 8,
      y: (p0.y + 3 * p1.y + 3 * p2.y + p3.y) / 8,
    };
    return { path, mid };
  };

  // Minimap bounding calculation
  const minimapData = useMemo(() => {
    if (nodes.length === 0) return null;
    const minX = Math.min(...nodes.map((n) => n.position.x)) - 60;
    const minY = Math.min(...nodes.map((n) => n.position.y)) - 60;
    const maxX = Math.max(...nodes.map((n) => n.position.x + 310)) + 80;
    const maxY = Math.max(...nodes.map((n) => n.position.y + 360)) + 80;
    const w = Math.max(maxX - minX, 800);
    const h = Math.max(maxY - minY, 500);
    const mapW = 164;
    const mapH = 104;
    const scale = Math.min(mapW / w, mapH / h);
    return { minX, minY, w, h, mapW, mapH, scale };
  }, [nodes]);

  const gridSpacing = Math.max(14, 22 * zoom);

  return (
    <div
      ref={viewportRef}
      onWheel={handleWheel}
      onMouseDown={handleCanvasMouseDown}
      style={{
        flex: 1,
        position: 'relative',
        overflow: 'hidden',
        backgroundColor: '#FAFBFD',
        backgroundImage: 'radial-gradient(#94A3B8 1.15px, transparent 1.15px)',
        backgroundSize: `${gridSpacing}px ${gridSpacing}px`,
        backgroundPosition: `${pan.x}px ${pan.y}px`,
        cursor: isPanning ? 'grabbing' : connecting ? 'crosshair' : 'grab',
      }}
    >
      {/* Connection instruction pill when drawing wire */}
      {connecting && (
        <div
          data-canvas-ui
          style={{
            position: 'absolute',
            top: '14px',
            left: '50%',
            transform: 'translateX(-50%)',
            backgroundColor: '#0F766E',
            color: '#FFFFFF',
            padding: '6px 14px',
            borderRadius: '999px',
            fontSize: '12px',
            fontWeight: 600,
            zIndex: 60,
            boxShadow: '0 6px 18px rgba(15, 118, 110, 0.25)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <span>Click any target node header port to connect</span>
          <button
            type="button"
            onClick={() => setConnecting(null)}
            style={{
              border: 'none',
              background: 'rgba(255,255,255,0.2)',
              color: '#FFFFFF',
              borderRadius: '999px',
              padding: '2px 8px',
              fontSize: '11px',
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
        </div>
      )}

      {/* Transformed Infinite World Layer */}
      <div
        ref={worldRef}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: '4000px',
          height: '3000px',
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: '0 0',
        }}
      >
        {/* Dashed Teal Bezier Edges SVG Layer */}
        <svg
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
            overflow: 'visible',
            zIndex: 5,
          }}
        >
          <defs>
            <marker
              id="flow-teal-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#0D9488" />
            </marker>
            <marker
              id="flow-active-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#0284C7" />
            </marker>
          </defs>

          {edges.map((edge) => {
            const pts = edgeCoords[edge.id];
            if (!pts) return null;
            const { path, mid } = computeBezier(pts.start, pts.end);
            const isSelected = edge.id === selectedEdgeId;

            return (
              <g
                key={edge.id}
                style={{ pointerEvents: 'all', cursor: 'pointer' }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectEdge(edge.id);
                  onSelectNode(null);
                }}
              >
                {/* Invisible wider hit target */}
                <path d={path} stroke="transparent" strokeWidth={14} fill="none" />
                <path
                  d={path}
                  stroke={isSelected ? '#0284C7' : '#0D9488'}
                  strokeWidth={isSelected ? 2.6 : 1.9}
                  strokeDasharray="6 5"
                  fill="none"
                  markerEnd={isSelected ? 'url(#flow-active-arrow)' : 'url(#flow-teal-arrow)'}
                />

                {/* Midpoint Disconnect Pill (x) - Matches Screenshot 1 & 2 */}
                <g
                  transform={`translate(${mid.x}, ${mid.y})`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteEdge(edge.id);
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  <title>Remove connection</title>
                  <circle r={9.5} fill="#EAE6DF" stroke="#CBD5E1" strokeWidth={1} />
                  <text
                    x={0}
                    y={3.5}
                    textAnchor="middle"
                    fill="#334155"
                    fontSize="12"
                    fontWeight="700"
                    style={{ userSelect: 'none' }}
                  >
                    ×
                  </text>
                </g>

                {edge.label && !['start', 'default'].includes(edge.label) && (
                  <g transform={`translate(${mid.x}, ${mid.y - 18})`}>
                    <rect
                      x={-Math.min(edge.label.length * 3.6 + 10, 74)}
                      y={-9}
                      width={Math.min(edge.label.length * 7.2 + 20, 148)}
                      height={18}
                      rx={9}
                      fill="#FFFFFF"
                      stroke="#CBD5E1"
                      strokeWidth={1}
                    />
                    <text
                      x={0}
                      y={3}
                      textAnchor="middle"
                      fill={
                        edge.label === 'false' || edge.label === 'error' || edge.label === 'timeout'
                          ? '#DC2626'
                          : '#0F766E'
                      }
                      fontSize="10"
                      fontWeight="700"
                    >
                      {edge.label.length > 18 ? `${edge.label.slice(0, 17)}…` : edge.label}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Live wire while dragging/connecting */}
          {connecting && (
            <path
              d={computeBezier(connecting.startPoint, connecting.cursorPoint).path}
              stroke="#0D9488"
              strokeWidth={2.2}
              strokeDasharray="6 5"
              fill="none"
              markerEnd="url(#flow-teal-arrow)"
            />
          )}
        </svg>

        {/* Visual Node Cards */}
        {nodes.map((node) => (
          <FlowNodeCard
            key={node.id}
            node={node}
            isSelected={node.id === selectedNodeId}
            isHighlighted={highlightedNodeIds.includes(node.id)}
            isLocked={isLocked}
            isConnectingFrom={connecting?.sourceId === node.id}
            connectingSourceNodeId={connecting?.sourceId || null}
            onStartDragNode={handleStartDragNode}
            onSelectNode={(nid) => {
              onSelectNode(nid);
              onSelectEdge(null);
            }}
            onInspectNode={onInspectNode}
            onDeleteNode={onDeleteNode}
            onUpdateNodeData={onUpdateNodeData}
            onStartConnectHandle={handleStartConnectHandle}
            onCompleteConnectTarget={handleCompleteConnectTarget}
            onOpenTemplatePicker={onOpenTemplatePicker}
            onSpawnChildNode={onSpawnChildNode}
          />
        ))}
      </div>

      {/* Top-Right Floating Controls Stack (+, -, Fit, Lock) — Matches Screenshot 1 */}
      <div
        data-canvas-ui
        style={{
          position: 'absolute',
          top: '16px',
          right: '16px',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: '#FFFFFF',
          border: '1px solid #E2E8F0',
          borderRadius: '8px',
          boxShadow: '0 4px 14px rgba(15, 23, 42, 0.1)',
          overflow: 'hidden',
          zIndex: 40,
        }}
      >
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(z + 0.12, 1.75))}
          title="Zoom In"
          style={controlBtnStyle}
        >
          <span style={{ fontSize: '18px', fontWeight: 600, lineHeight: 1 }}>+</span>
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(z - 0.12, 0.35))}
          title="Zoom Out"
          style={controlBtnStyle}
        >
          <span style={{ fontSize: '18px', fontWeight: 600, lineHeight: 1 }}>−</span>
        </button>
        <button
          type="button"
          onClick={handleFitView}
          title="Fit Canvas View"
          style={controlBtnStyle}
        >
          <span style={{ fontSize: '14px', fontWeight: 700, lineHeight: 1 }}>⛶</span>
        </button>
        <button
          type="button"
          onClick={() => setIsLocked((v) => !v)}
          title={isLocked ? 'Unlock Node Dragging' : 'Lock Node Dragging'}
          style={{
            ...controlBtnStyle,
            borderBottom: 'none',
            backgroundColor: isLocked ? '#FEF3C7' : '#FFFFFF',
            color: isLocked ? '#B45309' : '#0F172A',
          }}
        >
          <Icon name="lock" size={14} />
        </button>
      </div>

      {/* Bottom-Right Live Minimap — Matches Screenshot 1 */}
      {minimapData && (
        <div
          data-canvas-ui
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const vp = viewportRef.current?.getBoundingClientRect();
            if (!vp) return;
            const worldClickX = minimapData.minX + (e.clientX - box.left) / minimapData.scale;
            const worldClickY = minimapData.minY + (e.clientY - box.top) / minimapData.scale;
            setPan({
              x: vp.width / 2 - worldClickX * zoom,
              y: vp.height / 2 - worldClickY * zoom,
            });
          }}
          style={{
            position: 'absolute',
            right: '16px',
            bottom: '16px',
            width: `${minimapData.mapW}px`,
            height: `${minimapData.mapH}px`,
            backgroundColor: 'rgba(241, 245, 249, 0.92)',
            border: '1px solid #CBD5E1',
            borderRadius: '8px',
            boxShadow: '0 4px 14px rgba(15, 23, 42, 0.1)',
            overflow: 'hidden',
            cursor: 'pointer',
            zIndex: 40,
          }}
          title="Click anywhere on minimap to pan canvas"
        >
          {nodes.map((n) => (
            <div
              key={n.id}
              style={{
                position: 'absolute',
                left: `${(n.position.x - minimapData.minX) * minimapData.scale}px`,
                top: `${(n.position.y - minimapData.minY) * minimapData.scale}px`,
                width: `${Math.max(12, 260 * minimapData.scale)}px`,
                height: `${Math.max(8, 220 * minimapData.scale)}px`,
                backgroundColor:
                  n.id === selectedNodeId ? getNodeColor(n.type) : '#CBD5E1',
                borderRadius: '2px',
                border: '1px solid rgba(15, 23, 42, 0.12)',
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

const controlBtnStyle: React.CSSProperties = {
  width: '34px',
  height: '32px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  backgroundColor: '#FFFFFF',
  color: '#0F172A',
  border: 'none',
  borderBottom: '1px solid #E2E8F0',
  cursor: 'pointer',
};
