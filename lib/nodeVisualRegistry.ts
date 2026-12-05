/*
 * Centralized Node Visual Registry for AgentWorks.
 * Maps canonical node operations to their visual hierarchy level, geometric shape,
 * dimensions, muted accent tokens, label placement, and reusable renderer component.
 *
 * Strictly presentational: never alters execution semantics, ports, or canonical schema.
 */

import { inferToolkitSlug } from '@/components/editor/AppLogos';

export type NodeVisualLevel = 1 | 2 | 3 | 4;

export type NodeShape =
  | 'standard'
  | 'trigger_d'
  | 'branch_polygon'
  | 'switch_polygon'
  | 'loop_circle'
  | 'wait_capsule'
  | 'ai_generate_card'
  | 'approval_chamfer'
  | 'sub_workflow_stack'
  | 'ai_agent_asymmetric';

export type NodeComponentKey =
  | 'StandardNode'
  | 'TriggerNode'
  | 'BranchingNode'
  | 'LoopNode'
  | 'WaitNode'
  | 'AIGenerateNode'
  | 'HumanApprovalNode'
  | 'SubWorkflowNode'
  | 'AIAgentNode';

export interface NodeVisualSpec {
  level: NodeVisualLevel;
  shape: NodeShape;
  component: NodeComponentKey;
  width: number;
  height: number;
  /** Extra vertical space below the shape reserved for external labels/controls during auto-layout. */
  labelSpaceBelow: number;
  labelPlacement: 'below' | 'inside';
  strokeVar: string;
  fillVar: string;
  iconColorVar: string;
}

const STANDARD_SPEC: NodeVisualSpec = {
  level: 1,
  shape: 'standard',
  component: 'StandardNode',
  width: 88,
  height: 88,
  labelSpaceBelow: 32,
  labelPlacement: 'below',
  strokeVar: 'var(--node-border)',
  fillVar: 'var(--node-surface)',
  iconColorVar: 'var(--text-secondary)',
};

const TRIGGER_SPEC: NodeVisualSpec = {
  level: 2,
  shape: 'trigger_d',
  component: 'TriggerNode',
  width: 104,
  height: 88,
  labelSpaceBelow: 36,
  labelPlacement: 'below',
  strokeVar: 'var(--node-trigger-stroke)',
  fillVar: 'var(--node-trigger-fill)',
  iconColorVar: 'var(--node-trigger-icon)',
};

const IF_SPEC: NodeVisualSpec = {
  level: 2,
  shape: 'branch_polygon',
  component: 'BranchingNode',
  width: 120,
  height: 94,
  labelSpaceBelow: 30,
  labelPlacement: 'below',
  strokeVar: 'var(--node-branch-stroke)',
  fillVar: 'var(--node-branch-fill)',
  iconColorVar: 'var(--node-branch-icon)',
};

const SWITCH_SPEC: NodeVisualSpec = {
  level: 2,
  shape: 'switch_polygon',
  component: 'BranchingNode',
  width: 168,
  height: 112,
  labelSpaceBelow: 10,
  labelPlacement: 'inside',
  strokeVar: 'var(--node-branch-stroke)',
  fillVar: 'var(--node-branch-fill)',
  iconColorVar: 'var(--node-branch-icon)',
};

const LOOP_SPEC: NodeVisualSpec = {
  level: 2,
  shape: 'loop_circle',
  component: 'LoopNode',
  width: 94,
  height: 94,
  labelSpaceBelow: 30,
  labelPlacement: 'below',
  strokeVar: 'var(--node-loop-stroke)',
  fillVar: 'var(--node-loop-fill)',
  iconColorVar: 'var(--node-loop-icon)',
};

const WAIT_SPEC: NodeVisualSpec = {
  level: 2,
  shape: 'wait_capsule',
  component: 'WaitNode',
  width: 144,
  height: 56,
  labelSpaceBelow: 10,
  labelPlacement: 'inside',
  strokeVar: 'var(--node-border)',
  fillVar: 'var(--node-surface)',
  iconColorVar: 'var(--text-secondary)',
};

const AI_GENERATE_SPEC: NodeVisualSpec = {
  level: 3,
  shape: 'ai_generate_card',
  component: 'AIGenerateNode',
  width: 192,
  height: 102,
  labelSpaceBelow: 10,
  labelPlacement: 'inside',
  strokeVar: 'var(--node-ai-stroke)',
  fillVar: 'var(--node-ai-fill)',
  iconColorVar: 'var(--node-ai-icon)',
};

