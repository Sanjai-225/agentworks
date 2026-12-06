import { FunctionCallingConfigMode, Type, type FunctionDeclaration } from '@google/genai';
import type {
  ApprovalInfo,
  CustomHttpTool,
  ExecutionLog,
  NodeError,
  NodeExecution,
  WorkflowDefinition,
  WorkflowEdge,
  WorkflowNode,
} from '@/types/workflow';
import {
  executeComposioAction,
  findCuratedAction,
  listComposioToolkitActions,
  type ComposioActionSpec,
} from './composio';
import {
  createGeminiClient,
  formatGeminiError,
  generateContentWithFailover,
  resolveActiveGeminiModel,
  resolveThinkingConfig,
  toGenAiSchema,
} from './gemini';
import { hasPlatformGeminiKey, resolveNodeDefinition } from './registry';
import { getStore, newId, type StoredExecution } from './store';
import { validateWorkflow } from './validator';

export interface ExpressionContext {
  trigger: any;
  input: any;
  nodes: Record<string, { output: any }>;
  execution: { id: string; workflow_id: string; started_at: string };
  item?: any;
  loop?: { index: number; count: number };
}

function getByPath(root: any, path: string): any {
  if (!path) return root;
  const tokens: string[] = [];
  const regex = /([^.[\]]+)|\[(\d+|"[^"]*"|'[^']*')\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(path)) !== null) {
    let tok = match[1] ?? match[2] ?? '';
    if ((tok.startsWith('"') && tok.endsWith('"')) || (tok.startsWith("'") && tok.endsWith("'"))) {
      tok = tok.slice(1, -1);
    }
    tokens.push(tok);
  }
  let cur = root;
  for (const t of tokens) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[t];
  }
  return cur;
}

function setByPath(target: Record<string, any>, path: string, value: any): void {
  const parts = path.split('.').filter(Boolean);
  if (parts.length === 0) return;
  let cur: Record<string, any> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (!cur[p] || typeof cur[p] !== 'object' || Array.isArray(cur[p])) {
      cur[p] = {};
    }
    cur = cur[p];
  }
  cur[parts[parts.length - 1]] = value;
}

function evalSingleExpression(expr: string, ctx: ExpressionContext): any {
  const trimmed = expr.trim();
  if (trimmed === 'trigger') return ctx.trigger;
  if (trimmed.startsWith('trigger.')) return getByPath(ctx.trigger, trimmed.slice('trigger.'.length));
  if (trimmed === 'input') return ctx.input;
  if (trimmed.startsWith('input.')) return getByPath(ctx.input, trimmed.slice('input.'.length));
  if (trimmed === 'item') return ctx.item;
  if (trimmed.startsWith('item.')) return getByPath(ctx.item, trimmed.slice('item.'.length));
  if (trimmed === 'loop') return ctx.loop;
  if (trimmed.startsWith('loop.')) return getByPath(ctx.loop, trimmed.slice('loop.'.length));
  if (trimmed === 'execution') return ctx.execution;
  if (trimmed.startsWith('execution.')) return getByPath(ctx.execution, trimmed.slice('execution.'.length));
  if (trimmed.startsWith('nodes.')) return getByPath(ctx.nodes, trimmed.slice('nodes.'.length));
  return getByPath(ctx, trimmed);
}

export function resolveExpressions(value: any, ctx: ExpressionContext): any {
  if (typeof value === 'string') {
    const exactMatch = value.match(/^\{\{\s*([^{}]+?)\s*\}\}$/);
    if (exactMatch) {
      return evalSingleExpression(exactMatch[1], ctx);
    }
    if (!value.includes('{{')) return value;
    return value.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, inner) => {
      const resolved = evalSingleExpression(inner, ctx);
      if (resolved === undefined || resolved === null) return '';
      return typeof resolved === 'object' ? JSON.stringify(resolved) : String(resolved);
    });
  }
  if (Array.isArray(value)) {
    return value.map((v) => resolveExpressions(v, ctx));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = resolveExpressions(v, ctx);
    }
    return out;
  }
  return value;
}

function compareRule(left: any, operator: string, right: any): boolean {
  const op = (operator || 'eq').toLowerCase();
  const numL = Number(left);
  const numR = Number(right);
  const bothNum = left !== '' && right !== '' && left !== null && right !== null && !Number.isNaN(numL) && !Number.isNaN(numR);

  switch (op) {
    case 'eq':
    case 'equals':
    case '==':
      return bothNum ? numL === numR : String(left ?? '') === String(right ?? '');
    case 'neq':
    case 'not_equals':
    case '!=':
      return bothNum ? numL !== numR : String(left ?? '') !== String(right ?? '');
    case 'gt':
    case '>':
      return bothNum ? numL > numR : String(left ?? '') > String(right ?? '');
    case 'gte':
    case '>=':
      return bothNum ? numL >= numR : String(left ?? '') >= String(right ?? '');
    case 'lt':
    case '<':
      return bothNum ? numL < numR : String(left ?? '') < String(right ?? '');
    case 'lte':
    case '<=':
      return bothNum ? numL <= numR : String(left ?? '') <= String(right ?? '');
    case 'contains':
      if (Array.isArray(left)) return left.includes(right);
      return String(left ?? '').toLowerCase().includes(String(right ?? '').toLowerCase());
    case 'not_contains':
      if (Array.isArray(left)) return !left.includes(right);
      return !String(left ?? '').toLowerCase().includes(String(right ?? '').toLowerCase());
    case 'starts_with':
      return String(left ?? '').toLowerCase().startsWith(String(right ?? '').toLowerCase());
    case 'ends_with':
      return String(left ?? '').toLowerCase().endsWith(String(right ?? '').toLowerCase());
    case 'is_empty':
      return left === null || left === undefined || left === '' || (Array.isArray(left) && left.length === 0);
    case 'is_not_empty':
      return !(left === null || left === undefined || left === '' || (Array.isArray(left) && left.length === 0));
    case 'exists':
      return left !== null && left !== undefined;
    case 'not_exists':
      return left === null || left === undefined;
    case 'in': {
      const list = Array.isArray(right) ? right : String(right ?? '').split(',').map((s) => s.trim());
      return list.includes(String(left ?? ''));
    }
    case 'not_in': {
      const list = Array.isArray(right) ? right : String(right ?? '').split(',').map((s) => s.trim());
      return !list.includes(String(left ?? ''));
    }
    case 'regex':
    case 'matches':
      try {
        return new RegExp(String(right ?? '')).test(String(left ?? ''));
      } catch {
        return false;
      }
    default:
      return Boolean(left);
  }
}

export function evaluateConditions(cond: any, ctx: ExpressionContext): boolean {
  if (!cond || !Array.isArray(cond.rules) || cond.rules.length === 0) return true;
  const combinator = (cond.combinator || 'all').toLowerCase();
  const results = cond.rules.map((r: any) => {
    const l = resolveExpressions(r.left, ctx);
    const rv = resolveExpressions(r.right, ctx);
    return compareRule(l, r.operator || 'eq', rv);
  });
  return combinator === 'any' ? results.some(Boolean) : results.every(Boolean);
}

/* ---------------- Built-in Agent Tools ---------------- */

function safeMathEval(expr: string): number {
  const cleaned = String(expr || '').trim();
  if (!/^[0-9+\-*/().%\s^]+$/.test(cleaned)) {
    throw new Error('Calculator only accepts numeric arithmetic expressions.');
  }
  const jsExpr = cleaned.replace(/\^/g, '**');
  // eslint-disable-next-line no-new-func
  const val = Function(`"use strict"; return (${jsExpr});`)();
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw new Error('Expression did not evaluate to a finite number.');
  }
  return val;
}

async function runBuiltinTool(name: string, args: Record<string, any>): Promise<any> {
  switch (name) {
    case 'calculator': {
      const result = safeMathEval(args.expression || '');
      return { expression: args.expression, result };
    }
    case 'datetime': {
      const op = args.operation || 'now';
      const base = args.value ? new Date(args.value) : new Date();
      if (op === 'now') return { result: new Date().toISOString(), timestamp: Math.floor(Date.now() / 1000) };
      if (op === 'diff' && args.other) {
        const other = new Date(args.other);
        const diffMs = base.getTime() - other.getTime();
        return { result: diffMs / 1000, unit: 'seconds' };
      }
      if (op === 'add' || op === 'subtract') {
        const mult = op === 'subtract' ? -1 : 1;
        const unitMs: Record<string, number> = {
          seconds: 1000,
          minutes: 60_000,
          hours: 3_600_000,
          days: 86_400_000,
          weeks: 604_800_000,
        };
        const ms = (Number(args.amount) || 0) * (unitMs[args.unit || 'days'] || 86_400_000) * mult;
        const d = new Date(base.getTime() + ms);
        return { result: d.toISOString(), timestamp: Math.floor(d.getTime() / 1000) };
      }
      return { result: base.toISOString(), timestamp: Math.floor(base.getTime() / 1000) };
    }
    case 'json_tools': {
      const op = args.operation || 'parse';
      const parsed = typeof args.data === 'string' ? JSON.parse(args.data) : args.data;
      if (op === 'get' && args.path) {
        return { value: getByPath(parsed, String(args.path)) };
      }
      return { value: parsed };
    }
    case 'text_tools': {
      const text = String(args.text ?? '');
      const op = args.operation || 'length';
      if (op === 'length') return { result: text.length };
      if (op === 'word_count') return { result: text.trim() ? text.trim().split(/\s+/).length : 0 };
      if (op === 'upper') return { result: text.toUpperCase() };
      if (op === 'lower') return { result: text.toLowerCase() };
      if (op === 'trim') return { result: text.trim() };
      if (op === 'replace') return { result: text.split(String(args.find ?? '')).join(String(args.replace ?? '')) };
      if (op === 'split') return { result: text.split(String(args.delimiter ?? ',')) };
      if (op === 'truncate') return { result: text.slice(0, Number(args.max_length) || 100) };
      return { result: text };
    }
    case 'data_aggregate': {
      const items = Array.isArray(args.items) ? args.items : [];
      const op = args.operation || 'count';
      const field = args.field ? String(args.field) : null;
      const vals = items.map((it) => (field ? Number(getByPath(it, field)) : Number(it))).filter((n) => !Number.isNaN(n));
      if (op === 'count') return { result: items.length };
      if (op === 'sum') return { result: vals.reduce((a, b) => a + b, 0) };
      if (op === 'avg') return { result: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0 };
      if (op === 'min') return { result: vals.length ? Math.min(...vals) : null };
      if (op === 'max') return { result: vals.length ? Math.max(...vals) : null };
      return { result: items.length };
    }
    case 'http_get': {
      const urlStr = String(args.url || '');
      const url = assertSafeExternalUrl(urlStr);
      const res = await fetch(url.toString(), { method: 'GET', signal: AbortSignal.timeout(10_000) });
      const text = await res.text();
      let body: any = text.slice(0, 8000);
      try {
        body = JSON.parse(text);
      } catch {
        // keep text
      }
      return { status_code: res.status, body };
    }
    default:
      throw new Error(`Unknown tool "${name}"`);
  }
}

