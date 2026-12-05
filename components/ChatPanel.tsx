'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Blocks,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Loader2,
  PanelLeftClose,
  Send,
  Sparkles,
  Undo2,
  Wand2,
} from 'lucide-react';

import { AppLogo, formatToolkitLabel } from '@/components/editor/AppLogos';
import { api } from '@/lib/api';
import type { ClarificationQuestion, WorkflowDefinition, WorkflowResponse } from '@/types/workflow';

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  workflow?: WorkflowResponse;
  /** Original prompt that triggered this clarification card (used when user approves options). */
  sourcePrompt?: string;
  /** Once submitted, stores the approved answers so the card switches to a compact summary. */
  approvedAnswers?: Record<string, string | string[]>;
  /** Canvas before this assistant turn was applied, so Undo restores it. */
  before?: WorkflowDefinition | null;
  undone?: boolean;
  error?: boolean;
}

const STARTER_PROMPTS = [
  {
    label: 'Automate my CRM',
    prompt: 'Automate my CRM for inbound leads and follow-ups',
  },
  {
    label: 'Support triage (Slack + Jira)',
    prompt: 'When a support form is submitted, classify urgency with Gemini AI, create a Jira issue for high-priority bugs, and notify #support in Slack',
  },
  {
    label: 'AI Research & Notion brief',
    prompt: 'Build a chat-triggered AI Agent with Google Search that researches any company and saves an executive brief to Notion',
  },
  {
    label: 'Approval-gated outreach',
    prompt: 'When a webhook receives a qualified lead, draft a personalized outreach email with Gemini AI, pause for Human Approval, and send via Gmail if approved',
  },
];

function initialSelectionsFor(questions: ClarificationQuestion[]): Record<string, string[]> {
  const init: Record<string, string[]> = {};
  for (const q of Array.isArray(questions) ? questions : []) {
    const opts = Array.isArray(q?.options) ? q.options : [];
    const rec = opts.find((o) => o?.recommended);
    init[q.id] = rec ? [rec.label] : opts[0] ? [opts[0].label] : [];
  }
  return init;
}

