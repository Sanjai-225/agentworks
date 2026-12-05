/*
 * Canonical workflow <-> React Flow conversion.
 * The canonical definition is the source of truth; React Flow only holds presentation state.
 * Node positions round-trip through node.ui.position (never read by the engine).
 */

import type { Edge, Node } from '@xyflow/react';
import { getNodeVisualDimensions } from '@/lib/nodeVisualRegistry';
import type { NodeDefinition, NodeRunStatus, ValidationIssue, WorkflowDefinition, WorkflowNode } from '@/types/workflow';

export interface FlowNodeData extends Record<string, unknown> {
  node: WorkflowNode; // canonical node (ui stripped; position lives on the Flow node)
  runStatus?: NodeRunStatus;
  issues?: ValidationIssue[];
}

export type FlowNode = Node<FlowNodeData, 'workflow'>;

const COL_GAP = 104;
const ROW_GAP = 56;
const LANE_PITCH = 148;
const COMPONENT_GAP_Y = 124;
const LINEAR_WRAP_MAX = 4;

/** Compute a vertical lane offset delta for an outgoing edge from a parent node. */
function branchLaneDelta(
  parentNode: WorkflowDefinition['nodes'][number] | undefined,
  port: string,
  siblingIndex: number,
  siblingCount: number,
): number {
  const op = parentNode?.operation || '';
  const p = (port || 'main').toLowerCase();

  if (op === 'core.if') {
    if (p === 'true') return -0.9;
    if (p === 'false') return 0.9;
  }
  if (op === 'hitl.approval') {
    if (p === 'approved') return -0.9;
    if (p === 'rejected') return 0.9;
  }
  if (op === 'core.loop') {
    if (p === 'item') return -0.9;
    if (p === 'done') return 0.9;
  }
  if (op === 'core.switch') {
    const cases: string[] = Array.isArray(parentNode?.config?.cases)
      ? parentNode!.config.cases.map((c: any) => String(c?.key || '').toLowerCase()).filter(Boolean)
      : [];
    const orderedPorts = [...cases, 'default'];
    const idx = orderedPorts.indexOf(p);
    if (idx !== -1 && orderedPorts.length > 1) {
      return (idx - (orderedPorts.length - 1) / 2) * 1.1;
    }
  }
  // Parallel fan-out from any single-output node (e.g. AI Agent -> CRM + Slack + Email)
  if (siblingCount > 1) {
    return (siblingIndex - (siblingCount - 1) / 2) * 1.15;
  }
  return 0;
}

/**
 * Structured canvas auto-layout:
 * - Separates disconnected components onto clean horizontal rows (primary workflow first).
 * - Assigns dedicated upper/lower swimlanes to If/Else, Switch, Approval, Loop, and parallel fan-out branches,
 *   reconverging smoothly at Merge / End nodes with zero bounding-box collisions.
 * - Wraps pure linear chains longer than 4 steps into a clean staggered 2-row flow instead of an endless flat line.
 */