/** SSRF protection for agent outbound HTTP calls (http_get & custom HTTP tools). */
function assertSafeExternalUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error(`Invalid URL: "${rawUrl}"`);
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Only http and https URLs are permitted.');
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^fc|^fd|^fe80:/.test(host)
  ) {
    throw new Error('Private, loopback, and link-local network addresses are blocked.');
  }
  return url;
}

/** Extract grounding web sources from a Gemini response when Google Search or URL Context is enabled. */
function extractGroundingSources(response: any): { title: string; url: string }[] {
  const chunks = response?.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const out: { title: string; url: string }[] = [];
  for (const ch of chunks) {
    const uri = ch?.web?.uri;
    if (typeof uri === 'string' && uri.startsWith('http') && !seen.has(uri)) {
      seen.add(uri);
      out.push({ title: String(ch?.web?.title || uri), url: uri });
    }
  }
  return out;
}

/** Resolve prompt text when prompt_source is 'connected' (automatic input pickup). */
function resolveConnectedPrompt(ctx: ExpressionContext): string {
  if (ctx.trigger && typeof ctx.trigger === 'object' && typeof ctx.trigger.message === 'string' && ctx.trigger.message.trim()) {
    return ctx.trigger.message.trim();
  }
  if (typeof ctx.input === 'string' && ctx.input.trim()) return ctx.input.trim();
  if (ctx.input && typeof ctx.input === 'object') {
    if (typeof ctx.input.message === 'string' && ctx.input.message.trim()) return ctx.input.message.trim();
    if (typeof ctx.input.result === 'string' && ctx.input.result.trim()) return ctx.input.result.trim();
    if (typeof ctx.input.text === 'string' && ctx.input.text.trim()) return ctx.input.text.trim();
    return JSON.stringify(ctx.input, null, 2);
  }
  return '';
}

function sanitizeToolName(name: string): string {
  const cleaned = String(name || '')
    .trim()
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/^_+/, '');
  return cleaned ? cleaned.slice(0, 64) : 'custom_tool';
}

async function resolveComposioActionSpec(userId: string, slug: string): Promise<ComposioActionSpec | null> {
  const curated = findCuratedAction(slug);
  if (curated) return curated;
  // Derive toolkit prefix (e.g. GMAIL_SEND_EMAIL -> gmail) and fetch live schema if available
  const prefix = slug.split('_')[0]?.toLowerCase();
  if (prefix) {
    try {
      const { actions } = await listComposioToolkitActions(userId, prefix);
      const hit = actions.find((a) => a.slug.toUpperCase() === slug.toUpperCase());
      if (hit) return hit;
    } catch {
      // fall through
    }
  }
  return {
    slug: slug.toUpperCase(),
    toolkit: prefix || 'app',
    name: slug,
    description: `Execute Composio external app action ${slug}`,
    side_effects: /CREATE|SEND|POST|UPDATE|DELETE|WRITE|APPEND|PATCH|REMOVE/i.test(slug),
    parameters: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'Primary argument or JSON payload for this action' },
      },
      required: [],
    },
  };
}

async function runCustomHttpTool(tool: CustomHttpTool, args: Record<string, any>, timeoutMs: number): Promise<any> {
  let rawUrl = String(tool.url || '').trim();
  const usedInUrl = new Set<string>();
  rawUrl = rawUrl.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key) => {
    usedInUrl.add(key);
    const val = args?.[key];
    return val !== undefined && val !== null ? encodeURIComponent(String(val)) : '';
  });

  const url = assertSafeExternalUrl(rawUrl);
  const method = String(tool.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {};
  if (tool.headers && typeof tool.headers === 'object') {
    for (const [hk, hv] of Object.entries(tool.headers)) {
      if (!hk) continue;
      headers[hk] = String(hv ?? '').replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key) =>
        args?.[key] !== undefined && args?.[key] !== null ? String(args[key]) : '',
      );
    }
  }

  let body: string | undefined;
  const remainingArgs: Record<string, any> = {};
  for (const [k, v] of Object.entries(args || {})) {
    if (!usedInUrl.has(k)) remainingArgs[k] = v;
  }

  if (['GET', 'HEAD'].includes(method)) {
    for (const [k, v] of Object.entries(remainingArgs)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }
  } else {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    body = JSON.stringify(remainingArgs);
  }

  const res = await fetch(url.toString(), {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let parsed: any = text.slice(0, 8000);
  try {
    parsed = JSON.parse(text);
  } catch {
    // keep text
  }
  return { status_code: res.status, ok: res.ok, body: parsed };
}

function getToolDeclarations(allowed: string[]): FunctionDeclaration[] {
  const defs: Record<string, FunctionDeclaration> = {
    calculator: {
      name: 'calculator',
      description: 'Evaluate an arithmetic expression exactly.',
      parameters: {
        type: Type.OBJECT,
        properties: { expression: { type: Type.STRING, description: 'Arithmetic expression e.g. "(12 + 8) * 3.5"' } },
        required: ['expression'],
      },
    },
    datetime: {
      name: 'datetime',
      description: 'Get current ISO date/time or add/subtract/diff dates.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          operation: { type: Type.STRING, description: 'now, add, subtract, or diff' },
          value: { type: Type.STRING, description: 'ISO date string' },
          other: { type: Type.STRING, description: 'Second ISO date string for diff' },
          amount: { type: Type.NUMBER, description: 'Amount to add/subtract' },
          unit: { type: Type.STRING, description: 'seconds, minutes, hours, days, weeks' },
        },
        required: ['operation'],
      },
    },
    json_tools: {
      name: 'json_tools',
      description: 'Parse JSON string or read a dot-path field from JSON data.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          operation: { type: Type.STRING, description: 'parse or get' },
          data: { type: Type.STRING, description: 'JSON string' },
          path: { type: Type.STRING, description: 'Dot path to extract' },
        },
        required: ['operation', 'data'],
      },
    },
    text_tools: {
      name: 'text_tools',
      description: 'Deterministic text operations: length, word_count, upper, lower, trim, replace, split, truncate.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          operation: { type: Type.STRING },
          text: { type: Type.STRING },
          find: { type: Type.STRING },
          replace: { type: Type.STRING },
        },
        required: ['operation', 'text'],
      },
    },
    data_aggregate: {
      name: 'data_aggregate',
      description: 'Aggregate numeric values from an array of records (sum, avg, min, max, count).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          operation: { type: Type.STRING },
          items: { type: Type.ARRAY, items: { type: Type.OBJECT } },
          field: { type: Type.STRING },
        },
        required: ['operation', 'items'],
      },
    },
    http_get: {
      name: 'http_get',
      description: 'Fetch a public URL with HTTP GET.',
      parameters: {
        type: Type.OBJECT,
        properties: { url: { type: Type.STRING } },
        required: ['url'],
      },
    },
  };
  return allowed.map((id) => defs[id]).filter(Boolean);
}

function resolveGeminiKey(modelCfg: any, userId: string): string {
  const store = getStore();
  const credId = modelCfg?.credential_id;
  if (credId) {
    const cred = store.credentials.get(credId);
    if (cred && cred.userId === userId && cred.data.api_key) {
      return cred.data.api_key.trim();
    }
    // If credential_id is stale (e.g., from an earlier session), fall through to the user's current saved gemini_api_key
  }
  // Prefer the user's own saved Gemini API key credential before falling back to platform key
  for (const cred of Array.from(store.credentials.values())) {
    if (cred.userId === userId && cred.type === 'gemini_api_key' && cred.data.api_key) {
      return cred.data.api_key.trim();
    }
  }
  if (hasPlatformGeminiKey()) {
    return process.env.GEMINI_API_KEY!.trim();
  }
  throw makeNodeError(
    'MISSING_CREDENTIALS',
    'No Gemini API key configured. Add a free Gemini API key in Credentials and select it on the node.',
  );
}

function makeNodeError(category: NodeError['category'], message: string, technical_detail?: string): NodeError {
  return {
    category,
    message,
    technical_detail: technical_detail ?? null,
    retryable: category === 'TIMEOUT' || category === 'RATE_LIMIT' || category === 'PROVIDER_ERROR',
  };
}