const APPROVAL_SPEC: NodeVisualSpec = {
  level: 3,
  shape: 'approval_chamfer',
  component: 'HumanApprovalNode',
  width: 176,
  height: 84,
  labelSpaceBelow: 10,
  labelPlacement: 'inside',
  strokeVar: 'var(--node-branch-stroke)',
  fillVar: 'var(--node-branch-fill)',
  iconColorVar: 'var(--node-branch-icon)',
};

const SUB_WORKFLOW_SPEC: NodeVisualSpec = {
  level: 3,
  shape: 'sub_workflow_stack',
  component: 'SubWorkflowNode',
  width: 188,
  height: 100,
  labelSpaceBelow: 10,
  labelPlacement: 'inside',
  strokeVar: 'var(--node-border)',
  fillVar: 'var(--node-surface)',
  iconColorVar: 'var(--node-ai-icon)',
};

const AI_AGENT_SPEC: NodeVisualSpec = {
  level: 4,
  shape: 'ai_agent_asymmetric',
  component: 'AIAgentNode',
  width: 224,
  height: 132,
  labelSpaceBelow: 10,
  labelPlacement: 'inside',
  strokeVar: 'var(--node-agent-stroke)',
  fillVar: 'var(--node-agent-fill)',
  iconColorVar: 'var(--node-ai-icon)',
};

export const NODE_VISUAL_REGISTRY: Record<string, NodeVisualSpec> = {
  // Level 1 — Standard Nodes
  'composio.action': STANDARD_SPEC,
  'http.request': STANDARD_SPEC,
  'core.set': STANDARD_SPEC,
  'core.filter': STANDARD_SPEC,
  'core.transform': STANDARD_SPEC,
  'core.array': STANDARD_SPEC,
  'core.code': STANDARD_SPEC,
  'core.merge': STANDARD_SPEC,
  'core.end': STANDARD_SPEC,

  // Level 2 — Structural & Control Nodes
  'core.manual_trigger': TRIGGER_SPEC,
  'core.webhook_trigger': TRIGGER_SPEC,
  'core.chat_trigger': TRIGGER_SPEC,
  'core.form_trigger': TRIGGER_SPEC,
  'core.if': IF_SPEC,
  'core.switch': SWITCH_SPEC,
  'core.loop': LOOP_SPEC,
  'core.wait': WAIT_SPEC,

  // Level 3 — Advanced Nodes
  'ai.generate': AI_GENERATE_SPEC,
  'hitl.approval': APPROVAL_SPEC,
  'core.sub_workflow': SUB_WORKFLOW_SPEC,
  'core.execute_workflow': SUB_WORKFLOW_SPEC,

  // Level 4 — Intelligent Nodes
  'ai.agent': AI_AGENT_SPEC,
};

/** Resolve visual specification for any canonical operation or legacy node type. */
export function getNodeVisualSpec(operation?: string | null, nodeType?: string | null): NodeVisualSpec {
  const op = (operation || '').trim().toLowerCase();
  if (op && NODE_VISUAL_REGISTRY[op]) return NODE_VISUAL_REGISTRY[op];

  const t = (nodeType || '').trim().toLowerCase();
  if (t.includes('trigger')) return TRIGGER_SPEC;
  if (t === 'condition' || t === 'if' || t === 'if_else') return IF_SPEC;
  if (t === 'switch' || t === 'switch_router') return SWITCH_SPEC;
  if (t === 'loop' || t === 'loop_items') return LOOP_SPEC;
  if (t === 'wait' || t === 'delay') return WAIT_SPEC;
  if (t === 'ai_generate') return AI_GENERATE_SPEC;
  if (t === 'approval' || t === 'human_approval') return APPROVAL_SPEC;
  if (t === 'sub_workflow' || t === 'execute_workflow') return SUB_WORKFLOW_SPEC;
  if (t === 'ai_agent' || t === 'llm_agent') return AI_AGENT_SPEC;

  return STANDARD_SPEC;
}

/**
 * Compute concrete pixel dimensions for a node, taking dynamic port counts (Switch cases,
 * Merge inputs) into account so both the rendered SVG and autoLayout remain exact.
 */