export function autoLayout(def: Pick<WorkflowDefinition, 'nodes' | 'edges'>): Record<string, { x: number; y: number }> {
  if (!def.nodes.length) return {};

  const byId = new Map(def.nodes.map((n) => [n.id, n]));
  const dims = new Map(
    def.nodes.map((n) => [n.id, getNodeVisualDimensions(n.operation, n.config, n.type)]),
  );

  // Build undirected adjacency to split into weakly connected components
  const undirected = new Map<string, Set<string>>();
  def.nodes.forEach((n) => undirected.set(n.id, new Set()));
  const validEdges = def.edges.filter((e) => byId.has(e.source) && byId.has(e.target) && e.source !== e.target);
  validEdges.forEach((e) => {
    undirected.get(e.source)!.add(e.target);
    undirected.get(e.target)!.add(e.source);
  });

  const visited = new Set<string>();
  const components: string[][] = [];
  for (const n of def.nodes) {
    if (visited.has(n.id)) continue;
    const comp: string[] = [];
    const queue = [n.id];
    visited.add(n.id);
    while (queue.length) {
      const cur = queue.shift()!;
      comp.push(cur);
      for (const nb of Array.from(undirected.get(cur) || [])) {
        if (!visited.has(nb)) {
          visited.add(nb);
          queue.push(nb);
        }
      }
    }
    components.push(comp);
  }

  // Sort components: multi-node workflows with a trigger first, then largest components, then loose nodes last
  const isTriggerOp = (id: string) => {
    const op = byId.get(id)?.operation || '';
    const t = byId.get(id)?.type || '';
    return op.includes('trigger') || t.includes('trigger');
  };
  components.sort((a, b) => {
    const aMulti = a.length > 1 ? 1 : 0;
    const bMulti = b.length > 1 ? 1 : 0;
    if (aMulti !== bMulti) return bMulti - aMulti;
    const aTrig = a.some(isTriggerOp) ? 1 : 0;
    const bTrig = b.some(isTriggerOp) ? 1 : 0;
    if (aTrig !== bTrig) return bTrig - aTrig;
    return b.length - a.length;
  });

  const positions: Record<string, { x: number; y: number }> = {};

  // Separate singleton/disconnected nodes so they sit neatly together in a lower shelf row
  const connectedComps = components.filter((c) => c.length > 1);
  const orphanIds = components.filter((c) => c.length === 1).map((c) => c[0]);

  let nextBandTopY = 0;

  const layoutConnectedComponent = (compIds: string[], bandStartY: number): number => {
    const compSet = new Set(compIds);
    const compEdges = validEdges.filter((e) => compSet.has(e.source) && compSet.has(e.target));

    const outEdges: Record<string, typeof compEdges> = {};
    const inEdges: Record<string, typeof compEdges> = {};
    const indeg: Record<string, number> = {};
    compIds.forEach((id) => {
      outEdges[id] = [];
      inEdges[id] = [];
      indeg[id] = 0;
    });
    compEdges.forEach((e) => {
      outEdges[e.source].push(e);
      inEdges[e.target].push(e);
      indeg[e.target] += 1;
    });

    // Longest-path topological column assignment
    const level: Record<string, number> = {};
    const queue = compIds.filter((id) => indeg[id] === 0);
    queue.forEach((id) => (level[id] = 0));
    const remaining = { ...indeg };
    const topoOrder: string[] = [];
    while (queue.length) {
      const id = queue.shift()!;
      topoOrder.push(id);
      for (const e of outEdges[id]) {
        level[e.target] = Math.max(level[e.target] ?? 0, (level[id] ?? 0) + 1);
        remaining[e.target] -= 1;
        if (remaining[e.target] === 0) queue.push(e.target);
      }
    }
    compIds.forEach((id) => {
      if (level[id] === undefined) {
        level[id] = 0;
        topoOrder.push(id);
      }
    });

    const columns: Record<number, string[]> = {};
    compIds.forEach((id) => {
      (columns[level[id]] ||= []).push(id);
    });
    const sortedLevels = Object.keys(columns)
      .map(Number)
      .sort((a, b) => a - b);

    // Special case: long pure-linear chain (> LINEAR_WRAP_MAX steps) -> wrap into clean staggered rows
    const maxColSize = Math.max(...sortedLevels.map((l) => columns[l].length));
    const isPureLinear = maxColSize === 1 && compEdges.length === compIds.length - 1;
    if (isPureLinear && sortedLevels.length > LINEAR_WRAP_MAX) {
      const ordered = sortedLevels.map((l) => columns[l][0]);
      const rows: string[][] = [];
      for (let i = 0; i < ordered.length; i += LINEAR_WRAP_MAX) {
        rows.push(ordered.slice(i, i + LINEAR_WRAP_MAX));
      }
      let cursorY = bandStartY;
      let maxBottomY = bandStartY;
      rows.forEach((rowIds, rowIdx) => {
        const rowMaxH = Math.max(...rowIds.map((id) => dims.get(id)?.height ?? 88));
        const rowMaxTotalH = Math.max(...rowIds.map((id) => dims.get(id)?.totalHeight ?? 116));
        const rowCenterY = cursorY + rowMaxH / 2;
        let cursorX = rowIdx % 2 === 1 ? 64 : 0;
        rowIds.forEach((id) => {
          const d = dims.get(id)!;
          positions[id] = { x: Math.round(cursorX), y: Math.round(rowCenterY - d.height / 2) };
          cursorX += d.width + COL_GAP;
          maxBottomY = Math.max(maxBottomY, positions[id].y + d.totalHeight);
        });
        cursorY += rowMaxTotalH + ROW_GAP + 28;
      });
      return maxBottomY;
    }

    // Assign vertical swimlane targets topologically from branch ports & parallel fan-outs
    const lane: Record<string, number> = {};
    const roots = topoOrder.filter((id) => inEdges[id].length === 0);
    roots.forEach((id, idx) => {
      lane[id] = (idx - (roots.length - 1) / 2) * 1.4;
    });

    for (const id of topoOrder) {
      if (lane[id] !== undefined) continue;
      const incoming = inEdges[id];
      const candidates: number[] = [];
      for (const e of incoming) {
        const parentLane = lane[e.source] ?? 0;
        const parentOut = outEdges[e.source];
        const siblingIdx = parentOut.indexOf(e);
        const delta = branchLaneDelta(byId.get(e.source), e.source_port || 'main', siblingIdx, parentOut.length);
        candidates.push(parentLane + delta);
      }
      lane[id] = candidates.length
        ? candidates.reduce((a, b) => a + b, 0) / candidates.length
        : 0;
    }

    // Accumulate column X offsets from each column's actual max node width + clearance for branch labels
    const colX: Record<number, number> = {};
    let cursorX = 0;
    for (const lvl of sortedLevels) {
      colX[lvl] = cursorX;
      const ids = columns[lvl];
      const maxW = Math.max(...ids.map((id) => dims.get(id)?.width ?? 100));
      const hasBranchLabels = ids.some((id) => {
        const op = byId.get(id)?.operation;
        return op === 'core.if' || op === 'core.switch' || op === 'core.loop' || op === 'hitl.approval';
      });
      cursorX += maxW + COL_GAP + (hasBranchLabels ? 44 : 0);
    }

    // Place each column using lane target Y + overlap-free spacing
    const localPos: Record<string, { x: number; y: number }> = {};
    let minY = Infinity;
    let maxBottomY = -Infinity;

    for (const lvl of sortedLevels) {
      const ids = [...columns[lvl]].sort((a, b) => (lane[a] ?? 0) - (lane[b] ?? 0) || a.localeCompare(b));
      const desiredTops = ids.map((id) => {
        const d = dims.get(id)!;
        return (lane[id] ?? 0) * LANE_PITCH - d.height / 2;
      });

      // Push down any node that would collide vertically with the previous node in the same column
      const placedTops = [...desiredTops];
      for (let i = 1; i < ids.length; i++) {
        const prevD = dims.get(ids[i - 1])!;
        const minNextTop = placedTops[i - 1] + prevD.totalHeight + ROW_GAP;
        if (placedTops[i] < minNextTop) {
          placedTops[i] = minNextTop;
        }
      }

      // Re-center the column around the average of its desired positions so branches stay balanced
      if (ids.length > 1) {
        const desiredMean = desiredTops.reduce((a, b) => a + b, 0) / ids.length;
        const placedMean = placedTops.reduce((a, b) => a + b, 0) / ids.length;
        const shift = desiredMean - placedMean;
        for (let i = 0; i < placedTops.length; i++) placedTops[i] += shift;
      }

      ids.forEach((id, i) => {
        const d = dims.get(id)!;
        const y = Math.round(placedTops[i]);
        localPos[id] = { x: Math.round(colX[lvl]), y };
        minY = Math.min(minY, y);
        maxBottomY = Math.max(maxBottomY, y + d.totalHeight);
      });
    }

    // Shift component vertically to start cleanly at bandStartY (keep first component centered near 0)
    const shiftY = bandStartY === 0 ? 0 : bandStartY - minY;
    for (const id of compIds) {
      const p = localPos[id];
      positions[id] = { x: p.x, y: Math.round(p.y + shiftY) };
    }
    return Math.round(maxBottomY + shiftY);
  };

  connectedComps.forEach((comp, idx) => {
    const startY = idx === 0 ? 0 : nextBandTopY + COMPONENT_GAP_Y;
    const bottomY = layoutConnectedComponent(comp, startY);
    nextBandTopY = Math.max(nextBandTopY, bottomY);
  });

  // Arrange any loose/unconnected nodes cleanly in a lower staging row instead of scattering or colliding
  if (orphanIds.length > 0) {
    const startY = connectedComps.length > 0 ? nextBandTopY + COMPONENT_GAP_Y : 0;
    let cursorX = 0;
    let cursorY = startY;
    let rowMaxH = 0;
    orphanIds.forEach((id, idx) => {
      if (idx > 0 && idx % LINEAR_WRAP_MAX === 0) {
        cursorX = 0;
        cursorY += rowMaxH + ROW_GAP;
        rowMaxH = 0;
      }
      const d = dims.get(id)!;
      positions[id] = { x: Math.round(cursorX), y: Math.round(cursorY) };
      cursorX += d.width + COL_GAP;
      rowMaxH = Math.max(rowMaxH, d.totalHeight);
    });
  }

  return positions;
}