function parseJsonSafe(text: string): any {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

/* ---------------- Single Node Executor ---------------- */

interface NodeExecResult {
  output: any;
  route?: string[];
  metadata?: Record<string, any>;
  pause?: { type: 'approval'; approval: ApprovalInfo } | { type: 'wait'; resumeAt: Date };
}

async function executeSingleNode(
  node: WorkflowNode,
  ctx: ExpressionContext,
  ex: StoredExecution,
  incomingInputs: Record<string, any>,
  edges: WorkflowEdge[],
  allNodes: Map<string, WorkflowNode>,
  log: (msg: string, data?: any, level?: string) => void,
): Promise<NodeExecResult> {
  const resolved = resolveNodeDefinition(node.operation, node.type);
  const op = resolved?.operation_id || node.operation || node.type;
  const cfg = node.config || {};

  switch (op) {
    case 'core.manual_trigger':
    case 'core.webhook_trigger':
    case 'core.chat_trigger':
    case 'core.form_trigger': {
      return { output: ctx.trigger };
    }

    case 'core.set': {
      const base = cfg.keep_input && ctx.input && typeof ctx.input === 'object' ? { ...ctx.input } : {};
      const fields = Array.isArray(cfg.fields) ? cfg.fields : [];
      for (const f of fields) {
        if (!f?.name) continue;
        let val = resolveExpressions(f.value, ctx);
        if (f.type === 'number' && val !== '' && val !== null && val !== undefined) val = Number(val);
        else if (f.type === 'boolean') val = val === true || val === 'true' || val === 1;
        else if (f.type === 'json' && typeof val === 'string') {
          try {
            val = JSON.parse(val);
          } catch {
            // keep string
          }
        }
        setByPath(base, String(f.name), val);
      }
      return { output: base };
    }

    case 'core.json_parse': {
      const raw = resolveExpressions(cfg.source, ctx);
      if (typeof raw !== 'string') return { output: raw };
      try {
        return { output: JSON.parse(raw) };
      } catch (err: any) {
        throw makeNodeError('NODE_EXECUTION', `JSON Parse failed: ${err?.message || 'invalid JSON'}`);
      }
    }

    case 'core.filter': {
      const items = resolveExpressions(cfg.items, ctx);
      if (!Array.isArray(items)) {
        throw makeNodeError('INVALID_MAPPING', 'Filter expected an array for Items.');
      }
      const kept: any[] = [];
      for (let i = 0; i < items.length; i++) {
        const itemCtx: ExpressionContext = { ...ctx, item: items[i], loop: { index: i, count: items.length } };
        if (evaluateConditions(cfg.conditions, itemCtx)) kept.push(items[i]);
      }
      return { output: { items: kept, kept: kept.length, dropped: items.length - kept.length } };
    }

    case 'core.transform': {
      const mappings = cfg.mappings && typeof cfg.mappings === 'object' ? cfg.mappings : {};
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(mappings)) {
        setByPath(out, k, resolveExpressions(v, ctx));
      }
      return { output: out };
    }

    case 'core.array': {
      const raw = resolveExpressions(cfg.items, ctx);
      if (!Array.isArray(raw)) {
        throw makeNodeError('INVALID_MAPPING', 'Array node expected an array for Items.');
      }
      const operation = cfg.operation || 'count';
      const field = cfg.field ? String(cfg.field) : null;
      const getVal = (it: any) => (field ? getByPath(it, field) : it);
      let res: any = raw;

      if (operation === 'count') res = raw.length;
      else if (operation === 'reverse') res = [...raw].reverse();
      else if (operation === 'limit') res = raw.slice(0, Math.max(0, Number(cfg.limit) || 10));
      else if (operation === 'flatten') res = raw.flat();
      else if (operation === 'pluck') res = raw.map(getVal);
      else if (operation === 'unique') {
        const seen = new Set<string>();
        res = raw.filter((it) => {
          const key = JSON.stringify(getVal(it));
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      } else if (operation === 'sort') {
        const dir = cfg.order === 'desc' ? -1 : 1;
        res = [...raw].sort((a, b) => {
          const va = getVal(a);
          const vb = getVal(b);
          if (va === vb) return 0;
          return va > vb ? dir : -dir;
        });
      } else if (operation === 'chunk') {
        const size = Math.max(1, Number(cfg.size) || 2);
        const chunks: any[][] = [];
        for (let i = 0; i < raw.length; i += size) chunks.push(raw.slice(i, i + size));
        res = chunks;
      } else {
        const nums = raw.map((it) => Number(getVal(it))).filter((n) => !Number.isNaN(n));
        if (operation === 'sum') res = nums.reduce((a, b) => a + b, 0);
        else if (operation === 'avg') res = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
        else if (operation === 'min') res = nums.length ? Math.min(...nums) : null;
        else if (operation === 'max') res = nums.length ? Math.max(...nums) : null;
      }
      return { output: { result: res, count: Array.isArray(res) ? res.length : raw.length } };
    }

    case 'core.datetime': {
      const operation = cfg.operation || 'now';
      const val = cfg.value ? resolveExpressions(cfg.value, ctx) : null;
      const base = val ? new Date(val) : new Date();
      if (Number.isNaN(base.getTime())) {
        throw makeNodeError('NODE_EXECUTION', `Invalid date/time value: ${String(val)}`);
      }
      let outDate = base;
      let result: any = base.toISOString();
      if (operation === 'now') {
        outDate = new Date();
        result = outDate.toISOString();
      } else if (operation === 'add' || operation === 'subtract') {
        const sign = operation === 'subtract' ? -1 : 1;
        const unitMs: Record<string, number> = {
          seconds: 1000,
          minutes: 60_000,
          hours: 3_600_000,
          days: 86_400_000,
          weeks: 604_800_000,
        };
        outDate = new Date(base.getTime() + sign * (Number(cfg.amount) || 0) * (unitMs[cfg.unit || 'days'] || 86_400_000));
        result = outDate.toISOString();
      } else if (operation === 'diff') {
        const other = new Date(resolveExpressions(cfg.other, ctx));
        const unitMs: Record<string, number> = {
          seconds: 1000,
          minutes: 60_000,
          hours: 3_600_000,
          days: 86_400_000,
          weeks: 604_800_000,
        };
        result = (base.getTime() - other.getTime()) / (unitMs[cfg.unit || 'seconds'] || 1000);
      } else if (operation === 'start_of') {
        outDate = new Date(base);
        const s = cfg.start_of || 'day';
        if (s === 'hour') outDate.setUTCMinutes(0, 0, 0);
        else if (s === 'day') outDate.setUTCHours(0, 0, 0, 0);
        else if (s === 'week') {
          outDate.setUTCHours(0, 0, 0, 0);
          const day = outDate.getUTCDay();
          outDate.setUTCDate(outDate.getUTCDate() - ((day + 6) % 7));
        } else if (s === 'month') {
          outDate.setUTCDate(1);
          outDate.setUTCHours(0, 0, 0, 0);
        }
        result = outDate.toISOString();
      } else if (operation === 'format') {
        const fmt = String(cfg.format || '%Y-%m-%d');
        const pad = (n: number) => String(n).padStart(2, '0');
        result = fmt
          .replace(/%Y/g, String(base.getUTCFullYear()))
          .replace(/%m/g, pad(base.getUTCMonth() + 1))
          .replace(/%d/g, pad(base.getUTCDate()))
          .replace(/%H/g, pad(base.getUTCHours()))
          .replace(/%M/g, pad(base.getUTCMinutes()))
          .replace(/%S/g, pad(base.getUTCSeconds()));
      }
      return { output: { result, timestamp: Math.floor(outDate.getTime() / 1000) } };
    }

    case 'core.if': {
      const matched = evaluateConditions(cfg.conditions, ctx);
      const branch = matched ? 'true' : 'false';
      log(`Condition evaluated to ${branch}`);
      return { output: ctx.input, route: [branch], metadata: { matched, branch } };
    }

    case 'core.switch': {
      const cases = Array.isArray(cfg.cases) ? cfg.cases : [];
      const mode = cfg.mode || 'first';
      const matched: string[] = [];
      for (const c of cases) {
        if (evaluateConditions(c.conditions, ctx)) {
          matched.push(c.key);
          if (mode === 'first') break;
        }
      }
      const routes = matched.length > 0 ? matched : ['default'];
      log(`Switch routed to: ${routes.join(', ')}`);
      return { output: ctx.input, route: routes, metadata: { matched_cases: routes } };
    }

    case 'core.merge': {
      const mode = cfg.mode || 'by_input';
      const entries = Object.entries(incomingInputs);
      if (mode === 'append') {
        const items: any[] = [];
        for (const [, v] of entries) {
          if (Array.isArray(v)) items.push(...v);
          else if (v !== undefined) items.push(v);
        }
        return { output: { items, count: items.length } };
      }
      if (mode === 'merge_objects') {
        const merged: Record<string, any> = {};
        for (const [, v] of entries) {
          if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(merged, v);
        }
        return { output: merged };
      }
      return { output: { ...incomingInputs } };
    }

    case 'core.loop': {
      const items = resolveExpressions(cfg.items, ctx);
      if (!Array.isArray(items)) {
        throw makeNodeError('INVALID_MAPPING', 'Loop expected an array for Items.');
      }
      const maxItems = Math.max(1, Number(cfg.max_items) || 100);
      const slice = items.slice(0, maxItems);
      const bodyNodes = collectLoopBodyNodes(node.id, edges);
      const results: any[] = [];
      const errors: any[] = [];
      let succeeded = 0;
      let failed = 0;

      for (let i = 0; i < slice.length; i++) {
        const item = slice[i];
        const iterOutputs: Record<string, { output: any }> = { ...ctx.nodes };
        let lastOutput: any = item;
        try {
          for (const bnId of bodyNodes) {
            const bn = allNodes.get(bnId);
            if (!bn) continue;
            const iterCtx: ExpressionContext = {
              ...ctx,
              input: lastOutput,
              nodes: iterOutputs,
              item,
              loop: { index: i, count: slice.length },
            };
            const r = await executeSingleNode(bn, iterCtx, ex, { main: lastOutput }, edges, allNodes, log);
            lastOutput = r.output;
            iterOutputs[bn.id] = { output: r.output };
          }
          results.push(lastOutput);
          succeeded += 1;
        } catch (err: any) {
          failed += 1;
          errors.push({ index: i, error: err?.message || String(err) });
          if (cfg.on_item_error !== 'continue') {
            throw makeNodeError('NODE_EXECUTION', `Loop failed at item ${i}: ${err?.message || String(err)}`);
          }
        }
      }
      return {
        output: { results, count: slice.length, succeeded, failed, errors, items: slice },
        route: ['done'],
      };
    }

    case 'core.wait': {
      let delayMs = 0;
      if (cfg.mode === 'until' && cfg.until) {
        const target = new Date(resolveExpressions(cfg.until, ctx));
        delayMs = Math.max(0, target.getTime() - Date.now());
      } else {
        const amount = Number(resolveExpressions(cfg.amount, ctx)) || 0;
        const unitMs: Record<string, number> = {
          seconds: 1000,
          minutes: 60_000,
          hours: 3_600_000,
          days: 86_400_000,
        };
        delayMs = Math.max(0, amount * (unitMs[cfg.unit || 'seconds'] || 1000));
      }
      if (delayMs <= 3000) {
        if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
        return { output: ctx.input, metadata: { waited_ms: delayMs, paused: false } };
      }
      const resumeAt = new Date(Date.now() + delayMs);
      return { output: ctx.input, pause: { type: 'wait', resumeAt }, metadata: { resume_at: resumeAt.toISOString(), paused: true } };
    }

    case 'core.code': {
      const code = String(cfg.code || '').trim();
      const logs: string[] = [];
      const print = (...args: any[]) => logs.push(args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' '));
      const nodesFlat: Record<string, any> = {};
      for (const [k, v] of Object.entries(ctx.nodes)) nodesFlat[k] = v.output;

      // Support JS code directly (and gracefully translate trivial Python-style `return {...}` / `#` comments)
      const jsCode = code
        .split('\n')
        .map((line) => (line.trimStart().startsWith('#') ? `// ${line}` : line))
        .join('\n')
        .replace(/\bNone\b/g, 'null')
        .replace(/\bTrue\b/g, 'true')
        .replace(/\bFalse\b/g, 'false');

      try {
        // eslint-disable-next-line no-new-func
        const fn = new Function('input', 'nodes', 'trigger', 'execution', 'item', 'loop', 'print', 'console', `"use strict";\n${jsCode}`);
        const out = fn(ctx.input, nodesFlat, ctx.trigger, ctx.execution, ctx.item, ctx.loop, print, { log: print });
        if (logs.length) log('Code output', logs);
        return { output: out === undefined ? null : out };
      } catch (err: any) {
        throw makeNodeError('NODE_EXECUTION', `Code execution error: ${err?.message || String(err)}`);
      }
    }

    case 'core.end': {
      const output = cfg.output !== null && cfg.output !== undefined && cfg.output !== ''
        ? resolveExpressions(cfg.output, ctx)
        : ctx.input;
      return { output };
    }

    case 'http.request': {
      const urlStr = String(resolveExpressions(cfg.url, ctx) || '').trim();
      let url: URL;
      try {
        url = new URL(urlStr);
      } catch {
        throw makeNodeError('INVALID_MAPPING', `Invalid URL: "${urlStr}"`);
      }

      const query = resolveExpressions(cfg.query || {}, ctx);
      if (query && typeof query === 'object') {
        for (const [k, v] of Object.entries(query)) {
          if (k) url.searchParams.set(k, String(v ?? ''));
        }
      }

      const headers: Record<string, string> = {};
      const rawHeaders = resolveExpressions(cfg.headers || {}, ctx);
      if (rawHeaders && typeof rawHeaders === 'object') {
        for (const [k, v] of Object.entries(rawHeaders)) {
          if (k) headers[k] = String(v ?? '');
        }
      }

      // Attach credential if configured
      if (cfg.auth?.type && cfg.auth.type !== 'none' && cfg.auth.credential_id) {
        const cred = getStore().credentials.get(cfg.auth.credential_id);
        if (!cred || cred.userId !== ex.userId) {
          throw makeNodeError('MISSING_CREDENTIALS', 'HTTP Request credential not found.');
        }
        if (cfg.auth.type === 'bearer') headers['Authorization'] = `Bearer ${cred.data.token}`;
        else if (cfg.auth.type === 'basic') {
          const b64 = Buffer.from(`${cred.data.username}:${cred.data.password}`).toString('base64');
          headers['Authorization'] = `Basic ${b64}`;
        } else if (cfg.auth.type === 'header') {
          headers[cred.data.name] = cred.data.value;
        }
      }

      const method = String(cfg.method || 'GET').toUpperCase();
      let body: string | undefined;
      if (!['GET', 'HEAD'].includes(method) && cfg.body_type && cfg.body_type !== 'none') {
        const resolvedBody = resolveExpressions(cfg.body, ctx);
        if (cfg.body_type === 'json') {
          headers['Content-Type'] = headers['Content-Type'] || 'application/json';
          body = typeof resolvedBody === 'string' ? resolvedBody : JSON.stringify(resolvedBody ?? {});
        } else if (cfg.body_type === 'form') {
          headers['Content-Type'] = headers['Content-Type'] || 'application/x-www-form-urlencoded';
          const params = new URLSearchParams();
          if (resolvedBody && typeof resolvedBody === 'object') {
            for (const [k, v] of Object.entries(resolvedBody)) params.set(k, String(v ?? ''));
          }
          body = params.toString();
        } else {
          body = typeof resolvedBody === 'string' ? resolvedBody : JSON.stringify(resolvedBody ?? '');
        }
      }

      const timeoutMs = Math.max(1000, Math.min(120_000, (Number(cfg.timeout_seconds) || 30) * 1000));
      const started = Date.now();
      const res = await fetch(url.toString(), {
        method,
        headers,
        body,
        redirect: cfg.follow_redirects === false ? 'manual' : 'follow',
        signal: AbortSignal.timeout(timeoutMs),
      });
      const elapsed_ms = Date.now() - started;
      const text = await res.text();
      let parsedBody: any = text;
      const fmt = cfg.response_format || 'auto';
      if (fmt === 'json' || (fmt === 'auto' && (res.headers.get('content-type') || '').includes('json'))) {
        try {
          parsedBody = JSON.parse(text);
        } catch {
          // keep text
        }
      }
      if (!res.ok && !cfg.ignore_http_errors) {
        throw makeNodeError('PROVIDER_ERROR', `HTTP ${res.status} from ${url.hostname}`, text.slice(0, 400));
      }
      const resHeaders: Record<string, string> = {};
      res.headers.forEach((v, k) => {
        resHeaders[k] = v;
      });
      return {
        output: { status_code: res.status, headers: resHeaders, body: parsedBody, url: res.url || url.toString(), elapsed_ms },
      };
    }

    case 'ai.generate': {
      const apiKey = resolveGeminiKey(cfg.model, ex.userId);
      const modelId = resolveActiveGeminiModel(cfg.model?.model);
      const ai = createGeminiClient(apiKey);

      const systemPrompt = String(resolveExpressions(cfg.system_prompt || '', ctx) || '').trim();
      const promptSource = cfg.prompt_source || 'define';
      const userPrompt =
        promptSource === 'connected'
          ? resolveConnectedPrompt(ctx)
          : String(resolveExpressions(cfg.prompt || '', ctx) || '').trim();
      const mappedInputs = resolveExpressions(cfg.inputs || {}, ctx);
      const hasInputs = mappedInputs && typeof mappedInputs === 'object' && Object.keys(mappedInputs).length > 0;

      if (!userPrompt && !hasInputs) {
        throw makeNodeError('MISSING_INPUT', 'Prompt is empty. Provide a prompt or connect upstream input.');
      }

      const fullPrompt = hasInputs
        ? `${userPrompt}\n\nInputs (JSON):\n${JSON.stringify(mappedInputs, null, 2)}`
        : userPrompt;

      // Support optional few-shot messages array
      const contents: any[] = [];
      const fewShot = Array.isArray(cfg.messages) ? cfg.messages : [];
      for (const m of fewShot) {
        const text = String(resolveExpressions(m?.content || '', ctx) || '').trim();
        if (!text) continue;
        contents.push({
          role: m.role === 'assistant' || m.role === 'model' ? 'model' : 'user',
          parts: [{ text }],
        });
      }
      contents.push({ role: 'user', parts: [{ text: fullPrompt }] });

      const isJson = cfg.output_format === 'json';
      const useSearch = Boolean(cfg.grounding?.google_search);
      const useUrlContext = Boolean(cfg.grounding?.url_context);

      const config: Record<string, any> = {
        maxOutputTokens: Math.max(64, Number(cfg.model?.max_output_tokens) || 2048),
      };
      if (systemPrompt) config.systemInstruction = systemPrompt;

      const thinkingConfig = resolveThinkingConfig(modelId, cfg.model?.thinking_level);
      if (thinkingConfig) config.thinkingConfig = thinkingConfig;

      if (cfg.model?.seed !== undefined && cfg.model?.seed !== null && cfg.model?.seed !== '') {
        const seedNum = Number(cfg.model.seed);
        if (Number.isFinite(seedNum)) config.seed = Math.trunc(seedNum);
      }

      const tools: any[] = [];
      if (useSearch) tools.push({ googleSearch: {} });
      if (useUrlContext) tools.push({ urlContext: {} });
      if (tools.length > 0) config.tools = tools;

      // Structured JSON output (note: Gemini allows responseSchema alongside search on Gemini 4,
      // and we also guard with auto-repair if parsing fails)
      if (isJson) {
        config.responseMimeType = 'application/json';
        if (cfg.output_schema && typeof cfg.output_schema === 'object' && Object.keys(cfg.output_schema).length > 0) {
          config.responseSchema = toGenAiSchema(cfg.output_schema);
        }
      }

      const maxRetries = Math.max(0, Math.min(4, Number(cfg.max_retries ?? 1)));
      const maxRepairs = Math.max(0, Math.min(3, Number(cfg.max_repair_attempts ?? 1)));

      let response: any = null;
      let activeModelId = modelId;
      let lastErr: any = null;
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
          const failoverRes = await generateContentWithFailover({
            apiKey,
            model: activeModelId,
            contents,
            config,
            thinkingLevel: cfg.model?.thinking_level || 'LOW',
            onFailover: (fromM, toM, reason) => {
              log(`Free-tier failover: switched from ${fromM} to ${toM}`, { reason }, 'warning');
            },
          });
          response = failoverRes.response;
          activeModelId = failoverRes.modelUsed;
          if (failoverRes.searchStripped) {
            log('Completed without Google Search grounding due to free-tier search grounding quota/schema restriction.', null, 'warning');
          }
          lastErr = null;
          break;
        } catch (err: any) {
          lastErr = err;
          if (attempt < maxRetries) {
            log(`Gemini generate attempt ${attempt + 1} failed, retrying...`, { error: err?.message }, 'warning');
            await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
          }
        }
      }
      if (lastErr || !response) {
        throw makeNodeError('MODEL_ERROR', formatGeminiError(lastErr, activeModelId), String(lastErr?.message || lastErr || '').slice(0, 400));
      }

      let text = response.text || '';
      const groundingSources = extractGroundingSources(response);
      let result: any = text;

      if (isJson) {
        let parsedOk = false;
        try {
          result = parseJsonSafe(text);
          parsedOk = true;
        } catch {
          // Run JSON auto-fix attempts if configured
          for (let r = 0; r < maxRepairs; r++) {
            log(`Attempting JSON auto-repair (${r + 1}/${maxRepairs})`);
            const repairFailover = await generateContentWithFailover({
              apiKey,
              model: activeModelId,
              contents: `Convert the following text into strictly valid JSON matching the required schema. Return ONLY JSON.\n\nText:\n${text}`,
              config: {
                responseMimeType: 'application/json',
                ...(config.responseSchema ? { responseSchema: config.responseSchema } : {}),
              },
              thinkingLevel: 'LOW',
            });
            activeModelId = repairFailover.modelUsed;
            text = repairFailover.response.text || '';
            try {
              result = parseJsonSafe(text);
              parsedOk = true;
              break;
            } catch {
              // continue repair loop
            }
          }
        }
        if (!parsedOk) {
          throw makeNodeError('STRUCTURED_OUTPUT_INVALID', 'Model did not return valid JSON.', text.slice(0, 400));
        }
      }

      return {
        output: {
          result,
          provider: 'gemini',
          model: activeModelId,
          grounding_sources: groundingSources,
          usage: response.usageMetadata || {},
          finish_reason: response.candidates?.[0]?.finishReason || 'STOP',
        },
      };
    }

    case 'ai.agent': {
      const primaryKey = resolveGeminiKey(cfg.model, ex.userId);
      const primaryModelId = resolveActiveGeminiModel(cfg.model?.model);
      const fallbackModelCfg = cfg.fallback_model && cfg.fallback_model.model ? cfg.fallback_model : null;

      let activeModelId = primaryModelId;
      let activeAi = createGeminiClient(primaryKey);
      let activeThinkingLevel: string | null | undefined = cfg.model?.thinking_level || 'MEDIUM';
      let fallbackUsed = false;
      let fallbackReason: string | null = null;

      const agentType = String(cfg.agent_type || 'tools_agent');
      const promptSource = String(cfg.prompt_source || 'define');
      const baseInstructions = String(resolveExpressions(cfg.instructions || '', ctx) || '').trim();
      const rawTask =
        promptSource === 'connected'
          ? resolveConnectedPrompt(ctx)
          : String(resolveExpressions(cfg.task || '', ctx) || '').trim();
      const mappedInputs = resolveExpressions(cfg.inputs || {}, ctx);
      const hasInputs = mappedInputs && typeof mappedInputs === 'object' && Object.keys(mappedInputs).length > 0;

      const allowedBuiltinTools: string[] = Array.isArray(cfg.tools) ? cfg.tools : [];
      const composioSlugs: string[] = Array.isArray(cfg.composio_tools)
        ? cfg.composio_tools.map((s: any) => String(s || '').trim().toUpperCase()).filter(Boolean)
        : [];
      const customHttpTools: CustomHttpTool[] = Array.isArray(cfg.custom_http_tools)
        ? cfg.custom_http_tools.filter((t: any) => t && t.name && t.url)
        : [];
      const useSearch = Boolean(cfg.grounding?.google_search);
      const useUrlContext = Boolean(cfg.grounding?.url_context);

      const maxIterations = Math.max(1, Math.min(20, Number(cfg.limits?.max_iterations) || 8));
      const maxToolCalls = Math.max(1, Math.min(40, Number(cfg.limits?.max_tool_calls) || 15));
      const perToolTimeoutMs = Math.max(2000, Math.min(60_000, (Number(cfg.limits?.tool_timeout_seconds) || 15) * 1000));
      const toolChoice = String(cfg.options?.tool_choice || 'auto').toLowerCase();
      const returnIntermediateSteps = cfg.options?.return_intermediate_steps !== false;
      const requireSideEffectApproval = Boolean(cfg.options?.require_approval_for_side_effects);

      // Build unified tool registry for this agent invocation
      const declarations: FunctionDeclaration[] = [];
      const toolExecutors = new Map<
        string,
        {
          source: 'builtin' | 'composio' | 'http';
          sideEffects: boolean;
          exec: (args: Record<string, any>) => Promise<any>;
        }
      >();

      if (agentType !== 'conversational') {
        for (const decl of getToolDeclarations(allowedBuiltinTools)) {
          declarations.push(decl);
          const toolId = decl.name!;
          toolExecutors.set(toolId, {
            source: 'builtin',
            sideEffects: false,
            exec: (args) => runBuiltinTool(toolId, args),
          });
        }

        // Composio External App Tools
        for (const slug of composioSlugs) {
          const spec = await resolveComposioActionSpec(ex.userId, slug);
          if (!spec) continue;
          const fnName = sanitizeToolName(spec.slug);
          declarations.push({
            name: fnName,
            description: `[Composio · ${spec.toolkit}] ${spec.name}: ${spec.description}`,
            parameters: toGenAiSchema(spec.parameters),
          });
          toolExecutors.set(fnName, {
            source: 'composio',
            sideEffects: spec.side_effects,
            exec: (args) =>
              executeComposioAction(ex.userId, spec.slug, args, {
                credentialId: cfg.composio_credential_id || null,
              }),
          });
        }

        // Custom HTTP Endpoint Tools
        for (const httpTool of customHttpTools) {
          const fnName = sanitizeToolName(httpTool.name);
          const paramSchema =
            httpTool.parameters_schema && Object.keys(httpTool.parameters_schema).length > 0
              ? toGenAiSchema(httpTool.parameters_schema)
              : {
                  type: Type.OBJECT,
                  properties: {
                    query: { type: Type.STRING, description: 'Input parameter for the HTTP request' },
                  },
                };
          declarations.push({
            name: fnName,
            description: `[Custom HTTP ${httpTool.method || 'GET'}] ${httpTool.description || httpTool.url}`,
            parameters: paramSchema,
          });
          const methodUpper = String(httpTool.method || 'GET').toUpperCase();
          toolExecutors.set(fnName, {
            source: 'http',
            sideEffects: !['GET', 'HEAD'].includes(methodUpper),
            exec: (args) => runCustomHttpTool(httpTool, args, perToolTimeoutMs),
          });
        }
      }

      // Build system instructions (incorporate agent_type strategy)
      let systemInstruction = baseInstructions || 'You are a helpful autonomous AI agent.';
      if (agentType === 'plan_and_execute') {
        systemInstruction = `${systemInstruction}\n\nExecution strategy: First formulate a clear numbered plan before calling tools, execute each step carefully, verify every tool result, and then provide a concise final answer.`;
      }

      // Window Buffer Memory (session memory)
      const memoryMode = cfg.memory?.mode || 'none';
      const windowSize = Math.max(1, Math.min(50, Number(cfg.memory?.window_size) || 10));
      const resolvedSessionKey = String(resolveExpressions(cfg.memory?.session_key || 'default', ctx) || 'default').trim() || 'default';
      const memoryMapKey = `${ex.userId}:${ex.workflow_id}:${node.id}:${resolvedSessionKey}`;
      const existingHistory = memoryMode !== 'none' ? getStore().agentMemory.get(memoryMapKey) || [] : [];

      const contents: any[] = [];
      if (existingHistory.length > 0) {
        const recent = existingHistory.slice(-windowSize * 2);
        for (const turn of recent) {
          contents.push({ role: turn.role, parts: [{ text: turn.text }] });
        }
      }

      const userTurnText = `${rawTask || 'Complete the task based on the instructions.'}${hasInputs ? `\n\nInputs:\n${JSON.stringify(mappedInputs, null, 2)}` : ''}`;
      contents.push({ role: 'user', parts: [{ text: userTurnText }] });

      const toolCallsLog: any[] = [];
      const intermediateSteps: any[] = [];
      const groundingSourcesMap = new Map<string, { title: string; url: string }>();
      let iterations = 0;
      let finalText = '';
      let usage: any = {};

      const wantStructuredOutput =
        (Boolean(cfg.require_output_parser) || (cfg.output_schema && Object.keys(cfg.output_schema).length > 0)) &&
        cfg.output_schema &&
        typeof cfg.output_schema === 'object' &&
        Object.keys(cfg.output_schema).length > 0;

      const hasServerTools = useSearch || useUrlContext;
      const hasFnTools = declarations.length > 0;

      const seenToolCallSigs = new Set<string>();

      for (let i = 0; i < maxIterations; i++) {
        iterations += 1;
        const isLastIteration = i === maxIterations - 1;
        const toolsArr: any[] = [];
        if (useSearch) toolsArr.push({ googleSearch: {} });
        if (useUrlContext) toolsArr.push({ urlContext: {} });
        // On the final iteration, omit functionDeclarations so the model is forced to synthesize its final answer
        if (hasFnTools && !isLastIteration) toolsArr.push({ functionDeclarations: declarations });

        const config: Record<string, any> = {
          systemInstruction,
          maxOutputTokens: Math.max(128, Number(cfg.model?.max_output_tokens) || 4096),
        };
        const thinkingConfig = resolveThinkingConfig(activeModelId, activeThinkingLevel);
        if (thinkingConfig) config.thinkingConfig = thinkingConfig;

        if (cfg.model?.seed !== undefined && cfg.model?.seed !== null && cfg.model?.seed !== '') {
          const seedNum = Number(cfg.model.seed);
          if (Number.isFinite(seedNum)) config.seed = Math.trunc(seedNum);
        }

        if (toolsArr.length > 0) {
          config.tools = toolsArr;
          const toolConfig: Record<string, any> = {};
          const activeHasFn = hasFnTools && !isLastIteration;
          // CRITICAL: Hybrid server-side grounding + function calling requires includeServerSideToolInvocations
          if (hasServerTools && activeHasFn) {
            toolConfig.includeServerSideToolInvocations = true;
          }
          if (activeHasFn && !hasServerTools) {
            if (toolChoice === 'any' && i === 0) {
              toolConfig.functionCallingConfig = { mode: FunctionCallingConfigMode.ANY };
            } else if (toolChoice === 'none') {
              toolConfig.functionCallingConfig = { mode: FunctionCallingConfigMode.NONE };
            }
          }
          if (Object.keys(toolConfig).length > 0) {
            config.toolConfig = toolConfig;
          }
        } else if (wantStructuredOutput) {
          config.responseMimeType = 'application/json';
          config.responseSchema = toGenAiSchema(cfg.output_schema);
        }

        let response: any;
        try {
          const failoverRes = await generateContentWithFailover({
            apiKey: primaryKey,
            model: activeModelId,
            contents,
            config,
            thinkingLevel: activeThinkingLevel,
            onFailover: (fromM, toM, reason) => {
              fallbackUsed = true;
              fallbackReason = reason;
              log(`Free-tier failover: switched agent model from ${fromM} to ${toM}`, { reason }, 'warning');
            },
          });
          response = failoverRes.response;
          activeModelId = failoverRes.modelUsed;
        } catch (err: any) {
          if (!fallbackUsed && fallbackModelCfg) {
            fallbackUsed = true;
            fallbackReason = formatGeminiError(err, activeModelId);
            activeModelId = resolveActiveGeminiModel(fallbackModelCfg.model);
            const fbKey = resolveGeminiKey(fallbackModelCfg, ex.userId);
            activeAi = createGeminiClient(fbKey);
            activeThinkingLevel = fallbackModelCfg.thinking_level || 'LOW';
            log(`Primary model failed (${fallbackReason}); switching to fallback ${activeModelId}`, null, 'warning');
            try {
              const fbRes = await generateContentWithFailover({
                apiKey: fbKey,
                model: activeModelId,
                contents,
                config,
                thinkingLevel: activeThinkingLevel,
              });
              response = fbRes.response;
              activeModelId = fbRes.modelUsed;
            } catch (fbErr: any) {
              throw makeNodeError(
                'MODEL_ERROR',
                formatGeminiError(fbErr, activeModelId),
                String(fbErr?.message || fbErr || '').slice(0, 400),
              );
            }
          } else {
            throw makeNodeError(
              'MODEL_ERROR',
              formatGeminiError(err, activeModelId),
              String(err?.message || err || '').slice(0, 400),
            );
          }
        }

        usage = response.usageMetadata || usage;
        for (const src of extractGroundingSources(response)) {
          groundingSourcesMap.set(src.url, src);
        }

        const calls = response.functionCalls;
        if (!calls || calls.length === 0) {
          finalText = response.text || '';
          intermediateSteps.push({
            step: iterations,
            type: 'final_answer',
            text: finalText.slice(0, 400),
          });
          break;
        }

        // Detect duplicate tool-call loops (e.g. calling `datetime` with identical args repeatedly)
        const allCallsRepeated = calls.every((c: any) => {
          const sig = `${c.name}:${JSON.stringify(c.args || {})}`;
          return seenToolCallSigs.has(sig);
        });
        if (allCallsRepeated) {
          log('Detected repeated identical tool call; moving directly to final answer synthesis.');
          if (response.text && String(response.text).trim()) {
            finalText = String(response.text).trim();
          }
          break;
        }
        for (const c of calls) {
          seenToolCallSigs.add(`${c.name}:${JSON.stringify(c.args || {})}`);
        }

        // Preserve complete model content turn (including thoughtSignature for Gemini 3/4 multi-turn tool calling)
        const modelContent = response.candidates?.[0]?.content;
        if (modelContent) {
          contents.push(modelContent);
        } else {
          contents.push({ role: 'model', parts: calls.map((c: any) => ({ functionCall: c })) });
        }

        const toolResponseParts: any[] = [];
        for (const call of calls) {
          if (toolCallsLog.length >= maxToolCalls) {
            toolResponseParts.push({
              functionResponse: {
                ...(call.id ? { id: call.id } : {}),
                name: call.name,
                response: { error: `Maximum tool call limit (${maxToolCalls}) reached.` },
              },
            });
            continue;
          }

          const toolName = call.name || '';
          const args = (call.args as Record<string, any>) || {};
          const executor = toolExecutors.get(toolName);
          const tStart = Date.now();
          log(`Agent calling ${executor?.source || 'tool'}: ${toolName}`, args);

          if (!executor) {
            const errMsg = `Tool "${toolName}" is not enabled on this agent.`;
            toolCallsLog.push({ tool: toolName, source: 'unknown', args, error: errMsg, ok: false });
            intermediateSteps.push({ step: iterations, type: 'tool_error', tool: toolName, args, error: errMsg, duration_ms: 0 });
            toolResponseParts.push({
              functionResponse: {
                ...(call.id ? { id: call.id } : {}),
                name: toolName,
                response: { error: errMsg },
              },
            });
            continue;
          }

          if (requireSideEffectApproval && executor.sideEffects) {
            const blockedMsg = `Side-effect tool "${toolName}" requires human approval before execution (guardrail enabled).`;
            toolCallsLog.push({ tool: toolName, source: executor.source, args, error: blockedMsg, ok: false, guarded: true });
            intermediateSteps.push({
              step: iterations,
              type: 'guardrail_blocked',
              tool: toolName,
              source: executor.source,
              args,
              error: blockedMsg,
              duration_ms: 0,
            });
            toolResponseParts.push({
              functionResponse: {
                ...(call.id ? { id: call.id } : {}),
                name: toolName,
                response: { error: blockedMsg },
              },
            });
            continue;
          }

          try {
            const toolOut = await executor.exec(args);
            const dur = Date.now() - tStart;
            toolCallsLog.push({ tool: toolName, source: executor.source, args, output: toolOut, ok: true, duration_ms: dur });
            intermediateSteps.push({
              step: iterations,
              type: 'tool_call',
              tool: toolName,
              source: executor.source,
              args,
              output: toolOut,
              duration_ms: dur,
            });
            toolResponseParts.push({
              functionResponse: {
                ...(call.id ? { id: call.id } : {}),
                name: toolName,
                response: { result: toolOut },
              },
            });
          } catch (err: any) {
            const dur = Date.now() - tStart;
            const errMsg = err?.message || String(err);
            toolCallsLog.push({ tool: toolName, source: executor.source, args, error: errMsg, ok: false, duration_ms: dur });
            intermediateSteps.push({
              step: iterations,
              type: 'tool_error',
              tool: toolName,
              source: executor.source,
              args,
              error: errMsg,
              duration_ms: dur,
            });
            toolResponseParts.push({
              functionResponse: {
                ...(call.id ? { id: call.id } : {}),
                name: toolName,
                response: { error: errMsg },
              },
            });
          }
        }
        contents.push({ role: 'user', parts: toolResponseParts });
      }

      // Guarantee a non-empty final synthesis if the loop exited with an empty finalText
      if (!finalText.trim()) {
        log('Synthesizing final agent response after tool execution');
        const toolSummary = toolCallsLog
          .map((tc) => `- ${tc.tool}(${JSON.stringify(tc.args || {})}) => ${JSON.stringify(tc.output ?? tc.error ?? {})}`)
          .join('\n');
        const synthPrompt = [
          `System instructions:\n${systemInstruction}`,
          `User task:\n${userTurnText}`,
          toolSummary ? `Tool results collected:\n${toolSummary}` : '',
          `Provide a complete, detailed, and accurate response fulfilling the user task above.`,
        ]
          .filter(Boolean)
          .join('\n\n');
        const synthRes = await generateContentWithFailover({
          apiKey: primaryKey,
          model: activeModelId,
          contents: synthPrompt,
          config: {
            systemInstruction,
            maxOutputTokens: Math.max(512, Number(cfg.model?.max_output_tokens) || 4096),
            ...(useSearch ? { tools: [{ googleSearch: {} }] } : {}),
          },
          thinkingLevel: 'LOW',
        });
        activeModelId = synthRes.modelUsed;
        finalText = (synthRes.response.text || '').trim();
        for (const src of extractGroundingSources(synthRes.response)) {
          groundingSourcesMap.set(src.url, src);
        }
      }

      // Structured Output Parser finalization pass when tools were enabled + schema required
      let result: any = finalText;
      if (wantStructuredOutput) {
        let needsParserPass = false;
        try {
          const parsedCandidate = parseJsonSafe(finalText);
          // Check if the parsed object has all empty string values (e.g. {"summary": "", "email_subject": ""})
          const vals = parsedCandidate && typeof parsedCandidate === 'object' ? Object.values(parsedCandidate) : [];
          const allEmptyStrings =
            vals.length > 0 && vals.every((v) => v === '' || v === null || v === undefined);
          if (allEmptyStrings) {
            needsParserPass = true;
          } else {
            result = parsedCandidate;
          }
        } catch {
          needsParserPass = true;
        }

        if (needsParserPass) {
          log('Running Structured Output Parser pass to enforce non-empty JSON schema');
          const toolSummary = toolCallsLog
            .slice(-6)
            .map((tc) => `- ${tc.tool}: ${JSON.stringify(tc.output ?? tc.error ?? {})}`)
            .join('\n');
          const parserPrompt = [
            `Complete the task and format the output as strictly valid JSON matching the required schema.`,
            `CRITICAL RULE: NEVER return empty strings ("") for required fields like summary, email_subject, company, or result. Populate every field with rich, complete, substantive content based on the task and findings below.`,
            `Agent instructions:\n${systemInstruction}`,
            `Task & Input:\n${userTurnText}`,
            toolSummary ? `Tool findings:\n${toolSummary}` : '',
            finalText ? `Draft agent response:\n${finalText}` : '',
          ]
            .filter(Boolean)
            .join('\n\n');

          const parserFailover = await generateContentWithFailover({
            apiKey: primaryKey,
            model: activeModelId,
            contents: parserPrompt,
            config: {
              responseMimeType: 'application/json',
              responseSchema: toGenAiSchema(cfg.output_schema),
            },
            thinkingLevel: 'LOW',
          });
          activeModelId = parserFailover.modelUsed;
          const parserRes = parserFailover.response;
          try {
            result = parseJsonSafe(parserRes.text || '');
          } catch {
            if (cfg.require_output_parser) {
              throw makeNodeError(
                'STRUCTURED_OUTPUT_INVALID',
                'Agent Structured Output Parser could not produce valid JSON.',
                (parserRes.text || finalText).slice(0, 400),
              );
            }
          }
        }
      }

      // Persist conversation turn to Window Buffer Memory
      let memoryTurns = 0;
      if (memoryMode !== 'none') {
        const nowIso = new Date().toISOString();
        const updated = [
          ...existingHistory,
          { role: 'user' as const, text: userTurnText, ts: nowIso },
          { role: 'model' as const, text: typeof result === 'string' ? result : JSON.stringify(result), ts: nowIso },
        ].slice(-windowSize * 2);
        getStore().agentMemory.set(memoryMapKey, updated);
        memoryTurns = Math.floor(updated.length / 2);
      }

      return {
        output: {
          result,
          provider: 'gemini',
          model: activeModelId,
          fallback_used: fallbackUsed,
          fallback_reason: fallbackReason,
          iterations,
          tool_calls: toolCallsLog,
          intermediate_steps: returnIntermediateSteps ? intermediateSteps : [],
          grounding_sources: Array.from(groundingSourcesMap.values()),
          memory_turns: memoryTurns,
          usage,
        },
      };
    }

    case 'composio.action': {
      const toolkit = String(cfg.toolkit || '').trim().toLowerCase();
      const action = String(cfg.action || '').trim().toUpperCase();
      if (!action) {
        throw makeNodeError('SCHEMA_VALIDATION', 'Select a Composio action to execute.');
      }
      const resolvedArgs: Record<string, any> = resolveExpressions(cfg.arguments || {}, ctx) || {};

      // Auto-recover empty body/subject/text fields when an upstream AI node output was referenced
      const extractUpstreamSummaryText = (): string => {
        for (const nOut of Object.values(ctx.nodes || {})) {
          const r = nOut?.output?.result ?? nOut?.output;
          if (!r) continue;
          if (typeof r === 'string' && r.trim()) return r.trim();
          if (typeof r === 'object') {
            const candidate = r.summary || r.body || r.text || r.content || r.executive_summary || r.result || r.answer;
            if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
            const nonEmpty = Object.entries(r)
              .filter(([, v]) => v !== '' && v !== null && v !== undefined)
              .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
              .join('\n');
            if (nonEmpty.trim()) return nonEmpty.trim();
          }
        }
        return '';
      };

      if (
        (action.includes('EMAIL') || action.includes('GMAIL') || action.includes('MAIL')) &&
        (!resolvedArgs.body || !String(resolvedArgs.body).trim())
      ) {
        const fallbackBody = extractUpstreamSummaryText();
        if (fallbackBody) resolvedArgs.body = fallbackBody;
      }
      if (
        (action.includes('EMAIL') || action.includes('GMAIL') || action.includes('MAIL')) &&
        (!resolvedArgs.subject || !String(resolvedArgs.subject).trim())
      ) {
        resolvedArgs.subject = 'Automated Research Summary';
      }

      const started = Date.now();
      log(`Executing Composio action ${action} (${toolkit || 'external'})`, resolvedArgs);
      try {
        const data = await executeComposioAction(ex.userId, action, resolvedArgs, {
          credentialId: cfg.credential_id || null,
          connectedAccountId: cfg.connected_account_id || null,
        });
        return {
          output: {
            toolkit,
            action,
            data,
            elapsed_ms: Date.now() - started,
          },
        };
      } catch (err: any) {
        throw makeNodeError('PROVIDER_ERROR', err?.message || `Composio action ${action} failed.`);
      }
    }

    case 'hitl.approval': {
      const title = String(resolveExpressions(cfg.title || 'Please review', ctx));
      const description = String(resolveExpressions(cfg.description || '', ctx));
      const data = resolveExpressions(cfg.review_data ?? '{{input}}', ctx);
      const approval: ApprovalInfo = {
        id: newId('apr'),
        execution_id: ex.id,
        workflow_id: ex.workflow_id,
        node_id: node.id,
        status: 'pending',
        title,
        description,
        data,
        comment: null,
        decided_by: null,
        decided_at: null,
        created_at: new Date().toISOString(),
      };
      getStore().approvals.set(approval.id, { ...approval, userId: ex.userId });
      return { output: null, pause: { type: 'approval', approval } };
    }

    default:
      throw makeNodeError('UNSUPPORTED_CAPABILITY', `Operation "${op}" is not supported.`);
  }
}