function ClarificationCard({
  intro,
  questions,
  approvedAnswers,
  disabled,
  onApprove,
  onSkip,
}: {
  intro?: string | null;
  questions: ClarificationQuestion[];
  approvedAnswers?: Record<string, string | string[]>;
  disabled: boolean;
  onApprove: (answers: Record<string, string | string[]>) => void;
  onSkip: () => void;
}) {
  const safeQuestions = Array.isArray(questions) ? questions : [];
  const [selected, setSelected] = useState<Record<string, string[]>>(() => initialSelectionsFor(safeQuestions));
  const [customByQ, setCustomByQ] = useState<Record<string, string>>({});

  // Compact read-only summary after the user has approved their selections
  if (approvedAnswers) {
    const entries = Object.entries(approvedAnswers);
    return (
      <div className="space-y-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3 text-xs">
        <p className="flex items-center gap-1.5 font-medium text-[var(--success)]">
          <CheckCircle2 size={13} />
          Requirements confirmed
        </p>
        {entries.length > 0 && (
          <dl className="space-y-1 text-[11px] text-[var(--text-secondary)]">
            {entries.map(([qText, val]) => (
              <div key={qText} className="leading-snug">
                <dt className="inline font-medium text-[var(--text-primary)]">{qText}: </dt>
                <dd className="inline">{Array.isArray(val) ? val.join(', ') : val}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    );
  }

  const toggleOption = (q: ClarificationQuestion, label: string) => {
    setSelected((prev) => {
      const current = prev[q.id] || [];
      if (q.multi_select) {
        const next = current.includes(label) ? current.filter((x) => x !== label) : [...current, label];
        return { ...prev, [q.id]: next };
      }
      return { ...prev, [q.id]: [label] };
    });
  };

  const handleSubmit = () => {
    const payload: Record<string, string | string[]> = {};
    for (const q of safeQuestions) {
      const picks = [...(selected[q.id] || [])];
      const custom = (customByQ[q.id] || '').trim();
      if (custom) {
        if (q.multi_select) picks.push(custom);
        else {
          payload[q.question] = custom;
          continue;
        }
      }
      if (picks.length > 0) {
        payload[q.question] = q.multi_select ? picks : picks[0];
      }
    }
    onApprove(payload);
  };

  return (
    <div
      className="space-y-3 rounded-xl border border-indigo-400/30 bg-[var(--surface)] p-3 text-xs shadow-sm"
      data-testid="clarification-card"
    >
      {intro && <p className="leading-relaxed text-[var(--text-primary)]">{intro}</p>}

      <div className="space-y-3">
        {safeQuestions.map((q, qIdx) => {
          const picks = selected[q.id] || [];
          const opts = Array.isArray(q?.options) ? q.options : [];
          return (
            <div key={q.id || qIdx} className="space-y-1.5 border-t border-[var(--border)] pt-2.5 first:border-t-0 first:pt-0">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-[11.5px] font-semibold leading-snug text-[var(--text-primary)]">
                  {qIdx + 1}. {q.question}
                </p>
                {q.multi_select && (
                  <span className="flex-shrink-0 text-[10px] text-[var(--text-muted)]">Multi-select</span>
                )}
              </div>

              <div className="space-y-1">
                {opts.map((opt) => {
                  const isPicked = picks.includes(opt.label);
                  return (
                    <button
                      key={opt.id || opt.label}
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleOption(q, opt.label)}
                      className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                        isPicked
                          ? 'border-indigo-500/60 bg-indigo-500/10 text-[var(--text-primary)]'
                          : 'border-[var(--border)] bg-[var(--surface-sunken)]/45 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center border ${
                          q.multi_select ? 'rounded' : 'rounded-full'
                        } ${
                          isPicked
                            ? 'border-indigo-500 bg-indigo-500 text-white'
                            : 'border-[var(--border-strong)] bg-[var(--surface)]'
                        }`}
                      >
                        {isPicked && <Check size={9} strokeWidth={3} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-medium leading-tight">
                          <span>{opt.label}</span>
                          {opt.recommended && (
                            <span className="text-[9.5px] font-semibold text-indigo-500">· Recommended</span>
                          )}
                        </span>
                        {opt.description && (
                          <span className="mt-0.5 block text-[10.5px] leading-snug text-[var(--text-muted)]">
                            {opt.description}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                disabled={disabled}
                aria-label={`Custom answer for ${q.question}`}
                placeholder="Or type custom details…"
                className="field py-1 text-[11px]"
                value={customByQ[q.id] || ''}
                onChange={(e) => setCustomByQ((prev) => ({ ...prev, [q.id]: e.target.value }))}
              />
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-2 border-t border-[var(--border)] pt-2.5">
        <button
          type="button"
          disabled={disabled}
          onClick={handleSubmit}
          className="btn-primary flex flex-1 items-center justify-center gap-1.5 py-2 text-xs"
          data-testid="approve-clarification"
        >
          <Wand2 size={12} />
          Approve &amp; Build Workflow
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onSkip}
          className="btn-ghost whitespace-nowrap px-2.5 py-2 text-[11px]"
        >
          Use Defaults
        </button>
      </div>
    </div>
  );
}

/** One assistant reply card for a built or modified workflow. */
function ReplyCard({
  wf,
  undone,
  onUndo,
  onOpenComposio,
}: {
  wf: WorkflowResponse;
  undone?: boolean;
  onUndo?: () => void;
  onOpenComposio?: () => void;
}) {
  const [showDetails, setShowDetails] = useState(false);
  const design = wf.design;
  const readiness = wf.execution_readiness;
  const setup = Array.isArray(readiness?.needs_setup) ? readiness!.needs_setup : [];
  const blocking = Array.isArray(readiness?.issues) ? readiness!.issues : [];
  const changes = Array.isArray(wf.changes_made) ? wf.changes_made : [];
  const apps = Array.isArray(wf.composio_apps_used) ? wf.composio_apps_used : [];
  const assumptions = Array.isArray(design?.assumptions) ? design!.assumptions : [];
  const limitations = Array.isArray(design?.limitations) ? design!.limitations : [];
  const nodesCount = Array.isArray(wf.nodes) ? wf.nodes.length : 0;
  const edgesCount = Array.isArray(wf.edges) ? wf.edges.length : 0;
  const hasDetails = Boolean(
    design && (design.trigger || assumptions.length > 0 || limitations.length > 0),
  );

  return (
    <div className="space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-500">
            {wf.mode === 'update' ? 'Workflow Modified' : 'Workflow Designed'}
          </p>
          <p className="mt-0.5 text-[12.5px] font-semibold leading-snug text-[var(--text-primary)]">
            {wf.workflow_name || 'Generated Workflow'}
          </p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
            {design?.goal || wf.description}
          </p>
        </div>
        {onUndo && (
          <button
            type="button"
            className="btn-ghost flex flex-shrink-0 items-center gap-1 px-2 py-1 text-[10.5px]"
            onClick={onUndo}
            disabled={undone}
            title="Restore the canvas as it was before this change"
          >
            <Undo2 size={11} />
            {undone ? 'Undone' : 'Undo'}
          </button>
        )}
      </div>

      {/* Surgical Change Log (Update Mode) */}
      {changes.length > 0 && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2">
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Changes Applied
          </p>
          <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-[var(--text-secondary)]">
            {changes.map((c, idx) => (
              <li key={idx}>{c}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Connected External Apps Used (with real brand logos) */}
      {apps.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2">
          <div className="flex flex-wrap items-center gap-2">
            {apps.map((slug) => (
              <span key={slug} className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-primary)]">
                <AppLogo slug={slug} size={15} />
                {formatToolkitLabel(slug)}
              </span>
            ))}
          </div>
          {onOpenComposio && (
            <button
              type="button"
              onClick={onOpenComposio}
              className="inline-flex items-center gap-1 text-[10.5px] font-medium text-indigo-500 hover:underline"
            >
              <Blocks size={11} />
              Connect Apps
            </button>
          )}
        </div>
      )}

      {/* Status & Node Count Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="flex items-center gap-1.5">
          {blocking.length > 0 ? (
            <span className="flex items-center gap-1 font-medium text-[var(--danger)]">
              <CircleAlert size={12} />
              {blocking.length} issue{blocking.length === 1 ? '' : 's'} to fix
            </span>
          ) : setup.length > 0 ? (
            <span className="flex items-center gap-1 font-medium text-[var(--warning)]">
              <AlertTriangle size={12} />
              Add credentials before Run
            </span>
          ) : (
            <span className="flex items-center gap-1 font-medium text-[var(--success)]">
              <CheckCircle2 size={12} />
              Validated &amp; ready
            </span>
          )}
        </span>
        <span className="font-mono text-[10.5px] tabular-nums text-[var(--text-muted)]">
          {nodesCount} nodes · {edgesCount} edges
          {wf.correction_attempts ? ` · auto-fixed` : ''}
        </span>
      </div>

      {hasDetails && (
        <div className="border-t border-[var(--border)] pt-2">
          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            className="flex items-center gap-1 text-[10.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            {showDetails ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
            Design notes
          </button>
          {showDetails && design && (
            <div className="mt-2 space-y-1.5 text-[11px] text-[var(--text-secondary)]">
              {design.trigger && (
                <p>
                  <span className="font-medium text-[var(--text-primary)]">Trigger: </span>
                  {design.trigger}
                </p>
              )}
              {assumptions.length > 0 && (
                <div>
                  <p className="font-medium text-[var(--text-primary)]">Assumptions</p>
                  <ul className="list-disc space-y-0.5 pl-4">
                    {assumptions.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}
              {limitations.length > 0 && (
                <div>
                  <p className="font-medium text-[var(--warning)]">Notes</p>
                  <ul className="list-disc space-y-0.5 pl-4">
                    {limitations.map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ChatPanel({
  onWorkflowGenerated,
  getCurrent,
  onRestore,
  onClose,
  onCollapse,
  onOpenComposio,
}: {
  onWorkflowGenerated: (wf: WorkflowResponse) => void;
  /** The workflow currently on the canvas (null when empty); sent so follow-ups modify it. */
  getCurrent?: () => WorkflowDefinition | null;
  /** Restore a previous canvas snapshot (Undo). */
  onRestore?: (def: WorkflowDefinition | null) => void;
  onClose?: () => void;
  onCollapse?: () => void;
  onOpenComposio?: () => void;
}) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingText, setLoadingText] = useState('Designing workflow…');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, loading]);

  const hasCanvasWorkflow = useMemo(() => {
    const cur = getCurrent?.();
    const nLen = Array.isArray(cur?.nodes) ? cur!.nodes.length : 0;
    const eLen = Array.isArray(cur?.edges) ? cur!.edges.length : 0;
    return Boolean(cur && (nLen >= 2 || eLen >= 1));
  }, [getCurrent, turns]);

  const runDesign = async (
    text: string,
    opts: {
      forceBuild?: boolean;
      clarificationAnswers?: Record<string, string | string[]> | null;
      echoUserText?: string;
      lockTurnId?: string;
    } = {},
  ) => {
    const clean = text.trim();
    if (!clean || loading) return;

    const history = turns.filter((t) => t.role === 'user').map((t) => t.text);
    const before = getCurrent ? getCurrent() : null;

    if (opts.lockTurnId && opts.clarificationAnswers) {
      setTurns((prev) =>
        prev.map((t) =>
          t.id === opts.lockTurnId ? { ...t, approvedAnswers: opts.clarificationAnswers! } : t,
        ),
      );
    } else if (opts.echoUserText !== undefined) {
      setTurns((prev) => [...prev, { id: `u_${Date.now()}`, role: 'user', text: opts.echoUserText! }]);
    } else {
      setTurns((prev) => [...prev, { id: `u_${Date.now()}`, role: 'user', text: clean }]);
    }

    setLoadingText(
      opts.forceBuild || opts.clarificationAnswers
        ? 'Building & validating your workflow…'
        : hasCanvasWorkflow
          ? 'Updating your workflow…'
          : 'Analyzing requirements…',
    );
    setLoading(true);

    try {
      const wf = await api.generate(clean, {
        history,
        currentWorkflow: before,
        forceBuild: opts.forceBuild,
        clarificationAnswers: opts.clarificationAnswers ?? null,
      });

      const needsClarification = Boolean(
        wf.clarification_required && Array.isArray(wf.clarification_questions) && wf.clarification_questions.length > 0,
      );

      setTurns((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: needsClarification
            ? wf.clarification_intro || 'Confirm a few options before I build.'
            : wf.review_summary || wf.description || `Built "${wf.workflow_name}".`,
          workflow: wf,
          sourcePrompt: clean,
          before: needsClarification ? undefined : before,
        },
      ]);

      // Only push onto canvas once an actual workflow is built (not during MCQ clarification)
      if (!needsClarification) {
        onWorkflowGenerated(wf);
      }
    } catch (err: any) {
      setTurns((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          text: err?.message || 'Could not generate a workflow. Please try again.',
          error: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const send = () => {
    const clean = prompt.trim();
    if (!clean || loading) return;
    setPrompt('');
    void runDesign(clean);
  };

  const undo = (turnId: string) => {
    const target = turns.find((t) => t.id === turnId);
    if (!target || target.undone || !onRestore) return;
    onRestore(target.before ?? null);
    setTurns((t) => t.map((x) => (x.id === turnId ? { ...x, undone: true } : x)));
  };

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-tint/[0.06] px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent-light)] text-indigo-500">
            <Sparkles size={14} />
          </span>
          <div>
            <p className="text-xs font-semibold tracking-tight text-[var(--text-primary)]">AI Workflow Designer</p>
            <p className="text-[10.5px] text-[var(--text-muted)]">
              {hasCanvasWorkflow ? 'Prompt to modify or rebuild' : 'Describe any automation or CRM flow'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-0.5">
          {onClose && (
            <button
              onClick={onClose}
              className="btn-ghost flex items-center gap-1 px-2 py-1 text-[11px]"
              title="Back to the node library"
            >
              <ArrowLeft size={12} /> Nodes
            </button>
          )}
          {onCollapse && (
            <button onClick={onCollapse} className="btn-icon" title="Hide panel" aria-label="Hide panel">
              <PanelLeftClose size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Conversation Stream */}
      <div className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3.5">
        {turns.length === 0 && (
          <div className="space-y-3">
            <div className="rounded-xl border border-dashed border-tint/[0.12] bg-tint/[0.02] p-3.5 text-xs text-[var(--text-secondary)]">
              <p className="font-semibold text-[var(--text-primary)]">
                {hasCanvasWorkflow ? 'Modify this workflow by prompt' : 'Build any workflow from a prompt'}
              </p>
              <p className="mt-1 leading-relaxed text-[var(--text-muted)]">
                {hasCanvasWorkflow
                  ? 'Ask to add Composio apps, insert approval gates, change conditions, or attach new tools to your AI Agent.'
                  : 'Tell me what to automate. If details are missing, I will ask quick multiple-choice questions before generating a validated workflow.'}
              </p>
            </div>

            <div className="space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {hasCanvasWorkflow ? 'Try a modification' : 'Try a workflow prompt'}
              </p>
              {(hasCanvasWorkflow
                ? [
                    { label: 'Add Human Approval gate', prompt: 'Add a Human Approval step before the final notification or external write action' },
                    { label: 'Log results to Google Sheets', prompt: 'Also append the processed results to a Google Sheet using Composio' },
                    { label: 'Send Slack alert on completion', prompt: 'Add a Slack channel notification to #ops at the end of the workflow' },
                  ]
                : STARTER_PROMPTS
              ).map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={loading}
                  onClick={() => void runDesign(item.prompt)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)]/50 px-3 py-2 text-left text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:border-indigo-400/40 hover:bg-[var(--surface)] hover:text-[var(--text-primary)]"
                >
                  <span className="truncate">{item.label}</span>
                  <ChevronRight size={12} className="flex-shrink-0 text-[var(--text-muted)]" />
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((turn) => (
          <div key={turn.id} className={`flex flex-col ${turn.role === 'user' ? 'items-end' : 'items-start'}`}>
            {turn.role === 'user' ? (
              <div className="max-w-[92%] rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 px-3 py-2 text-xs leading-relaxed text-white shadow-sm">
                <p className="whitespace-pre-wrap">{turn.text}</p>
              </div>
            ) : turn.workflow?.clarification_required && turn.workflow.clarification_questions?.length ? (
              <div className="w-full">
                <ClarificationCard
                  intro={turn.workflow.clarification_intro}
                  questions={turn.workflow.clarification_questions}
                  approvedAnswers={turn.approvedAnswers}
                  disabled={loading}
                  onApprove={(answers) =>
                    void runDesign(turn.sourcePrompt || 'Build workflow', {
                      forceBuild: true,
                      clarificationAnswers: answers,
                      lockTurnId: turn.id,
                    })
                  }
                  onSkip={() =>
                    void runDesign(turn.sourcePrompt || 'Build workflow', {
                      forceBuild: true,
                      clarificationAnswers: { Defaults: 'Use recommended options' },
                      lockTurnId: turn.id,
                    })
                  }
                />
              </div>
            ) : (
              <div
                className={`w-full rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${
                  turn.error
                    ? 'border-rose-500/30 bg-rose-500/10 text-[var(--danger)]'
                    : 'border-[var(--border)] bg-[var(--surface-sunken)]/55 text-[var(--text-primary)]'
                }`}
              >
                {turn.workflow ? (
                  <ReplyCard
                    wf={turn.workflow}
                    undone={turn.undone}
                    onUndo={onRestore ? () => undo(turn.id) : undefined}
                    onOpenComposio={onOpenComposio}
                  />
                ) : (
                  <p className="whitespace-pre-wrap">{turn.text}</p>
                )}
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)]/50 px-3 py-2.5 text-xs text-[var(--text-secondary)]">
            <Loader2 size={13} className="animate-spin text-indigo-500" />
            <span>{loadingText}</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Prompt Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="border-t border-tint/[0.06] p-2.5"
      >
        <div className="flex items-end gap-1.5 rounded-xl border border-tint/[0.1] bg-[var(--surface-sunken)] p-1.5 focus-within:border-indigo-400/50">
          <textarea
            rows={2}
            aria-label="Describe a workflow or modification"
            className="flex-1 resize-none bg-transparent px-1.5 py-1 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            placeholder={
              hasCanvasWorkflow
                ? 'Modify this workflow (e.g. "Add approval before email" or "Replace Slack with HubSpot")…'
                : 'Describe what you want to automate…'
            }
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button
            type="submit"
            disabled={loading || !prompt.trim()}
            className="btn-primary h-8 w-8 flex-shrink-0 justify-center p-0"
            title="Send prompt"
            aria-label="Send prompt"
          >
            <Send size={13} />
          </button>
        </div>
      </form>
    </div>
  );
}
