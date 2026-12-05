'use client';

import { Layers, Sparkles, UserCheck } from 'lucide-react';
import {
  BaseNode,
  resolveShapeStroke,
  useCanvasZoom,
  type HandlePlacement,
  type NodeRenderProps,
} from '@/components/nodes/BaseNode';
import { formatConfiguredModel, getNodeVisualSpec } from '@/lib/nodeVisualRegistry';

/**
 * Level 3 — AI Generate Node
 * Clean rounded card (184x98) with subtle purple accent, icon tile + title + concise subtitle,
 * hairline divider, and real configured Model key-value row.
 */
export function AIGenerateNode({
  node,
  definition,
  run,
  issues = [],
  selected,
  legacy,
  controls,
  portsIn,
  portsOut,
  renderHandles = true,
  slowHint,
}: NodeRenderProps) {
  const spec = getNodeVisualSpec(node.operation, node.type);
  const { width, height } = spec; // 184 x 98
  const zoom = useCanvasZoom();
  const compactZoom = zoom < 0.55;
  const errorIssues = issues.filter((i) => i.severity === 'error');
  const executable = Boolean(definition?.executable);
  const { stroke, strokeWidth } = resolveShapeStroke(spec.strokeVar, {
    selected,
    status: run?.status,
    hasErrors: errorIssues.length > 0,
  });

  const modelLabel = formatConfiguredModel(node.config);
  const outputFmt = node.config?.output_format === 'json' ? 'JSON output' : null;
  const grounded = Boolean(node.config?.grounding?.google_search || node.config?.grounding?.url_context);
  const subtitle = outputFmt
    ? grounded
      ? 'JSON · Web grounded'
      : outputFmt
    : grounded
      ? 'Web grounded'
      : 'LLM operation';

  const inHandles: HandlePlacement[] = portsIn.map((port, idx) => ({
    port,
    topPx: ((idx + 1) / (portsIn.length + 1)) * height,
  }));

  const outHandles: HandlePlacement[] = portsOut.map((port, idx) => ({
    port,
    topPx: ((idx + 1) / (portsOut.length + 1)) * height,
  }));

  return (
    <BaseNode
      node={node}
      width={width}
      height={height}
      selected={selected}
      status={run?.status}
      durationMs={run?.duration_ms}
      attempts={run?.attempts}
      errorMessage={run?.error ? `${run.error.category}: ${run.error.message}` : null}
      errorIssues={errorIssues}
      isUnsupported={!executable}
      unsupportedText={!executable ? legacy?.reason || 'Not executable' : null}
      slowHint={slowHint}
      controls={controls}
      inHandles={inHandles}
      outHandles={outHandles}
      renderHandles={renderHandles}
      shapeSvg={
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none" aria-hidden="true">
          <rect
            x={1}
            y={1}
            width={width - 2}
            height={height - 2}
            rx={12}
            fill={spec.fillVar}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
        </svg>
      }
    >
      <div className="flex h-full w-full flex-col justify-between px-3.5 py-3">
        <div className="flex items-center gap-2.5">
          <span
            className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg"
            style={{ background: 'var(--node-ai-icon-bg)', color: spec.iconColorVar }}
          >
            <Sparkles size={15} strokeWidth={2} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-semibold leading-tight tracking-tight text-[var(--text-primary)]" title={node.label}>
              {node.label || 'AI Generate'}
            </p>
            <p className="mt-0.5 truncate text-[10px] leading-tight text-[var(--text-muted)]">
              {subtitle}
            </p>
          </div>
        </div>

        {!compactZoom && (
          <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] pt-2 text-[10.5px]">
            <span className="text-[var(--text-muted)]">Model</span>
            <span className="truncate font-medium text-[var(--text-primary)]" title={modelLabel || 'Not set'}>
              {modelLabel || 'Not set'}
            </span>
          </div>
        )}
      </div>
    </BaseNode>
  );
}

/**
 * Level 3 — Human Approval Node
 * 4-corner chamfered rectangle (168x76) with muted amber accent, user-check icon,
 * concise label, and approved/rejected handles with clear labels.
 */