function collectLoopBodyNodes(loopNodeId: string, edges: WorkflowEdge[]): string[] {
  const body: string[] = [];
  const visited = new Set<string>();
  const queue = edges
    .filter((e) => e.source === loopNodeId && e.source_port === 'item')
    .map((e) => e.target);
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    body.push(id);
    for (const e of edges) {
      if (e.source === id && !visited.has(e.target)) queue.push(e.target);
    }
  }
  return body;
}

/* ---------------- Execution Orchestrator ---------------- */

export function startWorkflowExecution(
  workflowId: string,
  userId: string,
  definition: WorkflowDefinition,
  input: any,
  triggerType = 'manual',
): StoredExecution {
  const validation = validateWorkflow(definition, userId);
  if (!validation.valid) {
    const firstErr = validation.issues.find((i) => i.severity === 'error');
    throw new Error(firstErr?.message || 'Workflow is not valid.');
  }

  const now = new Date().toISOString();
  const id = newId('exec');
  const nodeMap = new Map(definition.nodes.map((n) => [n.id, n]));

  // Exclude loop body nodes from top-level execution order (the Loop node executes them per item)
  const loopBodySet = new Set<string>();
  for (const n of definition.nodes) {
    if (n.operation === 'core.loop' || n.type === 'loop_items') {
      for (const b of collectLoopBodyNodes(n.id, definition.edges)) loopBodySet.add(b);
    }
  }
  const topOrder = validation.order.filter((nid) => !loopBodySet.has(nid));

  const nodeRuns: NodeExecution[] = topOrder.map((nid, idx) => {
    const n = nodeMap.get(nid)!;
    return {
      node_id: n.id,
      operation: n.operation || n.type,
      label: n.label,
      position: idx,
      status: 'pending',
      attempts: 0,
      inputs: null,
      output: null,
      error: null,
      route: null,
      metadata: null,
      started_at: null,
      finished_at: null,
      duration_ms: null,
    };
  });

  const ex: StoredExecution = {
    id,
    workflow_id: workflowId,
    workflowId,
    userId,
    status: 'running',
    trigger_type: triggerType,
    correlation_id: newId('corr'),
    input: input ?? {},
    output: null,
    nodes: nodeRuns,
    logs: [{ node_id: null, level: 'info', message: `Execution started (${triggerType})`, data: null, ts: now }],
    workflow_definition: definition,
    approval: null,
    wait: null,
    created_at: now,
    started_at: now,
    finished_at: null,
    duration_ms: null,
    error: null,
    cancelled: false,
    resumeState: null,
  };

  getStore().executions.set(ex.id, ex);

  // Fire async execution loop without blocking the HTTP 202 response
  void runExecutionLoop(ex, topOrder, {}, input ?? {}, new Set());
  return ex;
}

