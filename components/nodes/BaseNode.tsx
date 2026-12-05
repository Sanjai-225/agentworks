'use client';

import type { ReactNode } from 'react';
import { Handle, Position, useStore } from '@xyflow/react';
import { AlertTriangle, Clock } from 'lucide-react';

import { NodeStatusIndicator } from '@/components/nodes/NodeStatusIndicator';
import { PORT_COLOR } from '@/lib/ports';
import { NODE_STATUS_STYLE, formatDuration } from '@/lib/status';
import type { LegacyNodeType, NodeDefinition, NodeExecution, ValidationIssue, WorkflowNode } from '@/types/workflow';

export interface NodeRenderProps {
  node: WorkflowNode;
  definition?: NodeDefinition;
  run?: (Pick<NodeExecution, 'status' | 'duration_ms' | 'error' | 'attempts'> & { started_at?: string | null }) | null;
  issues?: ValidationIssue[];
  selected?: boolean;
  legacy?: LegacyNodeType;
  controls?: ReactNode;
  portsIn: string[];
  portsOut: string[];
  /** Presentational preview mode (e.g. unit tests outside React Flow provider) skips <Handle>. */
  renderHandles?: boolean;
  slowHint?: string | null;
}

export interface HandlePlacement {
  port: string;
  /** Vertical offset in pixels from the top of the geometric shape. */
  topPx: number;
  label?: string;
  color?: string;
}

export interface BaseNodeProps {
  node: WorkflowNode;
  width: number;
  height: number;
  selected?: boolean;
  status?: NodeExecution['status'] | null;
  durationMs?: number | null;
  attempts?: number;
  errorMessage?: string | null;
  errorIssues?: ValidationIssue[];
  isUnsupported?: boolean;
  unsupportedText?: string | null;
  slowHint?: string | null;
  /** External label rendered centered beneath compact geometric nodes (Level 1 & Level 2). */
  belowLabel?: string | null;
  /** Optional interactive controls (Click Trigger run button, Chat input, Approval card). */
  controls?: ReactNode;
  /** Render the crisp geometric SVG silhouette layer. */
  shapeSvg: ReactNode;
  /** Main foreground content centered/aligned inside the shape bounds. */
  children: ReactNode;
  /** Precise input handle positions along the left visible boundary. */
  inHandles?: HandlePlacement[];
  /** Precise output handle positions along the right visible boundary. */
  outHandles?: HandlePlacement[];
  renderHandles?: boolean;
  statusPosition?: 'top-right' | 'top-left';
}

/** Safely reads React Flow zoom scalar; defaults to 1 when rendered outside a ReactFlowProvider. */
export function useCanvasZoom(): number {
  try {
    return useStore((s) => s.transform[2]);
  } catch {
    return 1;
  }
}

/** Resolve stroke color override for active execution, validation errors, or selection. */
export function resolveShapeStroke(
  defaultStroke: string,
  opts: { selected?: boolean; status?: NodeExecution['status'] | null; hasErrors?: boolean },
): { stroke: string; strokeWidth: number } {
  if (opts.status === 'running') return { stroke: 'var(--st-running)', strokeWidth: 2 };
  if (opts.status === 'failed') return { stroke: 'var(--danger)', strokeWidth: 1.75 };
  if (opts.status === 'success') return { stroke: 'var(--success)', strokeWidth: 1.75 };
  if (opts.status === 'waiting') return { stroke: 'var(--warning)', strokeWidth: 1.75 };
  if (opts.hasErrors) return { stroke: 'var(--danger)', strokeWidth: 1.75 };
  if (opts.selected) return { stroke: 'var(--accent)', strokeWidth: 2 };
  return { stroke: defaultStroke, strokeWidth: 1.35 };
}

/**
 * Shared non-clipping structural wrapper for every AgentWorks node level.
 * Guarantees React Flow handles, branch labels, status badges, and focus states
 * are never clipped by custom SVG shapes.
 */
