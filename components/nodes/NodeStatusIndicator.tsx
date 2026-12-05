'use client';

import { AlertTriangle, CheckCircle2, Clock, Loader2, XCircle } from 'lucide-react';
import type { NodeRunStatus } from '@/types/workflow';

export interface NodeStatusIndicatorProps {
  status?: NodeRunStatus | null;
  errorCount?: number;
  isUnsupported?: boolean;
  /** Optional placement offset so chamfered corners never collide with the badge. */
  position?: 'top-right' | 'top-left';
}

/**
 * Accessible execution & validation status indicator combining color + iconography.
 * Mounted outside clipped shape paths so it is always sharp and unobstructed.
 */
export function NodeStatusIndicator({
  status,
  errorCount = 0,
  isUnsupported = false,
  position = 'top-right',
}: NodeStatusIndicatorProps) {
  const posClass = position === 'top-left' ? '-left-2 -top-2' : '-right-2 -top-2';

  if (status === 'running') {
    return (
      <span
        data-testid="node-status"
        aria-label="Running"
        title="Running"
        className={`pointer-events-none absolute ${posClass} z-20 flex h-5 w-5 items-center justify-center rounded-full border border-[var(--node-surface)] bg-[var(--st-running)] text-white shadow-sm`}
      >
        <Loader2 size={11} className="animate-spin" strokeWidth={2.5} />
      </span>
    );
  }

  if (status === 'success') {
    return (
      <span
        data-testid="node-status"
        aria-label="Completed"
        title="Completed"
        className={`pointer-events-none absolute ${posClass} z-20 flex h-5 w-5 items-center justify-center rounded-full border border-[var(--node-surface)] bg-[var(--success)] text-white shadow-sm`}
      >
        <CheckCircle2 size={11} strokeWidth={2.5} />
      </span>
    );
  }

  if (status === 'failed') {
    return (
      <span
        data-testid="node-status"
        aria-label="Failed"
        title="Failed"
        className={`pointer-events-none absolute ${posClass} z-20 flex h-5 w-5 items-center justify-center rounded-full border border-[var(--node-surface)] bg-[var(--danger)] text-white shadow-sm`}
      >
        <XCircle size={11} strokeWidth={2.5} />
      </span>
    );
  }

  if (status === 'waiting') {
    return (
      <span
        data-testid="node-status"
        aria-label="Waiting"
        title="Waiting"
        className={`pointer-events-none absolute ${posClass} z-20 flex h-5 w-5 items-center justify-center rounded-full border border-[var(--node-surface)] bg-[var(--warning)] text-white shadow-sm`}
      >
        <Clock size={11} strokeWidth={2.5} />
      </span>
    );
  }

  if (errorCount > 0 || isUnsupported) {
    const label = isUnsupported ? 'Unsupported node' : `${errorCount} configuration problem${errorCount > 1 ? 's' : ''}`;
    return (
      <span
        data-testid="node-status"
        aria-label={label}
        title={label}
        className={`pointer-events-none absolute ${posClass} z-20 flex h-5 w-5 items-center justify-center rounded-full border border-[var(--node-surface)] bg-[var(--danger)] text-white shadow-sm`}
      >
        <AlertTriangle size={11} strokeWidth={2.5} />
      </span>
    );
  }

  return null;
}