async function runExecutionLoop(
  ex: StoredExecution,
  order: string[],
  nodeOutputs: Record<string, any>,
  triggerPayload: any,
  skippedNodes: Set<string>,
): Promise<void> {
  const def = ex.workflow_definition!;
  const nodeMap = new Map(def.nodes.map((n) => [n.id, n]));
  const edges = def.edges || [];
  const startMs = ex.started_at ? Date.parse(ex.started_at) : Date.now();

  const addLog = (nodeId: string | null, message: string, data: any = null, level = 'info') => {
    const entry: ExecutionLog = { node_id: nodeId, level, message, data, ts: new Date().toISOString() };
    ex.logs.push(entry);
  };

  let lastOutput: any = triggerPayload;

  for (let idx = 0; idx < order.length; idx++) {
    const nodeId = order[idx];
    if (ex.cancelled) {
      ex.status = 'cancelled';
      ex.finished_at = new Date().toISOString();
      ex.duration_ms = Date.now() - startMs;
      return;
    }

    const node = nodeMap.get(nodeId);
    const runRec = ex.nodes.find((r) => r.node_id === nodeId);
    if (!node || !runRec) continue;

    // Determine if this node should run based on incoming edges
    const incomingEdges = edges.filter((e) => e.target === nodeId);
    const resolvedDef = resolveNodeDefinition(node.operation, node.type);

    if (skippedNodes.has(nodeId)) {
      runRec.status = 'skipped';
      continue;
    }

    if (!resolvedDef?.is_trigger && incomingEdges.length > 0) {
      const activeIncoming = incomingEdges.filter((e) => {
        if (skippedNodes.has(e.source)) return false;
        const srcRun = ex.nodes.find((r) => r.node_id === e.source);
        if (!srcRun || srcRun.status !== 'success') return false;
        if (srcRun.route && srcRun.route.length > 0) {
          return srcRun.route.includes(e.source_port || 'main');
        }
        return true;
      });

      if (activeIncoming.length === 0) {
        skippedNodes.add(nodeId);
        runRec.status = 'skipped';
        continue;
      }

      if (resolvedDef?.operation_id === 'core.merge' && (node.config?.require ?? 'all') === 'all') {
        if (activeIncoming.length < incomingEdges.length) {
          skippedNodes.add(nodeId);
          runRec.status = 'skipped';
          continue;
        }
      }
    }

    const incomingInputs: Record<string, any> = {};
    let primaryInput: any = triggerPayload;
    for (const e of incomingEdges) {
      if (e.source in nodeOutputs) {
        incomingInputs[e.target_port || 'main'] = nodeOutputs[e.source];
        primaryInput = nodeOutputs[e.source];
      }
    }

    const nodesCtx: Record<string, { output: any }> = {};
    for (const [k, v] of Object.entries(nodeOutputs)) nodesCtx[k] = { output: v };

    const ctx: ExpressionContext = {
      trigger: triggerPayload,
      input: primaryInput,
      nodes: nodesCtx,
      execution: { id: ex.id, workflow_id: ex.workflow_id, started_at: ex.started_at || new Date().toISOString() },
    };

    runRec.status = 'running';
    runRec.attempts += 1;
    runRec.inputs = primaryInput;
    runRec.started_at = new Date().toISOString();
    const nodeStart = Date.now();

    try {
      const res = await executeSingleNode(node, ctx, ex, incomingInputs, edges, nodeMap, (m, d, l) =>
        addLog(node.id, m, d, l),
      );

      if (res.pause) {
        runRec.status = 'waiting';
        ex.status = 'paused';
        ex.resumeState = {
          pausedNodeId: node.id,
          nodeOutputs: { ...nodeOutputs },
          triggerPayload,
          pendingOrder: order.slice(idx + 1),
          skippedNodes: Array.from(skippedNodes),
        };
        if (res.pause.type === 'approval') {
          ex.approval = res.pause.approval;
          addLog(node.id, `Paused waiting for human approval: ${res.pause.approval.title}`);
        } else {
          const resumeAt = res.pause.resumeAt;
          ex.wait = {
            node_id: node.id,
            status: 'pending',
            resume_at: resumeAt.toISOString(),
            created_at: new Date().toISOString(),
            fired_at: null,
          };
          addLog(node.id, `Paused waiting until ${resumeAt.toISOString()}`);
          const ms = Math.max(500, Math.min(300_000, resumeAt.getTime() - Date.now()));
          setTimeout(() => {
            void resumeAfterWait(ex.id);
          }, ms);
        }
        return;
      }

      runRec.status = 'success';
      runRec.output = res.output;
      runRec.route = res.route ?? null;
      runRec.metadata = res.metadata ?? null;
      runRec.finished_at = new Date().toISOString();
      runRec.duration_ms = Date.now() - nodeStart;
      nodeOutputs[node.id] = res.output;
      lastOutput = res.output;
      addLog(node.id, `Completed "${node.label}" in ${runRec.duration_ms}ms`);
    } catch (err: any) {
      const nodeErr: NodeError = err?.category
        ? err
        : makeNodeError('NODE_EXECUTION', err?.message || String(err));
      nodeErr.node_id = node.id;
      nodeErr.operation = node.operation || node.type;
      runRec.finished_at = new Date().toISOString();
      runRec.duration_ms = Date.now() - nodeStart;
      runRec.error = nodeErr;
      addLog(node.id, `Failed "${node.label}": ${nodeErr.message}`, null, 'error');

      if (node.on_error === 'continue') {
        runRec.status = 'failed';
        nodeOutputs[node.id] = { error: nodeErr.message };
        continue;
      }

      runRec.status = 'failed';
      ex.status = 'failed';
      ex.error = nodeErr;
      ex.finished_at = new Date().toISOString();
      ex.duration_ms = Date.now() - startMs;
      return;
    }
  }

  ex.status = 'completed';
  ex.output = lastOutput;
  ex.finished_at = new Date().toISOString();
  ex.duration_ms = Date.now() - startMs;
  addLog(null, `Execution completed in ${ex.duration_ms}ms`);
}

