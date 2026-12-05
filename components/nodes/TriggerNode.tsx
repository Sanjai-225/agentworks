'use client';

import { ClipboardList, MessageSquare, Play, Zap } from 'lucide-react';
import { BaseNode, resolveShapeStroke, type HandlePlacement, type NodeRenderProps } from '@/components/nodes/BaseNode';
import { getNodeVisualSpec } from '@/lib/nodeVisualRegistry';

/**
 * Level 2 — Trigger Node
 * 80x64 D-shaped block (semicircular left side, flat right edge with subtle corners),
 * muted green accent, centered icon, label below, output handle(s) only.
 */
export function TriggerNode({
  node,
  definition,
  run,
  issues = [],
  selected,
  legacy,
  controls,
  portsOut,
  renderHandles = true,
  slowHint,
}: NodeRenderProps) {
  const spec = getNodeVisualSpec(node.operation, node.type);
  const { width, height } = spec; // 80 x 64
  const errorIssues = issues.filter((i) => i.severity === 'error');
  const executable = Boolean(definition?.executable);
  const { stroke, strokeWidth } = resolveShapeStroke(spec.strokeVar, {
    selected,
    status: run?.status,
    hasErrors: errorIssues.length > 0,
  });

  // Semicircular left arc (r = 31) + flat right edge with 4px top/bottom corners
  const r = (height - 2) / 2;
  const dPath = [
    `M ${r + 1} 1`,
    `L ${width - 5} 1`,
    `Q ${width - 1} 1 ${width - 1} 5`,
    `L ${width - 1} ${height - 5}`,
    `Q ${width - 1} ${height - 1} ${width - 5} ${height - 1}`,
    `L ${r + 1} ${height - 1}`,
    `A ${r} ${r} 0 0 1 ${r + 1} 1`,
    'Z',
  ].join(' ');

  const outHandles: HandlePlacement[] = portsOut.map((port, idx) => ({
    port,
    topPx: ((idx + 1) / (portsOut.length + 1)) * height,
    label: port !== 'main' ? port : undefined,
  }));

  const TriggerIcon =
    node.operation === 'core.webhook_trigger'
      ? Zap
      : node.operation === 'core.chat_trigger'
        ? MessageSquare
        : node.operation === 'core.form_trigger'
          ? ClipboardList
          : Play;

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
      belowLabel={node.label || definition?.label || 'Trigger'}
      controls={controls}
      inHandles={[]}
      outHandles={outHandles}
      renderHandles={renderHandles}
      shapeSvg={
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none" aria-hidden="true">
          <path d={dPath} fill={spec.fillVar} stroke={stroke} strokeWidth={strokeWidth} />
        </svg>
      }
    >
      <div className="flex h-full w-full items-center justify-center pl-2">
        <TriggerIcon
          size={30}
          strokeWidth={2}
          fill={node.operation === 'core.webhook_trigger' || node.operation === 'core.manual_trigger' ? 'currentColor' : 'none'}
          style={{ color: spec.iconColorVar }}
        />
      </div>
    </BaseNode>
  );
}