export function HumanApprovalNode({
  node,
  definition,
  run,
  issues = [],
  selected,
  legacy,
  controls,
  portsIn,
  portsOut,
  renderHandles = true,
  slowHint,
}: NodeRenderProps) {
  const spec = getNodeVisualSpec(node.operation, node.type);
  const { width, height } = spec; // 168 x 76
  const errorIssues = issues.filter((i) => i.severity === 'error');
  const executable = Boolean(definition?.executable);
  const { stroke, strokeWidth } = resolveShapeStroke(spec.strokeVar, {
    selected,
    status: run?.status,
    hasErrors: errorIssues.length > 0,
  });

  // 4-corner chamfered octagon matching the approved reference Approval node
  const c = 12;
  const chamferPath = [
    `M ${c} 1`,
    `L ${width - c} 1`,
    `L ${width - 1} ${c}`,
    `L ${width - 1} ${height - c}`,
    `L ${width - c} ${height - 1}`,
    `L ${c} ${height - 1}`,
    `L 1 ${height - c}`,
    `L 1 ${c}`,
    'Z',
  ].join(' ');

  const inHandles: HandlePlacement[] = portsIn.map((port, idx) => ({
    port,
    topPx: ((idx + 1) / (portsIn.length + 1)) * height,
  }));

  const outHandles: HandlePlacement[] = portsOut.map((port, idx) => ({
    port,
    topPx:
      portsOut.length === 2
        ? idx === 0
          ? Math.round(height * 0.34)
          : Math.round(height * 0.66)
        : ((idx + 1) / (portsOut.length + 1)) * height,
    label: port === 'approved' ? 'Approved' : port === 'rejected' ? 'Rejected' : port !== 'main' ? port : undefined,
    color: port === 'approved' ? 'var(--success)' : port === 'rejected' ? 'var(--danger)' : undefined,
  }));

  const title = node.label?.trim() || 'Approval';
  const reviewTitle =
    typeof node.config?.title === 'string' &&
    node.config.title.trim() &&
    node.config.title.trim().toLowerCase() !== title.toLowerCase()
      ? node.config.title.trim()
      : null;

  return (
    <BaseNode
      node={node}
      width={width}
      height={height}
      selected={selected}
      status={run?.status}
      durationMs={run?.duration_ms}
      attempts={run?.attempts}
      errorMessage={run?.error ? `${run.error.category}: ${run.error.message}` : null}
      errorIssues={errorIssues}
      isUnsupported={!executable}
      unsupportedText={!executable ? legacy?.reason || 'Not executable' : null}
      slowHint={slowHint}
      controls={controls}
      inHandles={inHandles}
      outHandles={outHandles}
      renderHandles={renderHandles}
      statusPosition="top-left"
      shapeSvg={
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none" aria-hidden="true">
          <path d={chamferPath} fill={spec.fillVar} stroke={stroke} strokeWidth={strokeWidth} />
        </svg>
      }
    >
      <div className="flex h-full w-full items-center gap-2.5 px-4">
        <UserCheck size={20} strokeWidth={1.85} className="flex-shrink-0" style={{ color: spec.iconColorVar }} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12.5px] font-semibold leading-tight tracking-tight text-[var(--text-primary)]" title={title}>
            {title}
          </p>
          {reviewTitle && (
            <p className="mt-0.5 truncate text-[10px] leading-tight text-[var(--text-muted)]" title={reviewTitle}>
              {reviewTitle}
            </p>
          )}
        </div>
      </div>
    </BaseNode>
  );
}

/**
 * Level 3 — Execute Sub-workflow Node (Visual System Extension)
 * Double-layered stacked card representing an invoked nested workflow.
 */
export function SubWorkflowNode({
  node,
  definition,
  run,
  issues = [],
  selected,
  legacy,
  controls,
  portsIn,
  portsOut,
  renderHandles = true,
  slowHint,
}: NodeRenderProps) {
  const spec = getNodeVisualSpec(node.operation, node.type);
  const { width, height } = spec; // 180 x 96
  const errorIssues = issues.filter((i) => i.severity === 'error');
  const executable = Boolean(definition?.executable);
  const { stroke, strokeWidth } = resolveShapeStroke(spec.strokeVar, {
    selected,
    status: run?.status,
    hasErrors: errorIssues.length > 0,
  });

  const inHandles: HandlePlacement[] = portsIn.map((port, idx) => ({
    port,
    topPx: ((idx + 1) / (portsIn.length + 1)) * height,
  }));

  const outHandles: HandlePlacement[] = portsOut.map((port, idx) => ({
    port,
    topPx: ((idx + 1) / (portsOut.length + 1)) * height,
  }));

  const targetName = typeof node.config?.workflow_name === 'string' ? node.config.workflow_name : null;

  return (
    <BaseNode
      node={node}
      width={width}
      height={height}
      selected={selected}
      status={run?.status}
      durationMs={run?.duration_ms}
      attempts={run?.attempts}
      errorMessage={run?.error ? `${run.error.category}: ${run.error.message}` : null}
      errorIssues={errorIssues}
      isUnsupported={!executable}
      unsupportedText={!executable ? legacy?.reason || 'Not executable' : null}
      slowHint={slowHint}
      controls={controls}
      inHandles={inHandles}
      outHandles={outHandles}
      renderHandles={renderHandles}
      shapeSvg={
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none" aria-hidden="true">
          {/* Back stacked card layer */}
          <rect
            x={7}
            y={1}
            width={width - 8}
            height={height - 8}
            rx={11}
            fill={spec.fillVar}
            stroke="var(--node-border)"
            strokeWidth={1.1}
            opacity={0.75}
          />
          {/* Foreground primary card */}
          <rect
            x={1}
            y={7}
            width={width - 8}
            height={height - 8}
            rx={11}
            fill={spec.fillVar}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
        </svg>
      }
    >
      <div className="flex h-full w-full items-center gap-2.5 pl-3.5 pr-5 pt-1.5">
        <span
          className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg"
          style={{ background: 'var(--node-ai-icon-bg)', color: spec.iconColorVar }}
        >
          <Layers size={16} strokeWidth={1.85} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12.5px] font-semibold leading-tight text-[var(--text-primary)]" title={node.label}>
            {node.label || 'Sub-workflow'}
          </p>
          {targetName && (
            <p className="mt-0.5 truncate text-[10px] text-[var(--text-muted)]" title={targetName}>
              {targetName}
            </p>
          )}
        </div>
      </div>
    </BaseNode>
  );
}