export async function resumeAfterApproval(
  approvalId: string,
  decision: 'approved' | 'rejected',
  decidedBy: string,
  comment: string | null,
): Promise<ApprovalInfo | null> {
  const store = getStore();
  const apr = store.approvals.get(approvalId);
  if (!apr || apr.status !== 'pending') return null;

  const now = new Date().toISOString();
  apr.status = decision;
  apr.comment = comment;
  apr.decided_by = decidedBy;
  apr.decided_at = now;

  const ex = store.executions.get(apr.execution_id);
  if (ex && ex.status === 'paused' && ex.resumeState) {
    ex.approval = { ...apr };
    const { pausedNodeId, nodeOutputs, triggerPayload, pendingOrder, skippedNodes } = ex.resumeState;
    ex.resumeState = null;

    const node = ex.workflow_definition?.nodes.find((n) => n.id === pausedNodeId);
    const runRec = ex.nodes.find((r) => r.node_id === pausedNodeId);

    const output = {
      decision,
      approved: decision === 'approved',
      comment,
      decided_by: decidedBy,
      decided_at: now,
      title: apr.title,
      data: apr.data,
    };

    if (decision === 'rejected' && node?.config?.on_reject === 'fail') {
      if (runRec) {
        runRec.status = 'failed';
        runRec.output = output;
        runRec.finished_at = now;
        runRec.error = makeNodeError('NODE_EXECUTION', comment || 'Approval was rejected.');
      }
      ex.status = 'failed';
      ex.error = makeNodeError('NODE_EXECUTION', comment || 'Approval was rejected.');
      ex.finished_at = now;
      return { ...apr };
    }

    if (runRec) {
      runRec.status = 'success';
      runRec.output = output;
      runRec.route = [decision];
      runRec.finished_at = now;
    }
    nodeOutputs[pausedNodeId] = output;
    ex.status = 'running';
    ex.logs.push({
      node_id: pausedNodeId,
      level: 'info',
      message: `Approval ${decision} by ${decidedBy}`,
      data: comment ? { comment } : null,
      ts: now,
    });
    void runExecutionLoop(ex, pendingOrder, nodeOutputs, triggerPayload, new Set(skippedNodes));
  }

  return { ...apr };
}