export function getNodeVisualDimensions(
  operation?: string | null,
  config?: Record<string, any> | null,
  nodeType?: string | null,
): { width: number; height: number; totalHeight: number } {
  const spec = getNodeVisualSpec(operation, nodeType);
  let width = spec.width;
  let height = spec.height;

  if (spec.shape === 'switch_polygon') {
    const cases = Array.isArray(config?.cases) ? config!.cases.length : 1;
    const totalOut = Math.max(2, Math.min(11, cases + 1)); // cases + default
    height = Math.max(112, 40 + totalOut * 26);
  } else if (operation === 'core.merge') {
    const inputsCount = Math.max(2, Math.min(5, Number(config?.inputs ?? 2) || 2));
    if (inputsCount > 2) {
      height = Math.max(88, 28 + inputsCount * 24);
    }
  } else if (spec.shape === 'ai_agent_asymmetric') {
    const composioCount = Array.isArray(config?.composio_tools) ? config!.composio_tools.length : 0;
    if (composioCount > 0) {
      height = 142;
    }
  }

  return { width, height, totalHeight: height + spec.labelSpaceBelow };
}

/* ---------------- Truthful real-config formatters (zero fake data) ---------------- */

const MODEL_SHORT_LABELS: Record<string, string> = {
  'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
  'gemini-3.1-flash-lite': 'Gemini 3.1 Flash-Lite',
  'gemini-3.1-flash-lite-preview': 'Gemini 3.1 Flash-Lite',
  'gemini-3-flash-preview': 'Gemini 3 Flash',
  'gemini-2.5-flash': 'Gemini 2.5 Flash',
  'gemini-2.5-flash-lite': 'Gemini 2.5 Flash-Lite',
  'gemini-3.8-flash': 'Gemini 3.8 Flash',
  'gemini-3.6-flash': 'Gemini 3.6 Flash',
  'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite',
  'gemma-4-31b-it': 'Gemma 4 31B',
  'gemma-4-26b-a4b-it': 'Gemma 4 26B',
};

export function formatConfiguredModel(config?: Record<string, any> | null): string | null {
  const raw = config?.model?.model || (typeof config?.model === 'string' ? config.model : null);
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return MODEL_SHORT_LABELS[trimmed] || trimmed;
}

export function getAgentConfigSummary(config?: Record<string, any> | null): {
  model: string | null;
  totalTools: number;
  composioApps: string[];
  maxIterations: number | null;
  hasMemory: boolean;
  hasSchema: boolean;
} {
  const model = formatConfiguredModel(config);
  const builtinCount = Array.isArray(config?.tools) ? config!.tools.length : 0;
  const composioList: string[] = Array.isArray(config?.composio_tools) ? config!.composio_tools : [];
  const composioApps = Array.from(new Set(composioList.map((s) => inferToolkitSlug(s)).filter(Boolean)));
  const httpCount = Array.isArray(config?.custom_http_tools) ? config!.custom_http_tools.length : 0;
  const hasSearch = Boolean(config?.grounding?.google_search || config?.grounding?.url_context);
  const totalTools = builtinCount + composioList.length + httpCount + (hasSearch ? 1 : 0);
  const rawMaxIter = config?.limits?.max_iterations;
  const maxIterations = typeof rawMaxIter === 'number' && Number.isFinite(rawMaxIter) && rawMaxIter > 0 ? rawMaxIter : null;
  const hasMemory = config?.memory?.mode === 'window_buffer';
  const hasSchema = Boolean(config?.require_output_parser);
  return { model, totalTools, composioApps, maxIterations, hasMemory, hasSchema };
}

export function formatWaitConcise(config?: Record<string, any> | null): string | null {
  if (!config) return null;
  if (config.mode === 'until' && config.until) {
    const raw = String(config.until).trim();
    if (!raw) return null;
    return raw.length > 12 ? `${raw.slice(0, 10)}…` : raw;
  }
  const amount = config.amount;
  const unit = String(config.unit || 'seconds');
  if (amount === undefined || amount === null || amount === '') return null;
  const shortUnit: Record<string, string> = {
    seconds: 's',
    minutes: 'm',
    hours: 'h',
    days: 'd',
  };
  return `${amount}${shortUnit[unit] ?? unit}`;
}
