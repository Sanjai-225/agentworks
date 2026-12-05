'use client';

import { BaseNode, resolveShapeStroke, type HandlePlacement, type NodeRenderProps } from '@/components/nodes/BaseNode';
import { getNodeVisualSpec } from '@/lib/nodeVisualRegistry';

/** Crisp minimal repeat-arrows icon matching the reference Loop circle node. */
function LoopArrowsIcon({ color }: { color: string }) {
  return (
    <svg width={32} height={32} viewBox="0 0 26 26" fill="none" aria-hidden="true">
      <path
        d="M6.5 10.5H18.5M18.5 10.5L15 7M18.5 10.5L15 14"
        stroke={color}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19.5 16H7.5M7.5 16L11 12.5M7.5 16L11 19.5"
        stroke={color}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Level 2 — Loop Node
 * 80x80 circle with muted teal accent, centered minimal repeat icon,
 * label below, and actual supported loop handles (item / done).
 */
export function LoopNode({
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
  const { width, height } = spec; // 80 x 80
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
    topPx:
      portsOut.length === 2
        ? idx === 0
          ? Math.round(height * 0.34)
          : Math.round(height * 0.66)
        : ((idx + 1) / (portsOut.length + 1)) * height,
    label: port === 'item' ? 'Item' : port === 'done' ? 'Done' : port !== 'main' ? port : undefined,
    color: port === 'item' ? 'var(--warning)' : port === 'done' ? 'var(--node-loop-icon)' : undefined,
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
      belowLabel={node.label || definition?.label || 'Loop'}
      controls={controls}
      inHandles={inHandles}
      outHandles={outHandles}
      renderHandles={renderHandles}
      shapeSvg={
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none" aria-hidden="true">
          <circle
            cx={width / 2}
            cy={height / 2}
            r={width / 2 - 1.25}
            fill={spec.fillVar}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
        </svg>
      }
    >
      <div className="flex h-full w-full items-center justify-center">
        <LoopArrowsIcon color={spec.iconColorVar} />
      </div>
    </BaseNode>
  );
}
