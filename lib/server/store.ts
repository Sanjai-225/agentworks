import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  ApprovalInfo,
  CredentialSummary,
  ExecutionDetail,
  ExecutionSummary,
  FormInfo,
  HubRepoDetail,
  HubRepoSummary,
  HubRepoVisibility,
  HubRequiredCredential,
  WorkflowDefinition,
  WorkflowRecord,
  WorkflowSummary,
} from '@/types/workflow';
import { CREDENTIAL_TYPE_SPECS } from './registry';

export interface StoredUser {
  id: string;
  email: string;
  passwordHash: string;
  salt: string;
  createdAt: string;
}

export interface StoredCredential {
  id: string;
  userId: string;
  type: string;
  name: string;
  data: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export interface StoredFormBinding {
  formId: string;
  workflowId: string;
  nodeId: string;
  userId: string;
  enabled: boolean;
}

export interface StoredWorkflow {
  id: string;
  userId: string;
  name: string;
  description: string;
  definition: WorkflowDefinition;
  webhookToken: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StoredExecution extends ExecutionDetail {
  userId: string;
  workflowId: string;
  cancelled: boolean;
  /** Suspended runtime state for Approval / Wait resume. */
  resumeState?: {
    pausedNodeId: string;
    nodeOutputs: Record<string, any>;
    triggerPayload: any;
    pendingOrder: string[];
    skippedNodes: string[];
  } | null;
}

export interface AgentMemoryTurn {
  role: 'user' | 'model';
  text: string;
  ts: string;
}

export interface StoredHubRepo {
  id: string;
  slug: string;
  ownerId: string;
  ownerHandle: string;
  ownerEmail: string;
  name: string;
  description: string;
  readme: string;
  visibility: HubRepoVisibility;
  version: string;
  tags: string[];
  definition: WorkflowDefinition;
  composioApps: string[];
  requiredCredentials: HubRequiredCredential[];
  starredBy: Set<string>;
  forks: number;
  sourceWorkflowId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgentWorksStore {
  users: Map<string, StoredUser>;
  usersByEmail: Map<string, string>;
  credentials: Map<string, StoredCredential>;
  workflows: Map<string, StoredWorkflow>;
  webhooksByToken: Map<string, string>; // token -> workflowId
  forms: Map<string, StoredFormBinding>; // formId -> binding
  executions: Map<string, StoredExecution>;
  approvals: Map<string, ApprovalInfo & { userId: string }>;
  agentMemory: Map<string, AgentMemoryTurn[]>;
  hubRepos: Map<string, StoredHubRepo>;
}

const JWT_SECRET = process.env.JWT_SECRET || 'oneinfer-agentworks-dev-jwt-secret-change-in-prod';

export function newId(prefix = ''): string {
  const id = crypto.randomUUID();
  return prefix ? `${prefix}_${id.slice(0, 12)}` : id;
}

export function hashPassword(password: string, salt = crypto.randomBytes(16).toString('hex')): { hash: string; salt: string } {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(expectedHash, 'hex'));
}

export function signToken(user: { id: string; email: string }): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7; // 7 days
  const payload = Buffer.from(JSON.stringify({ sub: user.id, email: user.email, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

export function verifyToken(token: string): { id: string; email: string } | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, payload, sig] = parts;
    const expected = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest('base64url');
    if (sig !== expected) return null;
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (decoded.exp && decoded.exp < Math.floor(Date.now() / 1000)) return null;
    if (!decoded.sub || !decoded.email) return null;
    return { id: String(decoded.sub), email: String(decoded.email) };
  } catch {
    return null;
  }
}

export function maskSecret(value: string): string {
  const s = String(value || '');
  return s.length >= 12 ? `••••${s.slice(-4)}` : '••••';
}

export function credentialPublicView(cred: StoredCredential): CredentialSummary {
  const spec = CREDENTIAL_TYPE_SPECS.find((s) => s.type === cred.type);
  const hints: Record<string, string> = {};
  if (spec) {
    for (const f of spec.fields) {
      const val = cred.data[f] ?? '';
      if (spec.secret_fields.includes(f)) {
        if (cred.type === 'gemini_api_key' || cred.type === 'composio_api_key') hints[f] = maskSecret(val);
      } else {
        hints[f] = val;
      }
    }
  }
  return {
    id: cred.id,
    type: cred.type,
    name: cred.name,
    hints,
    provider: spec?.provider ?? null,
    created_at: cred.createdAt,
    updated_at: cred.updatedAt,
  };
}

function createStarterWorkflow(userId: string): StoredWorkflow {
  const now = new Date().toISOString();
  const id = newId('wf');
  const definition: WorkflowDefinition = {
    schema_version: 2,
    workflow_id: id,
    workflow_name: 'Support Ticket Triage (Starter)',
    description: 'Classifies an incoming customer message with Gemini, routes urgent requests to human approval, and formats a final response.',
    nodes: [
      {
        id: 'chat_trigger_1',
        type: 'chat_trigger',
        operation: 'core.chat_trigger',
        label: 'Incoming Message',
        config: {
          placeholder: 'Describe a customer issue…',
          sample_message: 'URGENT: Our production checkout API is returning 502 errors since 10am!',
        },
        inputs: {},
        on_error: 'fail',
        ui: { position: { x: 0, y: 0 } },
      },
      {
        id: 'ai_generate_1',
        type: 'ai_generate',
        operation: 'ai.generate',
        label: 'Classify Priority',
        config: {
          model: { provider: 'gemini', model: 'gemini-4-hydrogen', thinking_level: 'LOW', max_output_tokens: 1024, timeout_seconds: 60 },
          prompt_source: 'define',
          system_prompt: 'You are a customer support triage assistant. Classify incoming messages accurately.',
          prompt: 'Analyze this customer message and return JSON with priority (high, medium, low), category, and a brief suggested_reply:\n\n{{trigger.message}}',
          inputs: {},
          grounding: { google_search: false, url_context: false },
          output_format: 'json',
          output_schema: {
            type: 'object',
            properties: {
              priority: { type: 'string', enum: ['high', 'medium', 'low'] },
              category: { type: 'string' },
              suggested_reply: { type: 'string' },
            },
            required: ['priority', 'category', 'suggested_reply'],
          },
        },
        inputs: {},
        on_error: 'fail',
        ui: { position: { x: 310, y: 0 } },
      },
      {
        id: 'if_1',
        type: 'condition',
        operation: 'core.if',
        label: 'Is High Priority?',
        config: {
          conditions: {
            combinator: 'all',
            rules: [{ left: '{{nodes.ai_generate_1.output.result.priority}}', operator: 'eq', right: 'high' }],
          },
        },
        inputs: {},
        on_error: 'fail',
        ui: { position: { x: 620, y: 0 } },
      },
      {
        id: 'approval_1',
        type: 'approval',
        operation: 'hitl.approval',
        label: 'Escalation Approval',
        config: {
          title: 'Approve Urgent Escalation',
          description: 'Review the high-priority customer ticket before sending escalation response.',
          review_data: '{{nodes.ai_generate_1.output.result}}',
          on_reject: 'branch',
        },
        inputs: {},
        on_error: 'fail',
        ui: { position: { x: 930, y: -110 } },
      },
      {
        id: 'end_1',
        type: 'end',
        operation: 'core.end',
        label: 'Complete',
        config: {
          output: {
            triage: '{{nodes.ai_generate_1.output.result}}',
            original_message: '{{trigger.message}}',
          },
        },
        inputs: {},
        on_error: 'fail',
        ui: { position: { x: 1240, y: 0 } },
      },
    ],
    edges: [
      { id: 'e_1', source: 'chat_trigger_1', target: 'ai_generate_1', source_port: 'main', target_port: 'main' },
      { id: 'e_2', source: 'ai_generate_1', target: 'if_1', source_port: 'main', target_port: 'main' },
      { id: 'e_3', source: 'if_1', target: 'approval_1', source_port: 'true', target_port: 'main' },
      { id: 'e_4', source: 'if_1', target: 'end_1', source_port: 'false', target_port: 'main' },
      { id: 'e_5', source: 'approval_1', target: 'end_1', source_port: 'approved', target_port: 'main' },
    ],
    start_nodes: ['chat_trigger_1'],
    end_nodes: ['end_1'],
  };

  return {
    id,
    userId,
    name: definition.workflow_name,
    description: definition.description,
    definition,
    webhookToken: null,
    active: true,
    createdAt: now,
    updatedAt: now,
  };
}

declare global {
  // eslint-disable-next-line no-var
  var __agentworksStore: AgentWorksStore | undefined;
}

const STORE_FILE_PATH = path.join(process.cwd(), 'data', 'agentworks-store.json');

export function saveStoreToDisk(storeArg?: AgentWorksStore): void {
  const store = storeArg || globalThis.__agentworksStore;
  if (!store) return;
  try {
    const dir = path.dirname(STORE_FILE_PATH);
    fs.mkdirSync(dir, { recursive: true });
    const serialized = {
      version: 1,
      savedAt: new Date().toISOString(),
      users: Array.from(store.users.values()),
      credentials: Array.from(store.credentials.values()),
      workflows: Array.from(store.workflows.values()),
      webhooksByToken: Array.from(store.webhooksByToken.entries()),
      forms: Array.from(store.forms.values()),
      hubRepos: Array.from(store.hubRepos.values()).map((r) => ({
        ...r,
        starredBy: Array.from(r.starredBy || []),
      })),
    };
    const tmpPath = `${STORE_FILE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(serialized, null, 2), 'utf8');
    fs.renameSync(tmpPath, STORE_FILE_PATH);
  } catch {
    // Non-fatal if filesystem is read-only
  }
}

function loadStoreFromDisk(store: AgentWorksStore): boolean {
  try {
    if (!fs.existsSync(STORE_FILE_PATH)) return false;
    const raw = fs.readFileSync(STORE_FILE_PATH, 'utf8');
    if (!raw.trim()) return false;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return false;

    if (Array.isArray(parsed.users)) {
      for (const u of parsed.users) {
        if (u && u.id && u.email) {
          store.users.set(u.id, u);
          store.usersByEmail.set(String(u.email).toLowerCase(), u.id);
        }
      }
    }
    if (Array.isArray(parsed.credentials)) {
      for (const c of parsed.credentials) {
        if (c && c.id && c.userId) {
          store.credentials.set(c.id, c);
        }
      }
    }
    if (Array.isArray(parsed.workflows)) {
      for (const w of parsed.workflows) {
        if (w && w.id && w.userId && w.definition) {
          store.workflows.set(w.id, w);
        }
      }
    }
    if (Array.isArray(parsed.webhooksByToken)) {
      for (const entry of parsed.webhooksByToken) {
        if (Array.isArray(entry) && entry.length === 2 && entry[0] && entry[1]) {
          store.webhooksByToken.set(String(entry[0]), String(entry[1]));
        }
      }
    }
    if (Array.isArray(parsed.forms)) {
      for (const f of parsed.forms) {
        if (f && f.formId && f.workflowId) {
          store.forms.set(f.formId, f);
        }
      }
    }
    if (Array.isArray(parsed.hubRepos)) {
      for (const r of parsed.hubRepos) {
        if (r && r.id && r.definition) {
          store.hubRepos.set(r.id, {
            ...r,
            starredBy: new Set<string>(Array.isArray(r.starredBy) ? r.starredBy : []),
          });
        }
      }
    }
    return store.users.size > 0;
  } catch {
    return false;
  }
}

export function getStore(): AgentWorksStore {
  if (!globalThis.__agentworksStore) {
    const store: AgentWorksStore = {
      users: new Map(),
      usersByEmail: new Map(),
      credentials: new Map(),
      workflows: new Map(),
      webhooksByToken: new Map(),
      forms: new Map(),
      executions: new Map(),
      approvals: new Map(),
      agentMemory: new Map(),
      // Workflow Hub starts completely empty — no pre-populated example workflows.
      hubRepos: new Map(),
    };

    const loadedFromDisk = loadStoreFromDisk(store);

    // Ensure the default demo workspace account always exists
    const demoId = 'user_demo';
    const demoEmail = 'demo@oneinfer.ai';
    if (!store.users.has(demoId) && !store.usersByEmail.has(demoEmail)) {
      const { hash, salt } = hashPassword('demo1234');
      const demoUser: StoredUser = {
        id: demoId,
        email: demoEmail,
        passwordHash: hash,
        salt,
        createdAt: new Date().toISOString(),
      };
      store.users.set(demoId, demoUser);
      store.usersByEmail.set(demoUser.email, demoId);
      const starter = createStarterWorkflow(demoId);
      store.workflows.set(starter.id, starter);
    }

    globalThis.__agentworksStore = store;
    if (!loadedFromDisk) {
      saveStoreToDisk(store);
    }
  }
  // Ensure hot-reloaded dev instances always have hubRepos initialized
  if (!globalThis.__agentworksStore.hubRepos) {
    globalThis.__agentworksStore.hubRepos = new Map();
  }
  return globalThis.__agentworksStore;
}

export function seedStarterWorkflowForUser(userId: string): StoredWorkflow {
  const store = getStore();
  const starter = createStarterWorkflow(userId);
  store.workflows.set(starter.id, starter);
  saveStoreToDisk(store);
  return starter;
}

/**
 * When a user saves or updates a Gemini or Composio credential in their account,
 * automatically bind that credential ID onto any of their existing workflows whose nodes
 * have an empty or stale credential_id so they work out of the box without manual re-binding.
 */
export function autoBindCredentialToUserWorkflows(userId: string, cred: StoredCredential): void {
  const store = getStore();
  let changed = false;
  for (const wf of Array.from(store.workflows.values())) {
    if (wf.userId !== userId || !wf.definition || !Array.isArray(wf.definition.nodes)) continue;
    for (const node of wf.definition.nodes) {
      const op = node.operation || node.type || '';
      const cfg = node.config || {};
      if (cred.type === 'gemini_api_key' && (op === 'ai.generate' || op === 'ai.agent' || op === 'ai_generate' || op === 'ai_agent')) {
        const curCredId = cfg.model?.credential_id;
        const validExisting = curCredId && store.credentials.has(curCredId) && store.credentials.get(curCredId)?.userId === userId;
        if (!validExisting) {
          cfg.model = { ...(cfg.model || {}), credential_id: cred.id };
          node.config = cfg;
          changed = true;
        }
      }
      if (cred.type === 'composio_api_key') {
        if (op === 'composio.action' || op === 'composio_action') {
          const curCredId = cfg.credential_id;
          const validExisting = curCredId && store.credentials.has(curCredId) && store.credentials.get(curCredId)?.userId === userId;
          if (!validExisting) {
            cfg.credential_id = cred.id;
            node.config = cfg;
            changed = true;
          }
        } else if (op === 'ai.agent' || op === 'ai_agent') {
          const curCredId = cfg.composio_credential_id;
          const validExisting = curCredId && store.credentials.has(curCredId) && store.credentials.get(curCredId)?.userId === userId;
          if (!validExisting) {
            cfg.composio_credential_id = cred.id;
            node.config = cfg;
            changed = true;
          }
        }
      }
    }
  }
  if (changed) {
    saveStoreToDisk(store);
  }
}

export function syncWorkflowForms(wf: StoredWorkflow): void {
  const store = getStore();
  const formNodes = wf.definition.nodes.filter(
    (n) => n.operation === 'core.form_trigger' || n.type === 'form_trigger',
  );
  const activeNodeIds = new Set(formNodes.map((n) => n.id));

  // Remove bindings for removed form nodes
  for (const [formId, binding] of Array.from(store.forms.entries())) {
    if (binding.workflowId === wf.id && !activeNodeIds.has(binding.nodeId)) {
      store.forms.delete(formId);
    }
  }

  // Ensure a binding exists for each form trigger node
  for (const node of formNodes) {
    let exists = false;
    for (const binding of Array.from(store.forms.values())) {
      if (binding.workflowId === wf.id && binding.nodeId === node.id) {
        exists = true;
        break;
      }
    }
    if (!exists) {
      const formId = crypto.randomBytes(12).toString('hex');
      store.forms.set(formId, {
        formId,
        workflowId: wf.id,
        nodeId: node.id,
        userId: wf.userId,
        enabled: true,
      });
    }
  }
}

export function getWorkflowForms(wf: StoredWorkflow, origin: string): FormInfo[] {
  syncWorkflowForms(wf);
  const store = getStore();
  const out: FormInfo[] = [];
  for (const binding of Array.from(store.forms.values())) {
    if (binding.workflowId === wf.id) {
      out.push({
        node_id: binding.nodeId,
        form_id: binding.formId,
        url: `${origin}/forms/${binding.formId}`,
        api_url: `${origin}/api/public/forms/${binding.formId}`,
        enabled: binding.enabled,
        workflow_active: wf.active,
      });
    }
  }
  return out;
}

export function toWorkflowSummary(wf: StoredWorkflow): WorkflowSummary {
  const store = getStore();
  let lastStatus: WorkflowSummary['last_execution_status'] = null;
  let lastTime = 0;
  for (const ex of Array.from(store.executions.values())) {
    if (ex.workflowId === wf.id) {
      const t = ex.created_at ? Date.parse(ex.created_at) : 0;
      if (t >= lastTime) {
        lastTime = t;
        lastStatus = ex.status;
      }
    }
  }
  return {
    id: wf.id,
    name: wf.name,
    description: wf.description,
    has_webhook: Boolean(wf.webhookToken),
    active: wf.active,
    created_at: wf.createdAt,
    updated_at: wf.updatedAt,
    last_execution_status: lastStatus,
  };
}

export function toExecutionSummary(ex: StoredExecution): ExecutionSummary {
  return {
    id: ex.id,
    workflow_id: ex.workflow_id,
    status: ex.status,
    trigger_type: ex.trigger_type,
    created_at: ex.created_at,
    started_at: ex.started_at,
    finished_at: ex.finished_at,
    duration_ms: ex.duration_ms,
    error: ex.error,
  };
}

export function toExecutionDetail(ex: StoredExecution): ExecutionDetail {
  return {
    id: ex.id,
    workflow_id: ex.workflow_id,
    status: ex.status,
    trigger_type: ex.trigger_type,
    created_at: ex.created_at,
    started_at: ex.started_at,
    finished_at: ex.finished_at,
    duration_ms: ex.duration_ms,
    error: ex.error,
    correlation_id: ex.correlation_id,
    input: ex.input,
    output: ex.output,
    nodes: ex.nodes,
    logs: ex.logs,
    workflow_definition: ex.workflow_definition,
    approval: ex.approval ?? null,
    wait: ex.wait ?? null,
  };
}

export function toWorkflowRecord(wf: StoredWorkflow, validation: WorkflowRecord['validation']): WorkflowRecord {
  return {
    ...toWorkflowSummary(wf),
    definition: wf.definition,
    validation,
  };
}

/* ---------------- Workflow Hub Sanitization & Credential Mapping ---------------- */

export function slugifyHubSegment(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'workflow';
}

export function handleFromEmail(email: string): string {
  const local = String(email || '').split('@')[0] || 'user';
  return slugifyHubSegment(local);
}

function inferToolkitFromActionSlug(actionSlug: string): string {
  const upper = String(actionSlug || '').trim().toUpperCase();
  if (!upper) return '';
  if (upper.startsWith('GOOGLECALENDAR')) return 'googlecalendar';
  if (upper.startsWith('GOOGLESHEETS')) return 'googlesheets';
  if (upper.startsWith('GOOGLEDRIVE')) return 'googledrive';
  if (upper.startsWith('GOOGLEDOCS')) return 'googledocs';
  return upper.split('_')[0].toLowerCase();
}

/**
 * Strips all private credential references (`credential_id`, `connected_account_id`) from a
 * workflow definition before storing it in Workflow Hub, and extracts the list of credentials
 * and Composio apps that another user will need to bind when forking/using it.
 */
export function sanitizeDefinitionForHub(def: WorkflowDefinition): {
  definition: WorkflowDefinition;
  composioApps: string[];
  requiredCredentials: HubRequiredCredential[];
} {
  const clean: WorkflowDefinition = JSON.parse(JSON.stringify(def));
  const appSet = new Set<string>();
  const reqMap = new Map<string, HubRequiredCredential>();

  const addReq = (
    key: string,
    kind: HubRequiredCredential['kind'],
    label: string,
    nodeId: string,
    toolkit?: string | null,
  ) => {
    const existing = reqMap.get(key);
    if (existing) {
      if (!existing.node_ids.includes(nodeId)) existing.node_ids.push(nodeId);
    } else {
      reqMap.set(key, { key, kind, label, node_ids: [nodeId], toolkit: toolkit ?? null });
    }
  };

  for (const node of clean.nodes || []) {
    const cfg = node.config || {};
    const op = node.operation || '';

    // Strip AI model credential IDs
    if (op === 'ai.generate' || op === 'ai.agent') {
      if (cfg.model && typeof cfg.model === 'object') {
        delete cfg.model.credential_id;
      }
      if (cfg.fallback_model && typeof cfg.fallback_model === 'object') {
        delete cfg.fallback_model.credential_id;
      }
      addReq('gemini_api_key', 'gemini_api_key', 'Gemini API Key (AI nodes)', node.id);
    }

    // Strip Composio credential IDs on AI Agent
    if (op === 'ai.agent') {
      if ('composio_credential_id' in cfg) cfg.composio_credential_id = null;
      const composioTools: string[] = Array.isArray(cfg.composio_tools) ? cfg.composio_tools : [];
      if (composioTools.length > 0) {
        addReq('composio_api_key', 'composio_api_key', 'Composio API Key (External Apps)', node.id);
        for (const slug of composioTools) {
          const tk = inferToolkitFromActionSlug(slug);
          if (tk) appSet.add(tk);
        }
      }
    }

    // Strip connector credentials on Connector nodes
    if (op === 'composio.action') {
      if ('credential_id' in cfg) cfg.credential_id = null;
      if ('connected_account_id' in cfg) cfg.connected_account_id = null;
      const tk = typeof cfg.toolkit === 'string' ? cfg.toolkit.trim().toLowerCase() : '';
      if (tk) appSet.add(tk);
      addReq('composio_api_key', 'composio_api_key', 'Composio API Key (External Apps)', node.id, tk || null);
    }

    // Strip HTTP auth credential IDs
    if (op === 'http.request' && cfg.auth && typeof cfg.auth === 'object') {
      const authType = String(cfg.auth.type || 'none');
      if ('credential_id' in cfg.auth) delete cfg.auth.credential_id;
      if (authType === 'bearer') {
        addReq(`http_bearer:${node.id}`, 'http_bearer', `HTTP Bearer Token (${node.label || node.id})`, node.id);
      } else if (authType === 'basic') {
        addReq(`http_basic:${node.id}`, 'http_basic', `HTTP Basic Auth (${node.label || node.id})`, node.id);
      } else if (authType === 'header') {
        addReq(`http_header:${node.id}`, 'http_header', `HTTP Header Auth (${node.label || node.id})`, node.id);
      }
    }

    node.config = cfg;
  }

  return {
    definition: clean,
    composioApps: Array.from(appSet),
    requiredCredentials: Array.from(reqMap.values()),
  };
}

/**
 * Applies a cloning user's own credential IDs (validated to belong to `userId`) onto a
 * cloned Hub workflow definition so it runs strictly with their own credentials.
 */
export function applyUserCredentialsToDefinition(
  def: WorkflowDefinition,
  overrides: Record<string, string> | undefined,
  userId: string,
): WorkflowDefinition {
  const copy: WorkflowDefinition = JSON.parse(JSON.stringify(def));
  if (!overrides || typeof overrides !== 'object') return copy;
  const store = getStore();

  const validCredId = (rawId: string | undefined): string | null => {
    if (!rawId) return null;
    const cred = store.credentials.get(String(rawId));
    return cred && cred.userId === userId ? cred.id : null;
  };

  const geminiCredId = validCredId(overrides['gemini_api_key']);
  const composioCredId = validCredId(overrides['composio_api_key']);

  for (const node of copy.nodes || []) {
    const cfg = node.config || {};
    const op = node.operation || '';

    if ((op === 'ai.generate' || op === 'ai.agent') && geminiCredId) {
      cfg.model = { ...(cfg.model || {}), credential_id: geminiCredId };
    }
    if (op === 'ai.agent' && composioCredId && Array.isArray(cfg.composio_tools) && cfg.composio_tools.length > 0) {
      cfg.composio_credential_id = composioCredId;
    }
    if (op === 'composio.action' && composioCredId) {
      cfg.credential_id = composioCredId;
    }
    if (op === 'http.request' && cfg.auth && typeof cfg.auth === 'object') {
      const authType = String(cfg.auth.type || 'none');
      if (authType === 'bearer' || authType === 'basic' || authType === 'header') {
        const key = `http_${authType}:${node.id}`;
        const credId = validCredId(overrides[key]);
        if (credId) {
          cfg.auth = { ...cfg.auth, credential_id: credId };
        }
      }
    }
    node.config = cfg;
  }

  return copy;
}

export function toHubRepoSummary(repo: StoredHubRepo, viewerUserId: string): HubRepoSummary {
  return {
    id: repo.id,
    slug: repo.slug,
    owner_id: repo.ownerId,
    owner_handle: repo.ownerHandle,
    owner_email: repo.ownerEmail,
    name: repo.name,
    description: repo.description,
    visibility: repo.visibility,
    version: repo.version,
    tags: repo.tags,
    node_count: repo.definition.nodes.length,
    composio_apps: repo.composioApps,
    required_credentials: repo.requiredCredentials,
    stars: repo.starredBy.size,
    forks: repo.forks,
    starred_by_me: repo.starredBy.has(viewerUserId),
    is_owner: repo.ownerId === viewerUserId,
    source_workflow_id: repo.sourceWorkflowId,
    created_at: repo.createdAt,
    updated_at: repo.updatedAt,
  };
}

export function toHubRepoDetail(repo: StoredHubRepo, viewerUserId: string): HubRepoDetail {
  return {
    ...toHubRepoSummary(repo, viewerUserId),
    readme: repo.readme,
    definition: repo.definition,
  };
}