export function edgeStyleFor(port: string) {
  if (port === 'true' || port === 'approved') return { stroke: 'var(--success)', strokeWidth: 1.5 };
  if (port === 'false' || port === 'rejected') return { stroke: 'var(--danger)', strokeWidth: 1.5 };
  return { stroke: 'var(--edge)', strokeWidth: 1.5 };
}

export function toFlowEdge(e: { id: string; source: string; target: string; source_port?: string; target_port?: string; label?: string | null }): Edge {
  const port = e.source_port || 'main';
  return {
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: port,
    targetHandle: e.target_port || 'main',
    label: e.label || undefined,
    type: 'smoothstep',
    style: edgeStyleFor(port),
  };
}

export function canonicalToFlow(def: WorkflowDefinition): { nodes: FlowNode[]; edges: Edge[] } {
  const hasAllPositions = def.nodes.length > 0 && def.nodes.every((n) => n.ui?.position);
  const layout = hasAllPositions ? {} : autoLayout(def);
  const nodes: FlowNode[] = def.nodes.map((n) => {
    // `description` was a free-text note on every node that nothing used; older documents may still carry it.
    const { ui, description: _dropped, ...rest } = n as WorkflowDefinition['nodes'][number] & { description?: unknown };
    const position = hasAllPositions && ui?.position ? { x: ui.position.x, y: ui.position.y } : layout[n.id] || { x: 0, y: 0 };
    return {
      id: n.id,
      type: 'workflow',
      position,
      data: { node: { inputs: {}, on_error: 'fail', ...rest, config: rest.config ?? {} } },
    };
  });
  return { nodes, edges: def.edges.map(toFlowEdge) };
}

