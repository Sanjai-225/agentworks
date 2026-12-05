'use client';

import { Bot } from 'lucide-react';
import { AppLogo } from '@/components/editor/AppLogos';
import {
  BaseNode,
  resolveShapeStroke,
  useCanvasZoom,
  type HandlePlacement,
  type NodeRenderProps,
} from '@/components/nodes/BaseNode';
import { getAgentConfigSummary, getNodeVisualDimensions, getNodeVisualSpec } from '@/lib/nodeVisualRegistry';

/**
 * Level 4 — AI Agent Node
 * Large asymmetric card (244x146..158) with angled chamfered top-right corner,
 * subtle violet border and soft tint, bot icon + title + agent purpose subtitle,
 * hairline divider, and clean key-value rows showing ONLY real configured state.
 */
export function AIAgentNode({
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
  const zoom = useCanvasZoom();
  const compactZoom = zoom < 0.55;
  const errorIssues = issues.filter((i) => i.severity === 'error');
  const executable = Boolean(definition?.executable);
  const { stroke, strokeWidth } = resolveShapeStroke(spec.strokeVar, {
    selected,
    status: run?.status,
    hasErrors: errorIssues.length > 0,
  });

  const summary = getAgentConfigSummary(node.config);

  // Asymmetric top-right chamfered card path (r=12 on 3 corners, 20px diagonal cut on top-right)
  const r = 12;
  const cut = 20;
  const cardPath = [
    `M ${1 + r} 1`,
    `L ${width - cut} 1`,
    `L ${width - 1} ${cut}`,
    `L ${width - 1} ${height - 1 - r}`,
    `Q ${width - 1} ${height - 1} ${width - 1 - r} ${height - 1}`,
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

  const outHandles: HandlePlacement[] = portsOut.map((port, idx) => ({
    port,
    topPx: ((idx + 1) / (portsOut.length + 1)) * height,
  }));

  const subtitle = summary.hasMemory
    ? 'Multi-step · Memory enabled'
    : summary.hasSchema
      ? 'Multi-step · JSON parser'
      : 'Multi-step execution';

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
          <path d={cardPath} fill={spec.fillVar} stroke={stroke} strokeWidth={strokeWidth} />
        </svg>
      }
    >
      <div className="flex h-full w-full flex-col px-3.5 py-2.5" data-testid="agent-subnode-dock">
        {/* Header: bot icon + title + concise purpose */}
        <div className="flex items-center gap-2 pr-3.5">
          <span
            className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg"
            style={{ background: 'var(--node-ai-icon-bg)', color: spec.iconColorVar }}
          >
            <Bot size={16} strokeWidth={2} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-semibold leading-tight tracking-tight text-[var(--text-primary)]" title={node.label}>
              {node.label || 'AI Agent'}
            </p>
            <p className="mt-0.5 truncate text-[10px] leading-tight text-[var(--text-muted)]">
              {subtitle}
            </p>
          </div>
        </div>

        {/* Hairline divider + real configuration rows (auto-condensed at low zoom) */}
        {!compactZoom && (
          <div className="mt-2 flex flex-1 flex-col justify-center space-y-1 border-t border-[var(--border)] pt-2 text-[10.5px]">
            {summary.model && (
              <div className="flex items-center justify-between gap-2.5">
                <span className="text-[var(--text-muted)]">Model</span>
                <span className="truncate font-medium text-[var(--text-primary)]" title={summary.model}>
                  {summary.model}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2.5">
              <span className="text-[var(--text-muted)]">Tools</span>
              <span className="flex items-center gap-1.5 font-medium tabular-nums text-[var(--text-primary)]">
                {summary.composioApps.length > 0 && (
                  <span className="inline-flex items-center gap-1">
                    {summary.composioApps.slice(0, 3).map((slug) => (
                      <AppLogo key={slug} slug={slug} size={13} />
                    ))}
                  </span>
                )}
                <span>
                  {summary.totalTools > 0 ? `${summary.totalTools} configured` : 'None'}
                </span>
              </span>
            </div>

            {summary.maxIterations !== null && (
              <div className="flex items-center justify-between gap-2.5">
                <span className="text-[var(--text-muted)]">Iterations</span>
                <span className="font-medium tabular-nums text-[var(--text-primary)]">
                  Max {summary.maxIterations}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </BaseNode>
  );
}