async function resumeAfterWait(executionId: string): Promise<void> {
  const ex = getStore().executions.get(executionId);
  if (!ex || ex.status !== 'paused' || !ex.resumeState || ex.cancelled) return;
  const now = new Date().toISOString();
  const { pausedNodeId, nodeOutputs, triggerPayload, pendingOrder, skippedNodes } = ex.resumeState;
  ex.resumeState = null;

  if (ex.wait) {
    ex.wait.status = 'fired';
    ex.wait.fired_at = now;
  }
  const runRec = ex.nodes.find((r) => r.node_id === pausedNodeId);
  const inputVal = runRec?.inputs ?? triggerPayload;
  if (runRec) {
    runRec.status = 'success';
    runRec.output = inputVal;
    runRec.finished_at = now;
  }
  nodeOutputs[pausedNodeId] = inputVal;
  ex.status = 'running';
  ex.logs.push({ node_id: pausedNodeId, level: 'info', message: 'Wait completed, resuming run', data: null, ts: now });
  await runExecutionLoop(ex, pendingOrder, nodeOutputs, triggerPayload, new Set(skippedNodes));
}

/**
 * Single-step tester: execute a single node (ai.generate, ai.agent, composio.action, etc.)
 * directly against live Gemini / Composio without running the entire workflow.
 */