export function flowToCanonical(
  meta: { workflowId: string | null; name: string; description: string },
  nodes: FlowNode[],
  edges: Edge[],
): WorkflowDefinition {
  return {
    schema_version: 2,
    workflow_id: meta.workflowId || 'draft',
    workflow_name: meta.name.trim() || 'Untitled workflow',
    description: meta.description,
    nodes: nodes.map((fn) => ({
      ...fn.data.node,
      ui: { position: { x: Math.round(fn.position.x), y: Math.round(fn.position.y) } },
    })),
    edges: edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      source_port: e.sourceHandle || 'main',
      target_port: e.targetHandle || 'main',
      label: typeof e.label === 'string' && !['true', 'false'].includes(e.label) ? e.label : null,
    })),
    // Derived by the backend from the graph topology.
    start_nodes: [],
    end_nodes: [],
  };
}

let counter = 0;
/** Predictable node ids: the smallest unused `<id_prefix>_<n>` (set_1, set_2, http_1, ...). */
export function uniqueNodeId(def: NodeDefinition, existing: Set<string>): string {
  const base = (def.id_prefix || def.operation_id.split('.').pop()!).replace(/[^a-z0-9_]/gi, '_');
  let i = 1;
  let id = `${base}_${i}`;
  while (existing.has(id)) {
    i += 1;
    id = `${base}_${i}`;
  }
  return id;
}

export function uniqueEdgeId(source: string, target: string, port: string): string {
  counter += 1;
  return `e_${source}_${port}_${target}_${Date.now().toString(36)}${counter}`;
}

