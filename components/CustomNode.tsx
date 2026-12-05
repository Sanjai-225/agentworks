'use client';

import { memo, useEffect, useState, type ReactNode } from 'react';
import { useUpdateNodeInternals, type NodeProps } from '@xyflow/react';

import { ApprovalCard } from '@/components/editor/ApprovalCard';
import { ChatTriggerBox, ClickTriggerButton } from '@/components/editor/TriggerControls';
import { AIGenerateNode, HumanApprovalNode, SubWorkflowNode } from '@/components/nodes/AdvancedNode';
import { AIAgentNode } from '@/components/nodes/AIAgentNode';
import type { NodeRenderProps } from '@/components/nodes/BaseNode';
import { BranchingNode } from '@/components/nodes/BranchingNode';
import { LoopNode } from '@/components/nodes/LoopNode';
import { StandardNode } from '@/components/nodes/StandardNode';
import { TriggerNode } from '@/components/nodes/TriggerNode';
import { WaitNode } from '@/components/nodes/WaitNode';
import { getNodeVisualSpec } from '@/lib/nodeVisualRegistry';
import { portsFor } from '@/lib/ports';
import type { FlowNode } from '@/lib/workflowMapping';
import { useEditorStore } from '@/store/editorStore';
import type { LegacyNodeType, NodeDefinition, NodeExecution, ValidationIssue, WorkflowNode } from '@/types/workflow';

export interface WorkflowNodeViewProps {
  node: WorkflowNode;
  definition?: NodeDefinition;
  run?: (Pick<NodeExecution, 'status' | 'duration_ms' | 'error' | 'attempts'> & { started_at?: string | null }) | null;
  issues?: ValidationIssue[];
  selected?: boolean;
  /** Set when the node uses a type removed from the library (preserved, never executable). */
  legacy?: LegacyNodeType;
  /** Interactive controls rendered below the node (Click Trigger run button, Chat Trigger box, Approval card). */
  controls?: ReactNode;
  /** Internal: pass false when rendering outside React Flow provider (unit tests / previews). */
  renderHandles?: boolean;
}

/** The removed node type a canonical node refers to (operation, `unsupported:` prefix or type). */
export function legacyTypeOf(
  node: Pick<WorkflowNode, 'operation' | 'type'>,
  legacyTypes: Record<string, LegacyNodeType>,
): LegacyNodeType | undefined {
  const op = (node.operation || '').replace(/^unsupported:/, '');
  return legacyTypes[op] || (node.type ? legacyTypes[node.type] : undefined);
}

/** Seconds since `startedAt` while `active`, ticking once a second (0 when inactive or unknown). */
export function useElapsedSeconds(startedAt: string | null | undefined, active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  if (!active || !startedAt) return 0;
  const start = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(startedAt) ? startedAt : `${startedAt}Z`);
  return Number.isFinite(start) ? Math.max(0, Math.floor((now - start) / 1000)) : 0;
}

/** Shown on a long-running AI node: the backend retries slow or failing provider calls automatically. */
export function slowNodeHint(operation: string | null | undefined, seconds: number): string | null {
  if (seconds < 15) return null;
  if (operation === 'ai.generate' || operation === 'ai.agent')
    return `Waiting for Gemini (${seconds}s). Slow or failed provider calls are retried automatically; you can cancel the run.`;
  return seconds >= 30 ? `Still running (${seconds}s).` : null;
}

/**
 * Pure presentational node renderer driven by the centralized Node Visual Registry.
 * Dispatches each canonical node to its Level 1-4 geometric/asymmetric component.
 */
export function WorkflowNodeView({
  node,
  definition,
  run,
  issues = [],
  selected,
  legacy,
  controls,
  renderHandles = false,
}: WorkflowNodeViewProps) {
  const elapsed = useElapsedSeconds(run?.started_at, run?.status === 'running');
  const slowHint = slowNodeHint(node.operation, elapsed);
  const { in: portsIn, out: portsOut } = portsFor(definition, node.config);
  const spec = getNodeVisualSpec(node.operation, node.type);

  const props: NodeRenderProps = {
    node,
    definition,
    run,
    issues,
    selected,
    legacy,
    controls,
    portsIn,
    portsOut,
    renderHandles,
    slowHint,
  };

  switch (spec.component) {
    case 'TriggerNode':
      return <TriggerNode {...props} />;
    case 'BranchingNode':
      return <BranchingNode {...props} />;
    case 'LoopNode':
      return <LoopNode {...props} />;
    case 'WaitNode':
      return <WaitNode {...props} />;
    case 'AIGenerateNode':
      return <AIGenerateNode {...props} />;
    case 'HumanApprovalNode':
      return <HumanApprovalNode {...props} />;
    case 'SubWorkflowNode':
      return <SubWorkflowNode {...props} />;
    case 'AIAgentNode':
      return <AIAgentNode {...props} />;
    case 'StandardNode':
    default:
      return <StandardNode {...props} />;
  }
}

function WorkflowNodeComponent({ id, data, selected }: NodeProps<FlowNode>) {
  const node = data.node;
  const definition = useEditorStore((s) => (node.operation ? s.registryByOp[node.operation] : undefined));
  const run = useEditorStore((s) => s.execution?.nodes.find((n) => n.node_id === id) ?? null);
  const issues = useEditorStore((s) => s.validation?.issues.filter((i) => i.node_id === id));
  const legacy = useEditorStore((s) => (definition ? undefined : legacyTypeOf(node, s.legacyTypes)));
  const approval = useEditorStore((s) =>
    s.execution?.approval?.node_id === id && s.execution.status === 'paused' ? s.execution.approval : null,
  );

  // Keep React Flow edge anchors synchronized whenever dynamic ports (Switch cases / Merge inputs) change
  const { in: portsIn, out: portsOut } = portsFor(definition, node.config);
  const portsKey = `${portsIn.join('|')}::${portsOut.join('|')}`;
  const updateNodeInternals = useUpdateNodeInternals();
  useEffect(() => {
    updateNodeInternals(id);
  }, [id, portsKey, updateNodeInternals]);

  const controls =
    node.operation === 'core.manual_trigger' ? (
      <ClickTriggerButton config={node.config} />
    ) : node.operation === 'core.chat_trigger' ? (
      <ChatTriggerBox config={node.config} compact />
    ) : approval && run?.status === 'waiting' ? (
      <ApprovalCard approval={approval} compact />
    ) : null;

  return (
    <WorkflowNodeView
      node={node}
      definition={definition}
      run={run}
      issues={issues}
      selected={selected}
      legacy={legacy}
      controls={controls}
      renderHandles
    />
  );
}

export default memo(WorkflowNodeComponent);