export async function testNodeStandalone(
  userId: string,
  workflowId: string,
  node: WorkflowNode,
  testInput: any,
): Promise<{
  ok: boolean;
  output?: any;
  logs: { level: string; message: string; data?: any; ts: string }[];
  duration_ms: number;
  error?: string;
}> {
  const started = Date.now();
  const logs: { level: string; message: string; data?: any; ts: string }[] = [];
  const log = (message: string, data?: any, level = 'info') => {
    logs.push({ level, message, data: data ?? null, ts: new Date().toISOString() });
  };

  const payload = testInput && typeof testInput === 'object' ? testInput : { message: String(testInput ?? '') };
  const fakeEx: StoredExecution = {
    id: newId('test'),
    workflow_id: workflowId || 'sandbox',
    workflowId: workflowId || 'sandbox',
    userId,
    status: 'running',
    trigger_type: 'test_step',
    correlation_id: newId('corr'),
    input: payload,
    output: null,
    nodes: [],
    logs: [],
    created_at: new Date().toISOString(),
    started_at: new Date().toISOString(),
    finished_at: null,
    duration_ms: null,
    error: null,
    cancelled: false,
  };

  const ctx: ExpressionContext = {
    trigger: payload,
    input: payload,
    nodes: {},
    execution: { id: fakeEx.id, workflow_id: fakeEx.workflow_id, started_at: fakeEx.started_at! },
  };

  try {
    const res = await executeSingleNode(node, ctx, fakeEx, { main: payload }, [], new Map([[node.id, node]]), log);
    return {
      ok: true,
      output: res.output,
      logs,
      duration_ms: Date.now() - started,
    };
  } catch (err: any) {
    return {
      ok: false,
      logs,
      duration_ms: Date.now() - started,
      error: err?.message || String(err),
    };
  }
}
