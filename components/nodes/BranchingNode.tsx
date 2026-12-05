'use client';

import { BaseNode, resolveShapeStroke, type HandlePlacement, type NodeRenderProps } from '@/components/nodes/BaseNode';
import { getNodeVisualDimensions, getNodeVisualSpec } from '@/lib/nodeVisualRegistry';

/** Minimal geometric fork bracket symbol matching the approved reference image. */
function BranchBracketIcon({ color, size = 26 }: { color: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path
        d="M4 14H12M12 14V7.5H21M12 14V20.5H21"
        stroke={color}
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Level 2 — Branching Nodes (If / Else and Switch)
 * - If/Else: 100x80 asymmetric polygon with angled 45deg right-side corners, muted amber accent,
 *   centered bracket icon, True/False output handles with clear labels.
 * - Switch: extended asymmetric branching polygon whose height adapts to configured output routes,
 *   displaying route names clearly on the right edge.
 */
export function BranchingNode({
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
  const { width, height } = getNodeVisualDimensions(node.operation, node.config, node.type);
  const isSwitch = spec.shape === 'switch_polygon';
  const errorIssues = issues.filter((i) => i.severity === 'error');
  const executable = Boolean(definition?.executable);
  const { stroke, strokeWidth } = resolveShapeStroke(spec.strokeVar, {
    selected,
    status: run?.status,
    hasErrors: errorIssues.length > 0,
  });

  // Build clean asymmetric polygon: rounded left corners (r=10), angled right chamfer (c=18) meeting a vertical right edge
  const r = 10;
  const c = isSwitch ? 18 : 17;
  const polyPath = [
    `M ${1 + r} 1`,
    `L ${width - c} 1`,
    `L ${width - 1} ${c}`,
    `L ${width - 1} ${height - c}`,
    `L ${width - c} ${height - 1}`,
    `L ${1 + r} ${height - 1}`,
    `Q 1 ${height - 1} 1 ${height - 1 - r}`,
    `L 1 ${1 + r}`,
    `Q 1 1 ${1 + r} 1`,
    'Z',
  ].join(' ');

  const inHandles: HandlePlacement[] = portsIn.map((port, idx) => ({
    port,
    topPx: ((idx + 1) / (portsIn.length + 1)) * height,
  }));

  // Map Switch case keys to their user-configured case labels when present
  const caseLabels = new Map<string, string>();
  if (isSwitch && Array.isArray(node.config?.cases)) {
    for (const item of node.config.cases) {
      if (item && typeof item.key === 'string') {
        caseLabels.set(item.key, typeof item.label === 'string' && item.label.trim() ? item.label.trim() : item.key);
      }
    }
  }

  // Place output handles strictly along the vertical right face [c .. height - c]
  const usableTop = c + 4;
  const usableBottom = height - c - 4;
  const usableSpan = Math.max(20, usableBottom - usableTop);

  const outHandles: HandlePlacement[] = portsOut.map((port, idx) => {
    const ratio = portsOut.length === 1 ? 0.5 : idx / (portsOut.length - 1);
    const topPx = portsOut.length === 2 && !isSwitch
      ? idx === 0
        ? Math.round(height * 0.34)
        : Math.round(height * 0.66)
      : Math.round(usableTop + ratio * usableSpan);

    const prettyLabel =
      port === 'true'
        ? 'True'
        : port === 'false'
          ? 'False'
          : port === 'default'
            ? 'Default'
            : caseLabels.get(port) || port;

    return {
      port,
      topPx,
      label: prettyLabel,
      color:
        port === 'true'
          ? 'var(--success)'
          : port === 'false'
            ? 'var(--danger)'
            : port === 'default'
              ? 'var(--text-muted)'
              : 'var(--node-branch-icon)',
    };
  });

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
      belowLabel={isSwitch ? null : node.label || definition?.label || 'If / Else'}
      controls={controls}
      inHandles={inHandles}
      outHandles={outHandles}
      renderHandles={renderHandles}
      statusPosition="top-left"
      shapeSvg={
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none" aria-hidden="true">
          <path d={polyPath} fill={spec.fillVar} stroke={stroke} strokeWidth={strokeWidth} />
        </svg>
      }
    >
      {isSwitch ? (
        <div className="flex h-full w-full flex-col justify-center pl-4 pr-6">
          <div className="flex items-center gap-2">
            <BranchBracketIcon color={spec.iconColorVar} size={22} />
            <span className="truncate text-[13px] font-semibold tracking-tight text-[var(--text-primary)]" title={node.label}>
              {node.label || 'Switch'}
            </span>
          </div>
          <span className="mt-1 pl-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {portsOut.length} {portsOut.length === 1 ? 'route' : 'routes'}
          </span>
        </div>
      ) : (
        <div className="flex h-full w-full items-center justify-center pr-2">
          <BranchBracketIcon color={spec.iconColorVar} size={32} />
        </div>
      )}
    </BaseNode>
  );
}