export function newNodeFromDefinition(def: NodeDefinition, id: string): WorkflowNode {
  return {
    id,
    type: def.node_type,
    operation: def.operation_id,
    label: def.label,
    config: JSON.parse(JSON.stringify(def.default_config ?? {})),
    inputs: {},
    on_error: 'fail',
  };
}

/** Flatten an output value into `{{nodes.<id>.output...}}` expressions for the data picker. */
export function outputPaths(nodeId: string, value: unknown, maxDepth = 4): { path: string; expr: string; preview: string }[] {
  const out: { path: string; expr: string; preview: string }[] = [];
  const walk = (v: unknown, path: string, depth: number) => {
    const expr = `{{nodes.${nodeId}.output${path}}}`;
    const preview = v === null ? 'null' : typeof v === 'object' ? (Array.isArray(v) ? `array(${v.length})` : 'object') : String(v);
    out.push({ path: path || '(entire output)', expr, preview: preview.slice(0, 60) });
    if (depth >= maxDepth || v === null || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      if (v.length) walk(v[0], `${path}[0]`, depth + 1);
      return;
    }
    Object.entries(v as Record<string, unknown>).slice(0, 40).forEach(([k, child]) => {
      const seg = /^[A-Za-z0-9_\-$]+$/.test(k) ? `.${k}` : `["${k}"]`;
      walk(child, `${path}${seg}`, depth + 1);
    });
  };
  walk(value, '', 0);
  return out;
}

/**
 * Node ids in the order the workflow runs them (topological; ties broken by canvas position, left to right
 * then top to bottom). Nodes in a cycle or not connected come last, also by position. Used to step through
 * node configurations with the arrow keys.
 */
export function executionOrder(nodes: Pick<FlowNode, 'id' | 'position'>[], edges: Pick<Edge, 'source' | 'target'>[]): string[] {
  const pos = new Map(nodes.map((n) => [n.id, n.position]));
  const byPosition = (a: string, b: string) => {
    const pa = pos.get(a)!;
    const pb = pos.get(b)!;
    return pa.x - pb.x || pa.y - pb.y || a.localeCompare(b);
  };
  const indeg = new Map(nodes.map((n) => [n.id, 0]));
  const children = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  edges.forEach((e) => {
    if (e.source === e.target || !indeg.has(e.source) || !indeg.has(e.target)) return;
    children.get(e.source)!.push(e.target);
    indeg.set(e.target, indeg.get(e.target)! + 1);
  });
  const ready = nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  const order: string[] = [];
  while (ready.length) {
    ready.sort(byPosition);
    const id = ready.shift()!;
    order.push(id);
    children.get(id)!.forEach((c) => {
      indeg.set(c, indeg.get(c)! - 1);
      if (indeg.get(c) === 0) ready.push(c);
    });
  }
  const rest = nodes.map((n) => n.id).filter((id) => !order.includes(id)).sort(byPosition);
  return [...order, ...rest];
}

/** The node before (-1) or after (+1) `current` in run order, wrapping around; null when there is no other node. */
export function neighbourNode(order: string[], current: string | null, step: 1 | -1): string | null {
  if (!order.length) return null;
  const i = current ? order.indexOf(current) : -1;
  if (i === -1) return order[step === 1 ? 0 : order.length - 1];
  if (order.length === 1) return null;
  return order[(i + step + order.length) % order.length];
}

/**
 * Validation issues that belong to the editor field `key` (exact match or nested: `fields` owns
 * `fields[1].name`; `auth.type` owns only itself).
 */
export function issuesForField<T extends { field?: string | null }>(issues: T[], key: string): T[] {
  return issues.filter((i) => {
    const f = i.field || '';
    return f === key || f.startsWith(`${key}.`) || f.startsWith(`${key}[`);
  });
}

/** Upstream ancestors of a node (expressions may only reference these). */
export function ancestorsOf(nodeId: string, edges: Edge[]): string[] {
  const parents: Record<string, string[]> = {};
  edges.forEach((e) => (parents[e.target] ||= []).push(e.source));
  const seen = new Set<string>();
  const stack = [...(parents[nodeId] || [])];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(parents[id] || []));
  }
  return Array.from(seen);
}
