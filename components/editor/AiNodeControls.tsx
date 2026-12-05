'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Blocks,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Database,
  ExternalLink,
  Globe,
  Loader2,
  Play,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';

import { JsonSchemaEditor } from '@/components/editor/advancedFields';
import { AppLogo, formatToolkitLabel, inferToolkitSlug } from '@/components/editor/AppLogos';
import { ExpressionInput, KeyValueEditor } from '@/components/editor/fields';
import { api } from '@/lib/api';
import type {
  AIModelInfo,
  AIProviderInfo,
  AiModelTestResult,
  AiNodeTestResult,
  ComposioAction,
  ComposioStatusResponse,
  ComposioToolkit,
  CredentialSummary,
  CustomHttpTool,
  WorkflowNode,
} from '@/types/workflow';

/* ---------------- Helpers ---------------- */

const FALLBACK_GEMINI_MODELS: Pick<AIModelInfo, 'model' | 'label' | 'tier' | 'recommended'>[] = [
  { model: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', tier: 'free', recommended: true },
  { model: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite', tier: 'free', recommended: false },
  { model: 'gemini-3-flash-preview', label: 'Gemini 3 Flash', tier: 'free', recommended: false },
  { model: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', tier: 'free', recommended: false },
  { model: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite', tier: 'free', recommended: false },
  { model: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', tier: 'free', recommended: false },
  { model: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', tier: 'free', recommended: false },
  { model: 'gemma-4-31b-it', label: 'Gemma 4 31B', tier: 'free', recommended: false },
  { model: 'gemma-4-26b-a4b-it', label: 'Gemma 4 26B', tier: 'free', recommended: false },
];

function getThinkingOptionsForModel(modelId: string): { value: string; label: string }[] | null {
  const m = (modelId || '').toLowerCase();
  if (m.startsWith('gemini-4-hydrogen')) {
    return [
      { value: 'LOW', label: 'Low — fastest' },
      { value: 'MEDIUM', label: 'Medium — balanced' },
      { value: 'HIGH', label: 'High — deep reasoning' },
      { value: 'XHIGH', label: 'Extra High — max depth' },
    ];
  }
  if (m.startsWith('gemini-3')) {
    return [
      { value: 'MINIMAL', label: 'Minimal — lowest latency' },
      { value: 'LOW', label: 'Low — fast reasoning' },
      { value: 'MEDIUM', label: 'Medium — balanced' },
      { value: 'HIGH', label: 'High — thorough' },
    ];
  }
  return null;
}

/** Turn `NOTION_CREATE_NOTION_PAGE` into `Create Notion Page`. */
function formatActionDisplayName(slug: string, toolkitSlug: string): string {
  const clean = slug.toUpperCase();
  const prefix = `${toolkitSlug.toUpperCase()}_`;
  const withoutPrefix = clean.startsWith(prefix) ? clean.slice(prefix.length) : clean;
  const words = withoutPrefix
    .split('_')
    .filter(Boolean)
    .map((w) => (w.length <= 2 ? w.toUpperCase() : w.charAt(0) + w.slice(1).toLowerCase()));
  return words.join(' ') || slug;
}

/* ---------------- Shared Section Card ---------------- */

function Section({
  title,
  subtitle,
  icon,
  defaultOpen = true,
  badge,
  children,
}: {
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  defaultOpen?: boolean;
  badge?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)]/50">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left transition-colors hover:bg-tint/[0.03]"
        aria-expanded={open}
      >
        <span className="text-[var(--text-muted)]">{open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</span>
        <span className="text-indigo-500">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12px] font-semibold text-[var(--text-primary)]">{title}</span>
          {subtitle && <span className="block truncate text-[10px] text-[var(--text-muted)]">{subtitle}</span>}
        </span>
        {badge && (
          <span className="flex-shrink-0 font-mono text-[10px] text-[var(--text-muted)]">{badge}</span>
        )}
      </button>
      {open && <div className="space-y-3 border-t border-[var(--border)] px-3 py-3">{children}</div>}
    </div>
  );
}

/* ---------------- Free-Tier Model & API Credential Selector ---------------- */

function GeminiModelSelect({
  value,
  onChange,
  providers,
  credentials,
  optional = false,
  compact = false,
}: {
  value: Record<string, any> | null | undefined;
  onChange: (next: Record<string, any> | null) => void;
  providers: AIProviderInfo[];
  credentials: CredentialSummary[];
  optional?: boolean;
  compact?: boolean;
}) {
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<AiModelTestResult | null>(null);
  const [customMode, setCustomMode] = useState(false);

  const geminiProvider = providers.find((p) => p.id === 'gemini');
  const models = geminiProvider?.models?.length ? geminiProvider.models : FALLBACK_GEMINI_MODELS;
  const geminiCreds = credentials.filter((c) => c.type === 'gemini_api_key');

  const enabled = !optional || Boolean(value && value.model);
  const current = value || {
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    thinking_level: 'MEDIUM',
    max_output_tokens: 4096,
    seed: null,
  };
  const currentModel = String(current.model || 'gemini-4-hydrogen').trim();
  const isKnownModel = models.some((m) => m.model === currentModel);
  const thinkingChoices = getThinkingOptionsForModel(currentModel);

  const patch = (p: Record<string, any>) => {
    onChange({ provider: 'gemini', ...current, ...p });
  };

  const runLiveTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testAiModel({
        model: currentModel,
        thinking_level: thinkingChoices ? current.thinking_level || 'LOW' : undefined,
        credential_id: current.credential_id || null,
      });
      setTestResult(res);
    } catch (err: any) {
      setTestResult({ ok: false, model: currentModel, latency_ms: 0, error: err?.message || 'Test failed.' });
    } finally {
      setTesting(false);
    }
  };

  if (optional && !enabled) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-[var(--border)] px-3 py-2">
        <span className="text-[11px] text-[var(--text-muted)]">No fallback model configured</span>
        <button
          type="button"
          className="btn-ghost px-2 py-1 text-[11px]"
          onClick={() =>
            onChange({
              provider: 'gemini',
              model: 'gemini-3.5-flash-lite',
              thinking_level: 'LOW',
              max_output_tokens: 2048,
            })
          }
        >
          <Plus size={11} /> Add Fallback
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <label className="label">{optional ? 'Fallback Model (Free Tier)' : 'Gemini Model (Free Tier)'}</label>
          <select
            aria-label={optional ? 'Fallback Gemini model' : 'Gemini model'}
            className="field"
            value={customMode || !isKnownModel ? '__custom__' : currentModel}
            onChange={(e) => {
              const val = e.target.value;
              setTestResult(null);
              if (val === '__custom__') {
                setCustomMode(true);
                return;
              }
              setCustomMode(false);
              const nextThinking = getThinkingOptionsForModel(val);
              const keepThinking =
                nextThinking && nextThinking.some((o) => o.value === current.thinking_level)
                  ? current.thinking_level
                  : nextThinking
                    ? nextThinking[0].value
                    : null;
              patch({ model: val, thinking_level: keepThinking });
            }}
          >
            {models.map((m) => (
              <option key={m.model} value={m.model}>
                {m.label}
                {m.recommended ? ' (Recommended)' : ''}
              </option>
            ))}
            <option value="__custom__">Custom free-tier model ID…</option>
          </select>
        </div>

        {!compact && (
          <button
            type="button"
            className="btn-ghost h-[34px] flex-shrink-0 px-2.5 text-[11px]"
            onClick={() => void runLiveTest()}
            disabled={testing}
            title="Send a fast live ping to verify your API key and quota on this model"
          >
            {testing ? <Loader2 size={12} className="animate-spin" /> : <Play size={11} />}
            {testing ? 'Testing…' : 'Test'}
          </button>
        )}

        {optional && (
          <button
            type="button"
            className="btn-ghost h-[34px] flex-shrink-0 px-2 text-[11px] text-[var(--danger)]"
            onClick={() => onChange(null)}
            title="Remove fallback model"
          >
            <X size={13} />
          </button>
        )}
      </div>

      {(customMode || !isKnownModel) && (
        <div>
          <label className="label">Custom Gemini Model ID</label>
          <input
            type="text"
            className="field font-mono text-xs"
            placeholder="e.g. gemini-3.5-flash-lite"
            value={currentModel}
            onChange={(e) => patch({ model: e.target.value })}
          />
        </div>
      )}

      {!compact && (
        <div>
          <label className="label">Gemini API Credential</label>
          <select
            aria-label="Gemini API credential"
            className="field"
            value={
              current.credential_id && geminiCreds.some((c) => c.id === current.credential_id)
                ? current.credential_id
                : ''
            }
            onChange={(e) => {
              setTestResult(null);
              patch({ credential_id: e.target.value || null });
            }}
          >
            <option value="">
              {geminiCreds.length > 0
                ? `Auto — ${geminiCreds[0].name}${geminiCreds[0].hints?.api_key ? ` (${geminiCreds[0].hints.api_key})` : ''}`
                : 'Auto (Workspace default key)'}
            </option>
            {geminiCreds.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.hints?.api_key ? ` (${c.hints.api_key})` : ''}
              </option>
            ))}
          </select>
          {geminiCreds.length === 0 && (
            <p className="mt-1 text-[10.5px] text-[var(--text-muted)]">
              Add your free Gemini API key in <strong>Credentials</strong> (top bar) to select it here.
            </p>
          )}
        </div>
      )}

      {thinkingChoices && !compact && (
        <div>
          <label className="label">Thinking Depth</label>
          <select
            aria-label="Thinking depth"
            className="field"
            value={current.thinking_level || thinkingChoices[0].value}
            onChange={(e) => patch({ thinking_level: e.target.value })}
          >
            {thinkingChoices.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {testResult && (
        <div
          className={`rounded-lg border px-2.5 py-2 text-[11px] leading-relaxed ${
            testResult.ok
              ? 'border-emerald-500/30 bg-emerald-500/10 text-[var(--success)]'
              : 'border-rose-500/30 bg-rose-500/10 text-[var(--danger)]'
          }`}
        >
          {testResult.ok ? (
            <span className="flex items-center gap-1.5">
              <CheckCircle2 size={12} className="flex-shrink-0" />
              <span>
                Connected to <strong>{testResult.model}</strong> ({testResult.latency_ms}ms)
              </span>
            </span>
          ) : (
            <span>{testResult.error}</span>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- Inline Step Tester (Inside Advanced) ---------------- */

function StepTester({
  workflowId,
  node,
  defaultPrompt,
  label = 'Test Step Live',
}: {
  workflowId: string | null;
  node: WorkflowNode;
  defaultPrompt: string;
  label?: string;
}) {
  const [sampleMsg, setSampleMsg] = useState(defaultPrompt);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<AiNodeTestResult | null>(null);

  const runTest = async () => {
    setRunning(true);
    setResult(null);
    try {
      const res = await api.testAiNode({
        node,
        workflow_id: workflowId || undefined,
        input: { message: sampleMsg },
      });
      setResult(res);
    } catch (err: any) {
      setResult({ ok: false, logs: [], duration_ms: 0, error: err?.message || 'Test failed.' });
    } finally {
      setRunning(false);
    }
  };

  const out = result?.output;
  const toolCalls: any[] = Array.isArray(out?.tool_calls) ? out.tool_calls : [];
  const sources: { title: string; url: string }[] = Array.isArray(out?.grounding_sources) ? out.grounding_sources : [];

  return (
    <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface)]/70 p-2.5">
      <p className="text-[11px] font-semibold text-[var(--text-primary)]">{label}</p>
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          className="field flex-1 text-xs"
          placeholder="Sample trigger message…"
          value={sampleMsg}
          onChange={(e) => setSampleMsg(e.target.value)}
        />
        <button
          type="button"
          className="btn-primary flex-shrink-0 px-2.5 py-1.5 text-[11px]"
          onClick={() => void runTest()}
          disabled={running}
        >
          {running ? <Loader2 size={12} className="animate-spin" /> : <Play size={11} />}
          {running ? 'Running…' : 'Run'}
        </button>
      </div>

      {result && (
        <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface-strong)] p-2.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className={`font-semibold ${result.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
              {result.ok ? 'Completed' : 'Failed'}
            </span>
            <span className="font-mono text-[10px] text-[var(--text-muted)]">{result.duration_ms}ms</span>
          </div>

          {!result.ok && result.error && (
            <p className="text-[11px] leading-relaxed text-[var(--danger)]">{result.error}</p>
          )}

          {result.ok && out !== undefined && (
            <div className="space-y-2">
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md border border-[var(--border)] bg-[var(--surface-sunken)] p-2 font-mono text-[10.5px] text-[var(--text-primary)]">
                {typeof out.result === 'string'
                  ? out.result
                  : JSON.stringify(out.result ?? out, null, 2)}
              </pre>

              {toolCalls.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Tool Calls ({toolCalls.length})
                  </p>
                  {toolCalls.map((tc, idx) => (
                    <div key={idx} className="rounded border border-[var(--border)] bg-[var(--surface-sunken)] px-2 py-1 text-[10px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-[var(--text-primary)]">{tc.tool}</span>
                        <span className={tc.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'}>
                          {tc.ok ? `${tc.duration_ms ?? 0}ms` : 'error'}
                        </span>
                      </div>
                      {!tc.ok && tc.error && <p className="mt-0.5 text-[var(--danger)]">{tc.error}</p>}
                    </div>
                  ))}
                </div>
              )}

              {sources.length > 0 && (
                <div className="space-y-0.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Sources ({sources.length})
                  </p>
                  {sources.map((s) => (
                    <a
                      key={s.url}
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 truncate text-[10.5px] text-indigo-500 hover:underline"
                    >
                      <ExternalLink size={10} className="flex-shrink-0" />
                      <span className="truncate">{s.title}</span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- Presets ---------------- */

const AGENT_PERSONAS = [
  {
    label: 'Ops Agent',
    text: 'You are an autonomous workflow operations agent. Plan carefully, use connected tools accurately, and return a clear, concise result.',
  },
  {
    label: 'Researcher',
    text: 'You are a rigorous research analyst. Use web search and connected apps to gather current facts, cite concrete details, and synthesize an executive brief.',
  },
  {
    label: 'Support',
    text: 'You are a customer support triage agent. Classify urgency accurately, look up context via connected tools when needed, and draft a helpful response.',
  },
];

const SCHEMA_PRESETS = [
  {
    label: 'Classification',
    schema: {
      type: 'object',
      properties: {
        category: { type: 'string', description: 'Primary category label' },
        priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
        confidence: { type: 'number', description: 'Confidence score 0-1' },
        reasoning: { type: 'string' },
      },
      required: ['category', 'priority', 'reasoning'],
    },
  },
  {
    label: 'Summary & Actions',
    schema: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        key_points: { type: 'array', items: { type: 'string' } },
        next_actions: { type: 'array', items: { type: 'string' } },
      },
      required: ['summary', 'key_points', 'next_actions'],
    },
  },
];

/* =========================================================================
 * 1. Clean AI Agent Studio (`ai.agent`)
 * ========================================================================= */

function AiAgentStudio({
  node,
  workflowId,
  onConfig,
  providers,
  credentials,
  toolkits,
  composioStatus,
  onOpenComposio,
}: {
  node: WorkflowNode;
  workflowId: string | null;
  onConfig: (next: Record<string, any>) => void;
  providers: AIProviderInfo[];
  credentials: CredentialSummary[];
  toolkits: ComposioToolkit[];
  composioStatus: ComposioStatusResponse | null;
  onOpenComposio?: () => void;
}) {
  const cfg = node.config || {};
  const setField = (key: string, val: any) => onConfig({ ...cfg, [key]: val });

  const [clearingMem, setClearingMem] = useState(false);
  const [memNotice, setMemNotice] = useState<string | null>(null);
  const [addingHttpTool, setAddingHttpTool] = useState(false);
  const [newHttp, setNewHttp] = useState<CustomHttpTool>({
    name: '',
    description: '',
    method: 'GET',
    url: 'https://api.example.com/search?q={{query}}',
  });

  const selectedComposio: string[] = Array.isArray(cfg.composio_tools) ? cfg.composio_tools : [];
  const customHttpTools: CustomHttpTool[] = Array.isArray(cfg.custom_http_tools) ? cfg.custom_http_tools : [];
  const grounding = cfg.grounding || { google_search: false, url_context: false };
  const memory = cfg.memory || { mode: 'none', session_key: '{{trigger.session_id}}', window_size: 10 };
  const options = cfg.options || { tool_choice: 'auto', return_intermediate_steps: true, require_approval_for_side_effects: false };
  const limits = cfg.limits || { max_iterations: 8, max_tool_calls: 15, tool_timeout_seconds: 15 };

  const toolkitLogoMap = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const tk of toolkits) {
      map.set(tk.slug.toLowerCase(), tk.logo || null);
    }
    return map;
  }, [toolkits]);

  const activeConnSet = useMemo(
    () => new Set((composioStatus?.connections || []).filter((c) => c.status === 'ACTIVE').map((c) => c.toolkit)),
    [composioStatus],
  );

  const removeComposioAction = (slug: string) => {
    const upper = slug.toUpperCase();
    setField(
      'composio_tools',
      selectedComposio.filter((s) => s.toUpperCase() !== upper),
    );
  };

  const memoryEnabled = memory.mode === 'window_buffer';
  const activeToolCount = selectedComposio.length + (grounding.google_search ? 1 : 0) + (grounding.url_context ? 1 : 0);

  return (
    <div className="space-y-3" data-testid="ai-agent-studio">
      {/* 1. Instructions & Prompt */}
      <Section title="Instructions & Prompt" icon={<Bot size={13} />} defaultOpen>
        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label className="label mb-0">System Instructions</label>
            <div className="flex flex-wrap gap-1">
              {AGENT_PERSONAS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setField('instructions', p.text)}
                  className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] transition-colors hover:border-indigo-400/50 hover:text-[var(--text-primary)]"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <ExpressionInput
            ariaLabel="System instructions"
            value={cfg.instructions ?? ''}
            multiline
            placeholder="Describe the agent's role, goals, and rules…"
            onChange={(v) => setField('instructions', v)}
          />
        </div>

        {(cfg.prompt_source || 'define') === 'define' && (
          <div>
            <label className="label">User Prompt</label>
            <ExpressionInput
              ariaLabel="User prompt"
              value={cfg.task ?? ''}
              multiline
              placeholder="{{trigger.message}}"
              onChange={(v) => setField('task', v)}
            />
          </div>
        )}
      </Section>

      {/* 2. Model & API Credential */}
      <Section title="Model & Credential" icon={<Cpu size={13} />} defaultOpen>
        <GeminiModelSelect
          value={cfg.model}
          onChange={(v) => setField('model', v)}
          providers={providers}
          credentials={credentials}
        />
      </Section>

      {/* 3. Connected Tools & Web Search (Zero built-in clutter, zero 15-app wall) */}
      <Section
        title="Tools & Connectors"
        icon={<Wrench size={13} />}
        badge={activeToolCount > 0 ? `${activeToolCount} active` : undefined}
        defaultOpen
      >
        {/* Attached external connector tools */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">External App Tools</span>
            {onOpenComposio && (
              <button
                type="button"
                className="btn-primary flex items-center gap-1 px-2.5 py-1 text-[11px]"
                onClick={onOpenComposio}
              >
                <Plus size={12} />
                Manage Tools
              </button>
            )}
          </div>

          {selectedComposio.length > 0 ? (
            <div className="divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              {selectedComposio.map((slug) => {
                const tkSlug = inferToolkitSlug(slug);
                const appName = formatToolkitLabel(tkSlug);
                const actionLabel = formatActionDisplayName(slug, tkSlug);
                const connected = activeConnSet.has(tkSlug);
                return (
                  <div key={slug} className="flex items-center gap-2.5 px-2.5 py-2">
                    <AppLogo slug={tkSlug} logoUrl={toolkitLogoMap.get(tkSlug)} size={24} framed />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[11.5px] font-medium text-[var(--text-primary)]">
                          {appName} · {actionLabel}
                        </span>
                        <span
                          className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${
                            connected ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}
                          title={connected ? `${appName} connected` : `${appName} not connected yet`}
                        />
                      </div>
                      <p className="truncate font-mono text-[9.5px] text-[var(--text-muted)]">{slug}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeComposioAction(slug)}
                      className="rounded p-1 text-[var(--text-muted)] transition-colors hover:bg-tint/[0.06] hover:text-[var(--danger)]"
                      aria-label={`Remove ${actionLabel}`}
                      title="Remove tool from agent"
                    >
                      <X size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-[var(--border)] px-3 py-2.5 text-[11px] text-[var(--text-muted)]">
              No external app tools attached. Click <strong>Manage Tools</strong> to attach Gmail, Notion, Slack, HubSpot, and more.
            </div>
          )}

          {selectedComposio.length > 0 && (
            <p className="text-[10px] leading-relaxed text-[var(--text-muted)]">
              Tools listed here are called autonomously by this agent. To run an app as its own node on the canvas, use Connectors → Add Connector.
            </p>
          )}
        </div>

        {/* Clean Web Search toggle */}
        <div className="space-y-1.5 border-t border-[var(--border)] pt-2.5">
          <label className="flex cursor-pointer items-center justify-between gap-2 text-[11.5px] text-[var(--text-primary)]">
            <span className="flex items-center gap-2">
              <Globe size={13} className="text-indigo-500" />
              <span>Google Search</span>
              <span className="text-[10.5px] text-[var(--text-muted)]">Live web lookup</span>
            </span>
            <input
              type="checkbox"
              checked={Boolean(grounding.google_search)}
              onChange={(e) => setField('grounding', { ...grounding, google_search: e.target.checked })}
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-2 text-[11.5px] text-[var(--text-primary)]">
            <span className="flex items-center gap-2">
              <ExternalLink size={13} className="text-indigo-500" />
              <span>Read Web URLs</span>
              <span className="text-[10.5px] text-[var(--text-muted)]">Fetch pages in prompt</span>
            </span>
            <input
              type="checkbox"
              checked={Boolean(grounding.url_context)}
              onChange={(e) => setField('grounding', { ...grounding, url_context: e.target.checked })}
            />
          </label>
        </div>
      </Section>

      {/* 4. Memory (Compact toggle) */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)]/50 px-3 py-2.5">
        <label className="flex cursor-pointer items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <Database size={13} className="text-indigo-500" />
            <span>
              <span className="block text-[12px] font-semibold text-[var(--text-primary)]">Conversation Memory</span>
              <span className="block text-[10px] text-[var(--text-muted)]">Remember previous turns across runs</span>
            </span>
          </span>
          <input
            type="checkbox"
            checked={memoryEnabled}
            onChange={(e) =>
              setField('memory', {
                ...memory,
                mode: e.target.checked ? 'window_buffer' : 'none',
              })
            }
          />
        </label>

        {memoryEnabled && (
          <div className="mt-3 space-y-2 border-t border-[var(--border)] pt-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="label">Session Key</label>
                <ExpressionInput
                  ariaLabel="Memory session key"
                  value={memory.session_key ?? '{{trigger.session_id}}'}
                  placeholder="{{trigger.session_id}}"
                  onChange={(v) => setField('memory', { ...memory, session_key: v })}
                />
              </div>
              <div>
                <label className="label">Context Window (turns)</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  className="field"
                  value={memory.window_size ?? 10}
                  onChange={(e) => setField('memory', { ...memory, window_size: Math.max(1, Number(e.target.value) || 10) })}
                />
              </div>
            </div>
            {workflowId && (
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] text-[var(--text-muted)]">{memNotice || ''}</span>
                <button
                  type="button"
                  className="btn-ghost px-2 py-1 text-[11px]"
                  disabled={clearingMem}
                  onClick={async () => {
                    setClearingMem(true);
                    setMemNotice(null);
                    try {
                      const res = await api.clearAgentMemory({
                        workflow_id: workflowId || undefined,
                        node_id: node.id,
                        session_key: memory.session_key,
                      });
                      setMemNotice(`Cleared ${res.cleared} session(s)`);
                    } catch {
                      setMemNotice('Could not clear memory');
                    } finally {
                      setClearingMem(false);
                    }
                  }}
                >
                  <Trash2 size={11} /> Clear Memory
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 5. Advanced Settings (Collapsed by default — proper progressive disclosure) */}
      <Section
        title="Advanced Settings"
        subtitle="Strategy, fallback model, JSON output, limits, HTTP tools & live test"
        icon={<SlidersHorizontal size={13} />}
        defaultOpen={false}
      >
        {/* Strategy & Prompt Source */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div>
            <label className="label">Agent Strategy</label>
            <select
              aria-label="Agent strategy"
              className="field"
              value={cfg.agent_type || 'tools_agent'}
              onChange={(e) => setField('agent_type', e.target.value)}
            >
              <option value="tools_agent">Tools Agent (Autonomous)</option>
              <option value="plan_and_execute">Plan &amp; Execute</option>
              <option value="conversational">Conversational (No Tools)</option>
            </select>
          </div>
          <div>
            <label className="label">Prompt Source</label>
            <select
              aria-label="Prompt source"
              className="field"
              value={cfg.prompt_source || 'define'}
              onChange={(e) => setField('prompt_source', e.target.value)}
            >
              <option value="define">Define in User Prompt</option>
              <option value="connected">Auto from upstream trigger</option>
            </select>
          </div>
        </div>

        {/* Model fine-tuning: Tokens, Seed, Credential */}
        <div className="grid grid-cols-1 gap-2 border-t border-[var(--border)] pt-2.5 sm:grid-cols-2">
          <div>
            <label className="label">Max Output Tokens</label>
            <input
              type="number"
              min={128}
              max={65536}
              className="field"
              value={cfg.model?.max_output_tokens ?? 4096}
              onChange={(e) =>
                setField('model', {
                  provider: 'gemini',
                  ...(cfg.model || {}),
                  max_output_tokens: Math.max(128, Number(e.target.value) || 4096),
                })
              }
            />
          </div>
          <div>
            <label className="label">Seed (optional)</label>
            <input
              type="number"
              className="field"
              placeholder="Random"
              value={cfg.model?.seed ?? ''}
              onChange={(e) =>
                setField('model', {
                  provider: 'gemini',
                  ...(cfg.model || {}),
                  seed: e.target.value === '' ? null : Number(e.target.value),
                })
              }
            />
          </div>
        </div>

        {/* Fallback Model */}
        <div className="border-t border-[var(--border)] pt-2.5">
          <GeminiModelSelect
            value={cfg.fallback_model}
            onChange={(v) => setField('fallback_model', v)}
            providers={providers}
            credentials={credentials}
            optional
            compact
          />
        </div>

        {/* Execution Limits & Guardrails */}
        <div className="space-y-2 border-t border-[var(--border)] pt-2.5">
          <p className="text-[11px] font-semibold text-[var(--text-primary)]">Execution Limits &amp; Safety</p>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="label">Max Iterations</label>
              <input
                type="number"
                min={1}
                max={20}
                className="field"
                value={limits.max_iterations ?? 8}
                onChange={(e) => setField('limits', { ...limits, max_iterations: Math.max(1, Number(e.target.value) || 8) })}
              />
            </div>
            <div>
              <label className="label">Max Tool Calls</label>
              <input
                type="number"
                min={1}
                max={40}
                className="field"
                value={limits.max_tool_calls ?? 15}
                onChange={(e) => setField('limits', { ...limits, max_tool_calls: Math.max(1, Number(e.target.value) || 15) })}
              />
            </div>
            <div>
              <label className="label">Tool Choice</label>
              <select
                className="field"
                value={options.tool_choice || 'auto'}
                onChange={(e) => setField('options', { ...options, tool_choice: e.target.value })}
              >
                <option value="auto">Auto</option>
                <option value="any">Force Tool</option>
                <option value="none">Disable</option>
              </select>
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={Boolean(options.require_approval_for_side_effects)}
              onChange={(e) => setField('options', { ...options, require_approval_for_side_effects: e.target.checked })}
            />
            <span>Block external write/side-effect tools unless explicitly approved</span>
          </label>
        </div>

        {/* Structured JSON Output */}
        <div className="space-y-2 border-t border-[var(--border)] pt-2.5">
          <label className="flex cursor-pointer items-center justify-between gap-2 text-[11.5px] font-semibold text-[var(--text-primary)]">
            <span>Require Structured JSON Output</span>
            <input
              type="checkbox"
              checked={Boolean(cfg.require_output_parser)}
              onChange={(e) => setField('require_output_parser', e.target.checked)}
            />
          </label>

          {cfg.require_output_parser && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1">
                {SCHEMA_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    onClick={() => setField('output_schema', p.schema)}
                  >
                    + {p.label}
                  </button>
                ))}
              </div>
              <JsonSchemaEditor value={cfg.output_schema} onChange={(v) => setField('output_schema', v)} />
            </div>
          )}
        </div>

        {/* Custom HTTP Tools */}
        <div className="space-y-2 border-t border-[var(--border)] pt-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[var(--text-primary)]">
              Custom HTTP Tools ({customHttpTools.length})
            </span>
            <button
              type="button"
              className="btn-ghost px-2 py-0.5 text-[10.5px]"
              onClick={() => setAddingHttpTool((v) => !v)}
            >
              <Plus size={11} /> {addingHttpTool ? 'Cancel' : 'Add HTTP Tool'}
            </button>
          </div>

          {customHttpTools.map((t, idx) => (
            <div
              key={`${t.name}-${idx}`}
              className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-[11px]"
            >
              <div className="min-w-0">
                <p className="truncate font-mono font-semibold text-[var(--text-primary)]">
                  {t.method} · {t.name}
                </p>
                <p className="truncate text-[10px] text-[var(--text-muted)]">{t.url}</p>
              </div>
              <button
                type="button"
                className="text-[var(--text-muted)] hover:text-[var(--danger)]"
                onClick={() => setField('custom_http_tools', customHttpTools.filter((_, i) => i !== idx))}
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}

          {addingHttpTool && (
            <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
              <div className="grid grid-cols-3 gap-2">
                <input
                  className="field col-span-2 text-xs"
                  placeholder="tool_name"
                  value={newHttp.name}
                  onChange={(e) => setNewHttp({ ...newHttp, name: e.target.value })}
                />
                <select
                  className="field text-xs"
                  value={newHttp.method}
                  onChange={(e) => setNewHttp({ ...newHttp, method: e.target.value as CustomHttpTool['method'] })}
                >
                  <option value="GET">GET</option>
                  <option value="POST">POST</option>
                  <option value="PUT">PUT</option>
                  <option value="PATCH">PATCH</option>
                  <option value="DELETE">DELETE</option>
                </select>
              </div>
              <input
                className="field font-mono text-xs"
                placeholder="https://api.example.com/items?q={{query}}"
                value={newHttp.url}
                onChange={(e) => setNewHttp({ ...newHttp, url: e.target.value })}
              />
              <input
                className="field text-xs"
                placeholder="Short description for the agent…"
                value={newHttp.description}
                onChange={(e) => setNewHttp({ ...newHttp, description: e.target.value })}
              />
              <button
                type="button"
                className="btn-primary px-3 py-1 text-[11px]"
                disabled={!newHttp.name.trim() || !newHttp.url.trim()}
                onClick={() => {
                  setField('custom_http_tools', [...customHttpTools, { ...newHttp, name: newHttp.name.trim(), url: newHttp.url.trim() }]);
                  setNewHttp({ name: '', description: '', method: 'GET', url: 'https://api.example.com/search?q={{query}}' });
                  setAddingHttpTool(false);
                }}
              >
                Save HTTP Tool
              </button>
            </div>
          )}
        </div>

        {/* Mapped Context Inputs */}
        <div className="space-y-1.5 border-t border-[var(--border)] pt-2.5">
          <label className="label">Mapped Context Inputs (JSON)</label>
          <KeyValueEditor value={cfg.inputs || {}} onChange={(v) => setField('inputs', v)} jsonValues />
        </div>

        {/* Live Test */}
        <div className="border-t border-[var(--border)] pt-2.5">
          <StepTester workflowId={workflowId} node={node} defaultPrompt="Summarize the key details." label="Test Agent Step Live" />
        </div>
      </Section>
    </div>
  );
}

/* =========================================================================
 * 2. Clean AI Generate Studio (`ai.generate`)
 * ========================================================================= */

function AiGenerateStudio({
  node,
  workflowId,
  onConfig,
  providers,
  credentials,
}: {
  node: WorkflowNode;
  workflowId: string | null;
  onConfig: (next: Record<string, any>) => void;
  providers: AIProviderInfo[];
  credentials: CredentialSummary[];
}) {
  const cfg = node.config || {};
  const setField = (key: string, val: any) => onConfig({ ...cfg, [key]: val });
  const grounding = cfg.grounding || { google_search: false, url_context: false };
  const fewShot: { role: 'user' | 'assistant'; content: string }[] = Array.isArray(cfg.messages) ? cfg.messages : [];
  const isJson = cfg.output_format === 'json';

  return (
    <div className="space-y-3" data-testid="ai-generate-studio">
      {/* 1. Prompt & Instructions */}
      <Section title="Prompt & Instructions" icon={<Sparkles size={13} />} defaultOpen>
        <div>
          <label className="label">System Instructions (optional)</label>
          <ExpressionInput
            ariaLabel="System instructions"
            value={cfg.system_prompt ?? ''}
            multiline
            placeholder="Set tone, role, or rules…"
            onChange={(v) => setField('system_prompt', v)}
          />
        </div>

        {(cfg.prompt_source || 'define') === 'define' && (
          <div>
            <label className="label">Prompt</label>
            <ExpressionInput
              ariaLabel="Prompt"
              value={cfg.prompt ?? ''}
              multiline
              placeholder="Summarize this message: {{trigger.message}}"
              onChange={(v) => setField('prompt', v)}
            />
          </div>
        )}
      </Section>

      {/* 2. Model, Credential & Output */}
      <Section title="Model & Credential" icon={<Cpu size={13} />} defaultOpen>
        <GeminiModelSelect
          value={cfg.model}
          onChange={(v) => setField('model', v)}
          providers={providers}
          credentials={credentials}
        />

        <div className="space-y-2 border-t border-[var(--border)] pt-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label className="label">Output Format</label>
              <select
                className="field"
                value={cfg.output_format || 'text'}
                onChange={(e) => setField('output_format', e.target.value)}
              >
                <option value="text">Plain Text / Markdown</option>
                <option value="json">Structured JSON</option>
              </select>
            </div>
            <div className="flex items-end pb-1">
              <label className="flex cursor-pointer items-center gap-2 text-[11.5px] text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={Boolean(grounding.google_search)}
                  onChange={(e) => setField('grounding', { ...grounding, google_search: e.target.checked })}
                />
                <span>Google Search</span>
              </label>
            </div>
          </div>

          {isJson && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1">
                {SCHEMA_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    onClick={() => setField('output_schema', p.schema)}
                  >
                    + {p.label}
                  </button>
                ))}
              </div>
              <JsonSchemaEditor value={cfg.output_schema} onChange={(v) => setField('output_schema', v)} />
            </div>
          )}
        </div>
      </Section>

      {/* 3. Advanced Settings (Collapsed by default) */}
      <Section
        title="Advanced Settings"
        subtitle="Prompt source, few-shot examples, tokens, retries & live test"
        icon={<SlidersHorizontal size={13} />}
        defaultOpen={false}
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div>
            <label className="label">Prompt Source</label>
            <select
              className="field"
              value={cfg.prompt_source || 'define'}
              onChange={(e) => setField('prompt_source', e.target.value)}
            >
              <option value="define">Define below</option>
              <option value="connected">Auto from upstream</option>
            </select>
          </div>
          <div>
            <label className="label">Max Output Tokens</label>
            <input
              type="number"
              min={64}
              max={65536}
              className="field"
              value={cfg.model?.max_output_tokens ?? 2048}
              onChange={(e) =>
                setField('model', {
                  provider: 'gemini',
                  ...(cfg.model || {}),
                  max_output_tokens: Math.max(64, Number(e.target.value) || 2048),
                })
              }
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div>
            <label className="label">Seed (optional)</label>
            <input
              type="number"
              className="field"
              placeholder="Random"
              value={cfg.model?.seed ?? ''}
              onChange={(e) =>
                setField('model', {
                  provider: 'gemini',
                  ...(cfg.model || {}),
                  seed: e.target.value === '' ? null : Number(e.target.value),
                })
              }
            />
          </div>
          <div>
            <label className="label">Retries on Provider Error</label>
            <input
              type="number"
              min={0}
              max={4}
              className="field"
              value={cfg.max_retries ?? 2}
              onChange={(e) => setField('max_retries', Math.max(0, Number(e.target.value) || 0))}
            />
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[var(--text-secondary)]">
          <input
            type="checkbox"
            checked={Boolean(grounding.url_context)}
            onChange={(e) => setField('grounding', { ...grounding, url_context: e.target.checked })}
          />
          <span>Read URLs referenced in prompt (URL Context)</span>
        </label>

        {/* Few-shot examples */}
        <div className="space-y-1.5 border-t border-[var(--border)] pt-2.5">
          <div className="flex items-center justify-between">
            <label className="label mb-0">Few-Shot Examples ({fewShot.length})</label>
            <button
              type="button"
              className="btn-ghost px-2 py-0.5 text-[10.5px]"
              onClick={() => setField('messages', [...fewShot, { role: 'user', content: '' }, { role: 'assistant', content: '' }])}
            >
              <Plus size={11} /> Add Pair
            </button>
          </div>
          {fewShot.map((m, idx) => (
            <div key={idx} className="flex items-start gap-1.5">
              <select
                className="field w-24 text-[11px]"
                value={m.role}
                onChange={(e) => {
                  const next = [...fewShot];
                  next[idx] = { ...m, role: e.target.value as 'user' | 'assistant' };
                  setField('messages', next);
                }}
              >
                <option value="user">User</option>
                <option value="assistant">Model</option>
              </select>
              <input
                className="field flex-1 text-xs"
                placeholder={m.role === 'user' ? 'Example input…' : 'Ideal output…'}
                value={m.content}
                onChange={(e) => {
                  const next = [...fewShot];
                  next[idx] = { ...m, content: e.target.value };
                  setField('messages', next);
                }}
              />
              <button
                type="button"
                className="btn-icon mt-0.5 text-[var(--text-muted)] hover:text-[var(--danger)]"
                onClick={() => setField('messages', fewShot.filter((_, i) => i !== idx))}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>

        {/* Mapped Context Inputs */}
        <div className="space-y-1.5 border-t border-[var(--border)] pt-2.5">
          <label className="label">Mapped Context Inputs (JSON)</label>
          <KeyValueEditor value={cfg.inputs || {}} onChange={(v) => setField('inputs', v)} jsonValues />
        </div>

        <div className="border-t border-[var(--border)] pt-2.5">
          <StepTester workflowId={workflowId} node={node} defaultPrompt="Hello from workflow test" label="Test AI Generate Live" />
        </div>
      </Section>
    </div>
  );
}

/* =========================================================================
 * 3. Standalone Connector Studio (`composio.action`)
 * ========================================================================= */

function ComposioActionStudio({
  node,
  workflowId,
  onConfig,
  credentials,
  toolkits,
  composioStatus,
  onOpenComposio,
}: {
  node: WorkflowNode;
  workflowId: string | null;
  onConfig: (next: Record<string, any>) => void;
  credentials: CredentialSummary[];
  toolkits: ComposioToolkit[];
  composioStatus: ComposioStatusResponse | null;
  onOpenComposio?: () => void;
}) {
  const cfg = node.config || {};
  const setField = (key: string, val: any) => onConfig({ ...cfg, [key]: val });

  const toolkitSlug = String(cfg.toolkit || 'gmail').toLowerCase();
  const actionSlug = String(cfg.action || '').toUpperCase();
  const [actions, setActions] = useState<ComposioAction[]>([]);
  const [loadingActions, setLoadingActions] = useState(false);
  const [rawMode, setRawMode] = useState(false);

  const selectedToolkit = useMemo(
    () => toolkits.find((t) => t.slug.toLowerCase() === toolkitSlug) || null,
    [toolkits, toolkitSlug],
  );

  useEffect(() => {
    let alive = true;
    setLoadingActions(true);
    api
      .composioToolkitActions(toolkitSlug)
      .then((res) => {
        if (!alive) return;
        const list = res.actions || [];
        setActions(list);
        if (list.length > 0 && !list.some((a) => a.slug.toUpperCase() === actionSlug)) {
          onConfig({ ...cfg, toolkit: toolkitSlug, action: list[0].slug });
        }
      })
      .catch(() => alive && setActions([]))
      .finally(() => alive && setLoadingActions(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolkitSlug]);

  const selectedAction = useMemo(
    () => actions.find((a) => a.slug.toUpperCase() === actionSlug) || actions[0] || null,
    [actions, actionSlug],
  );

  const composioCreds = credentials.filter((c) => c.type === 'composio_api_key');
  const activeConn = (composioStatus?.connections || []).find((c) => c.toolkit === toolkitSlug && c.status === 'ACTIVE');
  const argsObj: Record<string, any> = cfg.arguments && typeof cfg.arguments === 'object' ? cfg.arguments : {};

  return (
    <div className="space-y-3" data-testid="composio-action-studio">
      {/* Connection Status */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)] px-3 py-2.5 text-[11px]">
        <div className="flex min-w-0 items-center gap-2.5">
          <AppLogo slug={toolkitSlug} logoUrl={selectedToolkit?.logo} size={28} framed />
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
              {selectedToolkit?.name || formatToolkitLabel(toolkitSlug)}
            </p>
            {activeConn ? (
              <p className="truncate text-[10.5px] font-medium text-[var(--success)]">
                Connected · {activeConn.account_label || activeConn.id.slice(0, 8)}
              </p>
            ) : composioStatus?.configured ? (
              <p className="truncate text-[10.5px] text-[var(--text-muted)]">Not authorized yet — connect in Connectors</p>
            ) : (
              <p className="truncate text-[10.5px] text-[var(--warning)]">Add a Connector API key to execute live</p>
            )}
          </div>
        </div>
        {onOpenComposio && (
          <button type="button" className="btn-ghost px-2 py-1 text-[11px]" onClick={onOpenComposio}>
            Connectors
          </button>
        )}
      </div>

      {/* App & Action Selection */}
      <Section title="Application & Action" icon={<Blocks size={13} />} defaultOpen>
        <div>
          <label className="label">Application</label>
          <select
            aria-label="Connector application"
            className="field"
            value={toolkitSlug}
            onChange={(e) => onConfig({ ...cfg, toolkit: e.target.value, action: '', arguments: {} })}
          >
            {toolkits.map((tk) => (
              <option key={tk.slug} value={tk.slug}>
                {tk.name} ({tk.category})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="label">Action</label>
          {loadingActions ? (
            <p className="flex items-center gap-1.5 py-1 text-xs text-[var(--text-muted)]">
              <Loader2 size={12} className="animate-spin" /> Loading actions…
            </p>
          ) : (
            <select
              aria-label="Connector action"
              className="field"
              value={selectedAction?.slug || actionSlug}
              onChange={(e) => onConfig({ ...cfg, action: e.target.value })}
            >
              {actions.map((a) => (
                <option key={a.slug} value={a.slug}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
          {selectedAction && <p className="mt-1 text-[10.5px] text-[var(--text-muted)]">{selectedAction.description}</p>}
        </div>

        {composioCreds.length > 0 && (
          <div>
            <label className="label">Connector Credential (optional)</label>
            <select
              className="field"
              value={cfg.credential_id || ''}
              onChange={(e) => setField('credential_id', e.target.value || null)}
            >
              <option value="">Default Connector API Key</option>
              {composioCreds.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </Section>

      {/* Dynamic Parameter Form */}
      <Section title="Action Parameters" icon={<Wrench size={13} />} defaultOpen>
        <div className="flex justify-end">
          <button type="button" className="btn-ghost px-2 py-0.5 text-[10.5px]" onClick={() => setRawMode((v) => !v)}>
            {rawMode ? 'Guided Fields' : 'Raw Key/Value'}
          </button>
        </div>

        {!rawMode && selectedAction && Object.keys(selectedAction.parameters?.properties || {}).length > 0 ? (
          <div className="space-y-2.5">
            {Object.entries(selectedAction.parameters.properties).map(([paramKey, paramSpec]) => {
              const isReq = selectedAction.parameters.required?.includes(paramKey);
              const val = argsObj[paramKey] ?? '';
              return (
                <div key={paramKey}>
                  <label className="label">
                    {paramKey}
                    {isReq && <span className="text-[var(--danger)]"> *</span>}
                    <span className="ml-1.5 font-mono text-[9.5px] font-normal text-[var(--text-muted)]">{paramSpec.type}</span>
                  </label>
                  {paramSpec.enum?.length ? (
                    <select
                      className="field"
                      value={String(val)}
                      onChange={(e) => setField('arguments', { ...argsObj, [paramKey]: e.target.value })}
                    >
                      <option value="">Select…</option>
                      {paramSpec.enum.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <ExpressionInput
                      ariaLabel={paramKey}
                      value={val}
                      multiline={paramKey === 'body' || paramKey === 'content' || paramKey === 'text' || paramKey === 'description'}
                      placeholder={paramSpec.description}
                      onChange={(v) => setField('arguments', { ...argsObj, [paramKey]: v })}
                      parse
                    />
                  )}
                  <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">{paramSpec.description}</p>
                </div>
              );
            })}
          </div>
        ) : (
          <KeyValueEditor value={argsObj} onChange={(v) => setField('arguments', v)} jsonValues />
        )}
      </Section>

      <Section title="Test Connector" icon={<Play size={13} />} defaultOpen={false}>
        <StepTester workflowId={workflowId} node={node} defaultPrompt="" label="Test Action Live" />
      </Section>
    </div>
  );
}

/* =========================================================================
 * Main Exported Router for AI & Connector Studios
 * ========================================================================= */

export function isCustomAiOrComposioNode(operation?: string | null): boolean {
  return operation === 'ai.agent' || operation === 'ai.generate' || operation === 'composio.action';
}

export default function AiNodeControls({
  node,
  workflowId,
  onConfig,
  onOpenComposio,
}: {
  node: WorkflowNode;
  workflowId: string | null;
  onConfig: (next: Record<string, any>) => void;
  onOpenComposio?: () => void;
}) {
  const [providers, setProviders] = useState<AIProviderInfo[]>([]);
  const [credentials, setCredentials] = useState<CredentialSummary[]>([]);
  const [toolkits, setToolkits] = useState<ComposioToolkit[]>([]);
  const [composioStatus, setComposioStatus] = useState<ComposioStatusResponse | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api.aiProviders().catch(() => []),
      api.listCredentials().catch(() => []),
      api.composioToolkits().catch(() => ({ toolkits: [], live: false })),
      api.composioStatus().catch(() => null),
    ]).then(([p, c, tk, st]) => {
      if (!alive) return;
      setProviders(p);
      setCredentials(c);
      setToolkits(tk.toolkits || []);
      setComposioStatus(st);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (node.operation === 'ai.agent') {
    return (
      <AiAgentStudio
        node={node}
        workflowId={workflowId}
        onConfig={onConfig}
        providers={providers}
        credentials={credentials}
        toolkits={toolkits}
        composioStatus={composioStatus}
        onOpenComposio={onOpenComposio}
      />
    );
  }

  if (node.operation === 'ai.generate') {
    return (
      <AiGenerateStudio
        node={node}
        workflowId={workflowId}
        onConfig={onConfig}
        providers={providers}
        credentials={credentials}
      />
    );
  }

  if (node.operation === 'composio.action') {
    return (
      <ComposioActionStudio
        node={node}
        workflowId={workflowId}
        onConfig={onConfig}
        credentials={credentials}
        toolkits={toolkits}
        composioStatus={composioStatus}
        onOpenComposio={onOpenComposio}
      />
    );
  }

  return null;
}
