'use client';

import { Clock } from 'lucide-react';
import { BaseNode, resolveShapeStroke, type HandlePlacement, type NodeRenderProps } from '@/components/nodes/BaseNode';
import { formatWaitConcise, getNodeVisualSpec } from '@/lib/nodeVisualRegistry';

/**
 * Level 2 — Wait Node
 * Horizontal capsule (124x48) with clock icon and concise delay info when configured.
 */
export function WaitNode({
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
  const { width, height } = spec; // 124 x 48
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

  const conciseDelay = formatWaitConcise(node.config);
  const title = node.label?.trim() || 'Wait';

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
            rx={(height - 2) / 2}
            fill={spec.fillVar}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
        </svg>
      }
    >
      <div className="flex h-full w-full items-center justify-center gap-2.5 px-4">
        <Clock size={18} strokeWidth={1.85} className="flex-shrink-0" style={{ color: spec.iconColorVar }} />
        <div className="min-w-0 leading-tight">
          <p className="truncate text-[12.5px] font-medium text-[var(--text-primary)]" title={title}>
            {title}
          </p>
          {conciseDelay && (
            <p className="truncate font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
              {conciseDelay}
            </p>
          )}
        </div>
      </div>
    </BaseNode>
  );
}