export function BaseNode({
  node,
  width,
  height,
  selected,
  status,
  durationMs,
  attempts,
  errorMessage,
  errorIssues = [],
  isUnsupported = false,
  unsupportedText,
  slowHint,
  belowLabel,
  controls,
  shapeSvg,
  children,
  inHandles = [],
  outHandles = [],
  renderHandles = true,
  statusPosition = 'top-right',
}: BaseNodeProps) {
  const isSkipped = status === 'skipped';
  const statusStyle = status ? NODE_STATUS_STYLE[status] : null;
  const activeError = errorMessage || (!status && errorIssues.length > 0 ? errorIssues[0].message : null);

  return (
    <div
      data-testid={`node-${node.id}`}
      data-status={status || 'idle'}
      className="group relative flex flex-col items-center select-none"
      style={{
        width,
        opacity: isSkipped ? 0.45 : 1,
        transition: 'opacity 150ms ease, transform 150ms ease',
      }}
    >
      {/* Geometric shape container (exact dimensions, never overflow-hidden so handles stay crisp) */}
      <div
        className={`relative transition-transform duration-150 ${status === 'running' ? 'status-running' : ''}`}
        style={{
          width,
          height,
          filter: selected
            ? 'drop-shadow(0 0 0 rgba(0,0,0,0)) drop-shadow(0 6px 16px rgba(15, 23, 42, 0.14))'
            : 'drop-shadow(0 2px 6px rgba(15, 23, 42, 0.08))',
        }}
      >
        {/* SVG silhouette & crisp thin border */}
        <div className="pointer-events-none absolute inset-0">{shapeSvg}</div>

        {/* Inner content */}
        <div className="relative z-10 h-full w-full">{children}</div>

        {/* Execution / validation status indicator */}
        <NodeStatusIndicator
          status={status}
          errorCount={errorIssues.length}
          isUnsupported={isUnsupported}
          position={statusPosition}
        />

        {/* Input handles positioned on exact visible left edge */}
        {renderHandles &&
          inHandles.map((h) => (
            <div key={`in-${h.port}`}>
              <Handle
                type="target"
                position={Position.Left}
                id={h.port}
                style={{
                  top: h.topPx,
                  left: 0,
                  background: h.color || 'var(--node-handle-fill)',
                }}
              />
              {h.label && (
                <span
                  className="pointer-events-none absolute right-full mr-2 -translate-y-1/2 whitespace-nowrap text-[10px] font-medium text-[var(--text-muted)]"
                  style={{ top: h.topPx }}
                >
                  {h.label}
                </span>
              )}
            </div>
          ))}

        {/* Output handles positioned on exact visible right edge */}
        {renderHandles &&
          outHandles.map((h) => {
            const portColor = h.color || PORT_COLOR[h.port];
            return (
              <div key={`out-${h.port}`}>
                <Handle
                  type="source"
                  position={Position.Right}
                  id={h.port}
                  style={{
                    top: h.topPx,
                    right: 0,
                    background: portColor || 'var(--node-handle-fill)',
                  }}
                />
                {h.label && (
                  <span
                    className="pointer-events-none absolute left-full ml-2.5 -translate-y-1/2 whitespace-nowrap text-[10.5px] font-medium tracking-tight"
                    style={{
                      top: h.topPx,
                      color: portColor || 'var(--text-secondary)',
                    }}
                  >
                    {h.label}
                  </span>
                )}
              </div>
            );
          })}
      </div>

      {/* External node label below compact Level 1 / Level 2 shapes */}
      {belowLabel && (
        <div className="mt-2 flex max-w-[136px] flex-col items-center text-center">
          <span
            className="max-w-[132px] truncate text-[11.5px] font-medium leading-tight tracking-tight text-[var(--text-primary)]"
            title={belowLabel}
          >
            {belowLabel}
          </span>
        </div>
      )}

      {/* Subtle runtime duration chip when an execution exists */}
      {statusStyle && durationMs != null && status !== 'pending' && status !== 'skipped' && (
        <span className="mt-1 inline-flex items-center gap-1 font-mono text-[9.5px] tabular-nums text-[var(--text-muted)]">
          <Clock size={9} />
          {formatDuration(durationMs)}
          {attempts && attempts > 1 ? ` · ${attempts}x` : ''}
        </span>
      )}

      {/* Interactive trigger/approval controls cleanly anchored below */}
      {controls && <div className="mt-2 w-max max-w-[236px]">{controls}</div>}

      {/* Concise contextual warning/error/slow-hint callout below the shape */}
      {(isUnsupported || activeError || slowHint) && (
        <div className="mt-1.5 w-max max-w-[220px] space-y-1">
          {isUnsupported && unsupportedText && (
            <p className="flex items-start gap-1 rounded-md border border-amber-500/30 bg-[var(--node-surface)] px-2 py-1 text-[10px] leading-snug text-[var(--warning)] shadow-sm">
              <AlertTriangle size={11} className="mt-0.5 flex-shrink-0" />
              <span>{unsupportedText}</span>
            </p>
          )}
          {activeError && (
            <p
              className="line-clamp-2 rounded-md border border-rose-500/30 bg-[var(--node-surface)] px-2 py-1 text-[10px] leading-snug text-[var(--danger)] shadow-sm"
              title={activeError}
            >
              {activeError}
            </p>
          )}
          {slowHint && (
            <p
              className="rounded-md border border-amber-500/30 bg-[var(--node-surface)] px-2 py-1 text-[10px] leading-snug text-[var(--warning)] shadow-sm"
              data-testid="slow-hint"
            >
              {slowHint}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
