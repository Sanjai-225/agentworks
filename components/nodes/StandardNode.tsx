'use client';

import { AppLogo, formatToolkitLabel } from '@/components/editor/AppLogos';
import { BaseNode, resolveShapeStroke, type HandlePlacement, type NodeRenderProps } from '@/components/nodes/BaseNode';
import { nodeIcon } from '@/lib/icons';
import { getNodeVisualDimensions, getNodeVisualSpec } from '@/lib/nodeVisualRegistry';

/**
 * Level 1 — Standard Node
 * Compact 64x64 rounded square with thin neutral border, minimal surface,
 * centered recognizable icon or third-party app logo, and node name below.
 */
export function StandardNode({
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
  const errorIssues = issues.filter((i) => i.severity === 'error');
  const executable = Boolean(definition?.executable);
  const { stroke, strokeWidth } = resolveShapeStroke(spec.strokeVar, {
    selected,
    status: run?.status,
    hasErrors: errorIssues.length > 0,
  });

  const isComposio = node.operation === 'composio.action' && Boolean(node.config?.toolkit);
  const Icon = nodeIcon(node.operation);

  const inHandles: HandlePlacement[] = portsIn.map((port, idx) => ({
    port,
    topPx: ((idx + 1) / (portsIn.length + 1)) * height,
    label: portsIn.length > 1 ? port.replace('input_', 'In ') : undefined,
  }));

  const outHandles: HandlePlacement[] = portsOut.map((port, idx) => ({
    port,
    topPx: ((idx + 1) / (portsOut.length + 1)) * height,
    label: port !== 'main' ? port : undefined,
  }));

  // Clean concise label below the box: for Connector nodes default to friendly app name instead of generic title
  const rawLabel = node.label?.trim() || '';
  const isGenericConnectorLabel =
    !rawLabel ||
    rawLabel.toLowerCase() === 'composio app action' ||
    rawLabel.toLowerCase() === 'connector';
  const displayLabel = isComposio
    ? isGenericConnectorLabel
      ? formatToolkitLabel(node.config.toolkit)
      : rawLabel
    : node.operation === 'composio.action' && isGenericConnectorLabel
      ? 'Connector'
      : rawLabel || definition?.label || legacy?.label || 'Node';

  const unsupportedText = !executable
    ? legacy
      ? 'Legacy node — replace manually'
      : `Unknown operation (${node.operation || node.type})`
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
      unsupportedText={unsupportedText}
      slowHint={slowHint}
      belowLabel={displayLabel}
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
            rx={16}
            fill={spec.fillVar}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
        </svg>
      }
    >
      <div className="flex h-full w-full items-center justify-center">
        {isComposio ? (
          <AppLogo slug={node.config.toolkit} size={40} />
        ) : node.operation === 'core.transform' ? (
          <span
            className="font-mono text-[28px] font-medium leading-none tracking-tighter"
            style={{ color: 'var(--node-loop-icon)' }}
            aria-hidden="true"
          >
            {'{}'}
          </span>
        ) : node.operation === 'core.set' ? (
          <span
            className="font-serif text-[28px] italic leading-none"
            style={{ color: 'var(--text-secondary)' }}
            aria-hidden="true"
          >
            fx
          </span>
        ) : (
          <Icon size={30} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
        )}
      </div>
    </BaseNode>
  );
}
