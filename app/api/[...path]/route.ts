import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import type { PublicForm } from '@/types/workflow';
import {
  deleteComposioConnection,
  executeComposioAction,
  initiateComposioConnection,
  listComposioConnections,
  listComposioToolkitActions,
  listComposioToolkits,
  resolveComposioApiKey,
  testComposioKey,
} from '@/lib/server/composio';
import { resumeAfterApproval, startWorkflowExecution, testNodeStandalone } from '@/lib/server/engine';
import { GEMINI_ACTIVE_MODELS, testGeminiModelLive } from '@/lib/server/gemini';
import { generateWorkflowDesign } from '@/lib/server/generator';
import {
  AI_TOOLS,
  CATEGORY_ORDER,
  CREDENTIAL_TYPE_SPECS,
  EXECUTABLE_NODES,
  getAIProviders,
  hasPlatformGeminiKey,
  LEGACY_NODE_TYPES,
  resolveNodeDefinition,
} from '@/lib/server/registry';
import {
  applyUserCredentialsToDefinition,
  autoBindCredentialToUserWorkflows,
  credentialPublicView,
  getStore,
  getWorkflowForms,
  handleFromEmail,
  hashPassword,
  newId,
  sanitizeDefinitionForHub,
  saveStoreToDisk,
  seedStarterWorkflowForUser,
  signToken,
  slugifyHubSegment,
  syncWorkflowForms,
  toExecutionDetail,
  toExecutionSummary,
  toHubRepoDetail,
  toHubRepoSummary,
  toWorkflowRecord,
  toWorkflowSummary,
  verifyPassword,
  verifyToken,
  type StoredCredential,
  type StoredHubRepo,
  type StoredUser,
  type StoredWorkflow,
} from '@/lib/server/store';
import { inferOutputFields, normalizeDefinition, validateWorkflow } from '@/lib/server/validator';

export const dynamic = 'force-dynamic';

const FORWARDED_REQUEST_HEADERS = ['authorization', 'content-type', 'accept'];

function jsonError(detail: any, status: number): NextResponse {
  return NextResponse.json({ detail }, { status });
}

async function readJson(req: NextRequest): Promise<any> {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

function requireUser(req: NextRequest): StoredUser | NextResponse {
  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return jsonError('Not authenticated.', 401);
  const claims = verifyToken(token);
  if (!claims) return jsonError('Invalid or expired session token.', 401);
  const store = getStore();
  let user = store.users.get(claims.id);
  if (!user && claims.email) {
    const emailLower = claims.email.trim().toLowerCase();
    const existingId = store.usersByEmail.get(emailLower);
    if (existingId) {
      user = store.users.get(existingId);
    }
  }
  if (!user) {
    // Re-hydrate user cleanly and persist to disk so credentials and workflows are never lost
    const { hash, salt } = hashPassword(crypto.randomBytes(16).toString('hex'));
    const emailLower = claims.email.trim().toLowerCase();
    user = { id: claims.id, email: emailLower, passwordHash: hash, salt, createdAt: new Date().toISOString() };
    store.users.set(user.id, user);
    store.usersByEmail.set(user.email, user.id);
    seedStarterWorkflowForUser(user.id);
    saveStoreToDisk(store);
  }
  return user;
}

function getOrigin(req: NextRequest): string {
  const proto = req.headers.get('x-forwarded-proto') || 'http';
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

async function proxyToExternalBackend(
  request: NextRequest,
  backendBase: string,
  path: string[],
): Promise<NextResponse> {
  const target = new URL(`/api/${path.map(encodeURIComponent).join('/')}`, backendBase);
  request.nextUrl.searchParams.forEach((value, key) => target.searchParams.append(key, value));
  const headers = new Headers();
  FORWARDED_REQUEST_HEADERS.forEach((h) => {
    const v = request.headers.get(h);
    if (v) headers.set(h, v);
  });
  try {
    const hasBody = !['GET', 'HEAD'].includes(request.method);
    const response = await fetch(target, {
      method: request.method,
      headers,
      body: hasBody ? await request.arrayBuffer() : undefined,
      cache: 'no-store',
    });
    const body = response.status === 204 ? null : await response.arrayBuffer();
    return new NextResponse(body, {
      status: response.status,
      headers: { 'content-type': response.headers.get('content-type') || 'application/json' },
    });
  } catch (err: any) {
    return NextResponse.json(
      { detail: `Failed to reach backend at ${backendBase}: ${err?.message || 'unknown error'}` },
      { status: 502 },
    );
  }
}

async function handleApi(request: NextRequest, { params }: { params: { path: string[] } }): Promise<NextResponse> {
  // Optional passthrough if an external FastAPI backend is explicitly configured
  const externalBackend = (process.env.BACKEND_URL || '').trim().replace(/\/+$/, '');
  if (externalBackend) {
    return proxyToExternalBackend(request, externalBackend, params.path);
  }

  const segs = params.path || [];
  const method = request.method.toUpperCase();
  const store = getStore();
  const origin = getOrigin(request);

  /* ==================== HEALTH ==================== */
  if (segs[0] === 'health') {
    return NextResponse.json({ status: 'healthy', mode: 'embedded-nodejs' });
  }

  /* ==================== AUTH ==================== */
  if (segs[0] === 'auth') {
    if (segs[1] === 'register' && method === 'POST') {
      const body = await readJson(request);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!email || !email.includes('@')) return jsonError('Please provide a valid email address.', 400);
      if (password.length < 8) return jsonError('Password must be at least 8 characters.', 400);
      if (store.usersByEmail.has(email)) return jsonError('An account with this email already exists.', 409);

      const id = newId('user');
      const { hash, salt } = hashPassword(password);
      const user: StoredUser = { id, email, passwordHash: hash, salt, createdAt: new Date().toISOString() };
      store.users.set(id, user);
      store.usersByEmail.set(email, id);
      seedStarterWorkflowForUser(id);
      saveStoreToDisk(store);

      const access_token = signToken({ id: user.id, email: user.email });
      return NextResponse.json({ access_token, user: { id: user.id, email: user.email } }, { status: 201 });
    }

    if (segs[1] === 'login' && method === 'POST') {
      const body = await readJson(request);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const userId = store.usersByEmail.get(email);
      const user = userId ? store.users.get(userId) : undefined;
      if (!user || !verifyPassword(password, user.salt, user.passwordHash)) {
        return jsonError('Invalid email or password.', 401);
      }
      const access_token = signToken({ id: user.id, email: user.email });
      return NextResponse.json({ access_token, user: { id: user.id, email: user.email } });
    }

    if (segs[1] === 'oneinfer' && method === 'POST') {
      const body = await readJson(request);
      const devId = String(body.developer_id || '').trim();
      if (!devId) return jsonError('developer_id is required.', 400);
      const email = `${devId}@oneinfer.local`;
      let userId = store.usersByEmail.get(email);
      let user = userId ? store.users.get(userId) : undefined;
      if (!user) {
        const id = newId('user');
        const { hash, salt } = hashPassword(crypto.randomBytes(16).toString('hex'));
        user = { id, email, passwordHash: hash, salt, createdAt: new Date().toISOString() };
        store.users.set(id, user);
        store.usersByEmail.set(email, id);
        seedStarterWorkflowForUser(id);
        saveStoreToDisk(store);
      }
      const access_token = signToken({ id: user.id, email: user.email });
      return NextResponse.json({ access_token, user: { id: user.id, email: user.email } });
    }

    if (segs[1] === 'me' && method === 'GET') {
      const user = requireUser(request);
      if (user instanceof NextResponse) return user;
      return NextResponse.json({ id: user.id, email: user.email });
    }
  }

  /* ==================== REGISTRY ==================== */
  if (segs[0] === 'registry') {
    if (segs[1] === 'categories' && method === 'GET') {
      return NextResponse.json(CATEGORY_ORDER);
    }
    if (segs[1] === 'nodes' && !segs[2] && method === 'GET') {
      return NextResponse.json({
        total_nodes: EXECUTABLE_NODES.length,
        categories: CATEGORY_ORDER,
        nodes: EXECUTABLE_NODES,
      });
    }
    if (segs[1] === 'nodes' && segs[2] && method === 'GET') {
      const node = resolveNodeDefinition(segs[2], segs[2]);
      if (!node) return jsonError(`Node type "${segs[2]}" not found.`, 404);
      return NextResponse.json(node);
    }
    if (segs[1] === 'legacy' && method === 'GET') {
      return NextResponse.json(LEGACY_NODE_TYPES);
    }
  }

  /* ==================== PUBLIC FORMS (unauthenticated) ==================== */
  if (segs[0] === 'public' && segs[1] === 'forms' && segs[2]) {
    const formId = segs[2];
    const binding = store.forms.get(formId);
    if (!binding || !binding.enabled) return jsonError('This form is not available.', 404);
    const wf = store.workflows.get(binding.workflowId);
    if (!wf || !wf.active) return jsonError('This form is currently inactive.', 404);
    const node = wf.definition.nodes.find((n) => n.id === binding.nodeId);
    if (!node) return jsonError('Form configuration not found.', 404);
    const cfg = node.config || {};

    if (method === 'GET') {
      const form: PublicForm = {
        form_id: formId,
        title: cfg.title || wf.name,
        description: cfg.description || '',
        submit_label: cfg.submit_label || 'Submit',
        fields: Array.isArray(cfg.fields) ? cfg.fields : [],
        honeypot_field: '_hp',
      };
      return NextResponse.json(form);
    }

    if (method === 'POST') {
      const body = await readJson(request);
      if (body._hp) {
        return NextResponse.json({ ok: true, message: cfg.success_message || 'Thank you!' }, { status: 202 });
      }
      const data = body.data && typeof body.data === 'object' ? body.data : {};
      const fields = Array.isArray(cfg.fields) ? cfg.fields : [];
      const errors: Record<string, string> = {};
      for (const f of fields) {
        const val = data[f.key];
        if (f.required && (val === undefined || val === null || val === '' || val === false)) {
          errors[f.key] = `${f.label || f.key} is required.`;
        }
      }
      if (Object.keys(errors).length > 0) {
        return NextResponse.json({ ok: false, message: 'Please fix the highlighted fields.', errors }, { status: 422 });
      }
      try {
        startWorkflowExecution(
          wf.id,
          wf.userId,
          wf.definition,
          { submission: data, submitted_at: new Date().toISOString(), form_id: formId },
          'form',
        );
      } catch (err: any) {
        return NextResponse.json({ ok: false, message: err?.message || 'Workflow could not be started.' }, { status: 400 });
      }
      return NextResponse.json(
        { ok: true, message: cfg.success_message || 'Thank you! Your response has been received.' },
        { status: 202 },
      );
    }
  }

  /* ==================== PUBLIC WEBHOOK INGRESS ==================== */
  if (segs[0] === 'webhooks' && segs[1]) {
    const token = segs[1];
    const wfId = store.webhooksByToken.get(token);
    const wf = wfId ? store.workflows.get(wfId) : undefined;
    if (!wf) return jsonError('Webhook not found.', 404);
    if (!wf.active) return jsonError('Workflow is inactive.', 403);
    const body = method === 'GET' ? null : await readJson(request);
    const query: Record<string, string> = {};
    request.nextUrl.searchParams.forEach((v, k) => {
      query[k] = v;
    });
    const headers: Record<string, string> = {};
    request.headers.forEach((v, k) => {
      if (!['authorization', 'cookie'].includes(k.toLowerCase())) headers[k] = v;
    });
    try {
      const ex = startWorkflowExecution(wf.id, wf.userId, wf.definition, { body, query, headers, method }, 'webhook');
      return NextResponse.json({ execution_id: ex.id, status: ex.status }, { status: 202 });
    } catch (err: any) {
      return jsonError(err?.message || 'Failed to execute workflow.', 400);
    }
  }

  /* ==================== AUTHENTICATED ROUTES ==================== */
  const user = requireUser(request);
  if (user instanceof NextResponse) return user;

  /* -------------------- AI PROVIDERS, TOOLS & LIVE TESTS -------------------- */
  if (segs[0] === 'ai') {
    if (segs[1] === 'providers' && method === 'GET') {
      return NextResponse.json(getAIProviders());
    }
    if (segs[1] === 'tools' && method === 'GET') {
      return NextResponse.json(AI_TOOLS);
    }
    if (segs[1] === 'usage' && method === 'GET') {
      return NextResponse.json({ total_requests: 0, total_tokens: 0 });
    }
    if (segs[1] === 'test-model' && method === 'POST') {
      const body = await readJson(request);
      let apiKey = '';
      if (body.credential_id) {
        const cred = store.credentials.get(String(body.credential_id));
        if (cred && cred.userId === user.id && cred.data.api_key) {
          apiKey = cred.data.api_key.trim();
        }
      }
      if (!apiKey) {
        for (const cred of Array.from(store.credentials.values())) {
          if (cred.userId === user.id && cred.type === 'gemini_api_key' && cred.data.api_key) {
            apiKey = cred.data.api_key.trim();
            break;
          }
        }
        if (!apiKey && hasPlatformGeminiKey()) {
          apiKey = process.env.GEMINI_API_KEY!.trim();
        }
      }
      if (!apiKey) {
        return NextResponse.json({
          ok: false,
          model: body.model || 'gemini-4-hydrogen',
          latency_ms: 0,
          error: 'No Gemini API key configured. Add a free Gemini API key in Credentials first.',
        });
      }
      const result = await testGeminiModelLive(apiKey, body.model, body.thinking_level);
      return NextResponse.json(result);
    }
    if (segs[1] === 'test-node' && method === 'POST') {
      const body = await readJson(request);
      if (!body.node || typeof body.node !== 'object') {
        return jsonError('node object is required.', 400);
      }
      const result = await testNodeStandalone(
        user.id,
        String(body.workflow_id || 'sandbox'),
        body.node,
        body.input ?? { message: 'Hello!' },
      );
      return NextResponse.json(result);
    }
    if (segs[1] === 'memory' && segs[2] === 'clear' && method === 'POST') {
      const body = await readJson(request);
      const workflowId = String(body.workflow_id || 'sandbox');
      const nodeId = String(body.node_id || '');
      const sessionKey = body.session_key ? String(body.session_key).trim() : '';
      let cleared = 0;
      for (const k of Array.from(store.agentMemory.keys())) {
        const prefix = sessionKey
          ? `${user.id}:${workflowId}:${nodeId}:${sessionKey}`
          : `${user.id}:${workflowId}:${nodeId}:`;
        if (sessionKey ? k === prefix : k.startsWith(prefix)) {
          store.agentMemory.delete(k);
          cleared += 1;
        }
      }
      return NextResponse.json({ ok: true, cleared });
    }
  }

  /* -------------------- COMPOSIO EXTERNAL APPS & TOOLS -------------------- */
  if (segs[0] === 'composio') {
    if (segs[1] === 'status' && method === 'GET') {
      const apiKey = resolveComposioApiKey(user.id);
      const { connections } = await listComposioConnections(user.id);
      const userCreds = Array.from(store.credentials.values()).filter(
        (c) => c.userId === user.id && c.type === 'composio_api_key',
      );
      return NextResponse.json({
        configured: Boolean(apiKey),
        source: userCreds.length > 0 ? 'credential' : apiKey ? 'environment' : 'none',
        active_connections: connections.filter((c) => c.status === 'ACTIVE').length,
        connections,
      });
    }
    if (segs[1] === 'toolkits' && !segs[2] && method === 'GET') {
      const search = request.nextUrl.searchParams.get('search') || undefined;
      const category = request.nextUrl.searchParams.get('category') || undefined;
      const result = await listComposioToolkits(user.id, { search, category });
      return NextResponse.json(result);
    }
    if (segs[1] === 'toolkits' && segs[2] && segs[3] === 'actions' && method === 'GET') {
      const slug = decodeURIComponent(segs[2]);
      const result = await listComposioToolkitActions(user.id, slug);
      return NextResponse.json(result);
    }
    if (segs[1] === 'connections' && !segs[2] && method === 'GET') {
      const result = await listComposioConnections(user.id);
      return NextResponse.json(result);
    }
    if (segs[1] === 'connections' && segs[2] === 'initiate' && method === 'POST') {
      const body = await readJson(request);
      const toolkit = String(body.toolkit || '').trim();
      if (!toolkit) return jsonError('toolkit slug is required.', 400);
      const redirectUrl = typeof body.redirect_url === 'string' && body.redirect_url.startsWith('http')
        ? body.redirect_url
        : undefined;
      const apiKeyParam = typeof body.api_key === 'string' && body.api_key.trim() ? body.api_key.trim() : undefined;
      const authSchemeParam = typeof body.auth_scheme === 'string' && body.auth_scheme.trim() ? body.auth_scheme.trim() : undefined;
      const result = await initiateComposioConnection(user.id, toolkit, redirectUrl, {
        apiKey: apiKeyParam,
        authScheme: authSchemeParam,
      });
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }
    if (segs[1] === 'connections' && segs[2] && method === 'DELETE') {
      const result = await deleteComposioConnection(user.id, decodeURIComponent(segs[2]));
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }
    if (segs[1] === 'execute' && method === 'POST') {
      const body = await readJson(request);
      const action = String(body.action || '').trim();
      if (!action) return jsonError('action slug is required.', 400);
      try {
        const started = Date.now();
        const data = await executeComposioAction(user.id, action, body.arguments || {}, {
          credentialId: body.credential_id || null,
          connectedAccountId: body.connected_account_id || null,
        });
        return NextResponse.json({ ok: true, action, data, elapsed_ms: Date.now() - started });
      } catch (err: any) {
        return NextResponse.json({ ok: false, action, error: err?.message || String(err) }, { status: 400 });
      }
    }
  }

  /* -------------------- CREDENTIALS -------------------- */
  if (segs[0] === 'credentials') {
    if (segs[1] === 'types' && method === 'GET') {
      return NextResponse.json(CREDENTIAL_TYPE_SPECS.map((s) => s.type));
    }
    if (segs[1] === 'type-specs' && method === 'GET') {
      return NextResponse.json(CREDENTIAL_TYPE_SPECS);
    }
    if (!segs[1] && method === 'GET') {
      const list = Array.from(store.credentials.values())
        .filter((c) => c.userId === user.id)
        .map(credentialPublicView);
      return NextResponse.json(list);
    }
    if (!segs[1] && method === 'POST') {
      const body = await readJson(request);
      const spec = CREDENTIAL_TYPE_SPECS.find((s) => s.type === body.type);
      if (!spec) return jsonError(`Unsupported credential type "${body.type}".`, 400);
      const name = String(body.name || '').trim();
      if (!name) return jsonError('Credential name is required.', 400);
      const data: Record<string, string> = {};
      for (const f of spec.fields) {
        const val = body.data?.[f];
        if (!val || !String(val).trim()) return jsonError(`Field "${f}" is required.`, 400);
        data[f] = String(val).trim();
      }
      const now = new Date().toISOString();
      const cred: StoredCredential = { id: newId('cred'), userId: user.id, type: spec.type, name, data, createdAt: now, updatedAt: now };
      store.credentials.set(cred.id, cred);
      autoBindCredentialToUserWorkflows(user.id, cred);
      saveStoreToDisk(store);
      return NextResponse.json(credentialPublicView(cred), { status: 201 });
    }
    if (segs[1]) {
      const cred = store.credentials.get(segs[1]);
      if (!cred || cred.userId !== user.id) return jsonError('Credential not found.', 404);

      if (!segs[2] && method === 'PUT') {
        const body = await readJson(request);
        if (body.name !== undefined && String(body.name).trim()) cred.name = String(body.name).trim();
        if (body.data && typeof body.data === 'object') {
          for (const [k, v] of Object.entries(body.data)) {
            if (v !== undefined && v !== '') cred.data[k] = String(v).trim();
          }
        }
        cred.updatedAt = new Date().toISOString();
        autoBindCredentialToUserWorkflows(user.id, cred);
        saveStoreToDisk(store);
        return NextResponse.json(credentialPublicView(cred));
      }

      if (!segs[2] && method === 'DELETE') {
        store.credentials.delete(cred.id);
        saveStoreToDisk(store);
        return new NextResponse(null, { status: 204 });
      }

      if (segs[2] === 'test' && method === 'POST') {
        if (cred.type === 'composio_api_key') {
          const check = await testComposioKey(cred.data.api_key);
          return NextResponse.json({
            ok: check.ok,
            message: check.message,
            provider: 'composio',
            category: check.ok ? null : 'AUTH_FAILURE',
            models_available: [],
          });
        }
        if (cred.type !== 'gemini_api_key') {
          return NextResponse.json({
            ok: true,
            message: 'Credential structure is valid.',
            provider: null,
            category: null,
            models_available: [],
          });
        }
        let live = await testGeminiModelLive(cred.data.api_key, 'gemini-4-hydrogen', 'LOW');
        if (!live.ok) {
          const fallbackTest = await testGeminiModelLive(cred.data.api_key, 'gemini-3.5-flash-lite', 'LOW');
          if (fallbackTest.ok) live = fallbackTest;
        }
        return NextResponse.json({
          ok: live.ok,
          message: live.ok
            ? `Gemini API key verified on ${live.model} (${live.latency_ms}ms).`
            : live.error || 'Gemini API key verification failed.',
          provider: 'gemini',
          category: live.ok ? null : 'MODEL_AUTH',
          models_available: live.ok ? GEMINI_ACTIVE_MODELS.map((m) => m.model) : [],
        });
      }
    }
  }

  /* -------------------- APPROVALS -------------------- */
  if (segs[0] === 'approvals') {
    if (!segs[1] && method === 'GET') {
      const statusFilter = request.nextUrl.searchParams.get('status') || 'pending';
      const list = Array.from(store.approvals.values())
        .filter((a) => a.userId === user.id && (statusFilter === 'all' || a.status === statusFilter))
        .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
        .map(({ userId: _u, ...rest }) => rest);
      return NextResponse.json(list);
    }
    if (segs[1] && (segs[2] === 'approve' || segs[2] === 'reject') && method === 'POST') {
      const apr = store.approvals.get(segs[1]);
      if (!apr || apr.userId !== user.id) return jsonError('Approval not found.', 404);
      if (apr.status !== 'pending') return jsonError(`Approval is already ${apr.status}.`, 409);
      const body = await readJson(request);
      const decision = segs[2] === 'approve' ? 'approved' : 'rejected';
      const updated = await resumeAfterApproval(apr.id, decision, user.email, body.comment ?? null);
      if (!updated) return jsonError('Could not update approval.', 400);
      return NextResponse.json(updated);
    }
  }

  /* -------------------- EXECUTIONS -------------------- */
  if (segs[0] === 'executions' && segs[1]) {
    const ex = store.executions.get(segs[1]);
    if (!ex || ex.userId !== user.id) return jsonError('Execution not found.', 404);

    if (!segs[2] && method === 'GET') {
      return NextResponse.json(toExecutionDetail(ex));
    }
    if (segs[2] === 'cancel' && method === 'POST') {
      ex.cancelled = true;
      if (ex.status === 'running' || ex.status === 'paused' || ex.status === 'pending') {
        ex.status = 'cancelled';
        ex.finished_at = new Date().toISOString();
        if (ex.approval && ex.approval.status === 'pending') {
          ex.approval.status = 'cancelled';
          const storedApr = store.approvals.get(ex.approval.id);
          if (storedApr) storedApr.status = 'cancelled';
        }
        if (ex.wait && ex.wait.status === 'pending') {
          ex.wait.status = 'cancelled';
        }
      }
      return NextResponse.json({ status: ex.status });
    }
  }

  /* -------------------- WORKFLOWS -------------------- */
  if (segs[0] === 'workflows') {
    // POST /api/workflows/generate
    if (segs[1] === 'generate' && method === 'POST') {
      const body = await readJson(request);
      const prompt = String(body.prompt || '').trim();
      if (!prompt) return jsonError('Prompt is required.', 400);
      try {
        const generated = await generateWorkflowDesign(prompt, user.id, {
          history: Array.isArray(body.history) ? body.history : [],
          currentWorkflow: body.current_workflow ?? null,
          forceBuild: Boolean(body.force_build),
          clarificationAnswers:
            body.clarification_answers && typeof body.clarification_answers === 'object'
              ? body.clarification_answers
              : null,
        });
        return NextResponse.json(generated);
      } catch (err: any) {
        return jsonError(
          {
            message: err?.message || 'AI Designer could not generate this workflow right now.',
            suggestion: 'Try again or refine your prompt with more detail.',
          },
          503,
        );
      }
    }

    // POST /api/workflows/validate
    if (segs[1] === 'validate' && method === 'POST') {
      const body = await readJson(request);
      const def = normalizeDefinition(body.definition ?? body);
      return NextResponse.json(validateWorkflow(def, user.id));
    }

    // POST /api/workflows/output-fields
    if (segs[1] === 'output-fields' && method === 'POST') {
      const body = await readJson(request);
      const def = normalizeDefinition(body.definition ?? body);
      return NextResponse.json(inferOutputFields(def));
    }

    // GET /api/workflows
    if (!segs[1] && method === 'GET') {
      const list = Array.from(store.workflows.values())
        .filter((w) => w.userId === user.id)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map(toWorkflowSummary);
      return NextResponse.json(list);
    }

    // POST /api/workflows
    if (!segs[1] && method === 'POST') {
      const body = await readJson(request);
      const rawDef = body.definition ?? body;
      const id = newId('wf');
      const now = new Date().toISOString();
      const def = normalizeDefinition({ ...rawDef, workflow_id: id });
      const wf: StoredWorkflow = {
        id,
        userId: user.id,
        name: def.workflow_name,
        description: def.description,
        definition: def,
        webhookToken: null,
        active: true,
        createdAt: now,
        updatedAt: now,
      };
      store.workflows.set(id, wf);
      syncWorkflowForms(wf);
      saveStoreToDisk(store);
      return NextResponse.json(toWorkflowRecord(wf, validateWorkflow(def, user.id)), { status: 201 });
    }

    // /api/workflows/:id/*
    if (segs[1]) {
      const wf = store.workflows.get(segs[1]);
      if (!wf || wf.userId !== user.id) return jsonError('Workflow not found.', 404);

      if (!segs[2] && method === 'GET') {
        return NextResponse.json(toWorkflowRecord(wf, validateWorkflow(wf.definition, user.id)));
      }

      if (!segs[2] && method === 'PUT') {
        const body = await readJson(request);
        const rawDef = body.definition ?? body;
        const def = normalizeDefinition({ ...rawDef, workflow_id: wf.id });
        wf.definition = def;
        wf.name = def.workflow_name;
        wf.description = def.description;
        wf.updatedAt = new Date().toISOString();
        syncWorkflowForms(wf);
        saveStoreToDisk(store);
        return NextResponse.json(toWorkflowRecord(wf, validateWorkflow(def, user.id)));
      }

      if (!segs[2] && method === 'DELETE') {
        if (wf.webhookToken) store.webhooksByToken.delete(wf.webhookToken);
        for (const [fid, b] of Array.from(store.forms.entries())) {
          if (b.workflowId === wf.id) store.forms.delete(fid);
        }
        store.workflows.delete(wf.id);
        saveStoreToDisk(store);
        return new NextResponse(null, { status: 204 });
      }

      if (segs[2] === 'validate' && method === 'POST') {
        return NextResponse.json(validateWorkflow(wf.definition, user.id));
      }

      if (segs[2] === 'active' && method === 'PATCH') {
        const body = await readJson(request);
        wf.active = Boolean(body.active);
        wf.updatedAt = new Date().toISOString();
        saveStoreToDisk(store);
        return NextResponse.json(toWorkflowSummary(wf));
      }

      if (segs[2] === 'run' && method === 'POST') {
        const body = await readJson(request);
        const validation = validateWorkflow(wf.definition, user.id);
        if (!validation.valid) {
          return jsonError(
            {
              message: validation.issues.find((i) => i.severity === 'error')?.message || 'Workflow has validation errors.',
              issues: validation.issues,
            },
            422,
          );
        }
        const triggerNode = wf.definition.nodes.find((n) => n.id === validation.trigger_node_id);
        const triggerType =
          triggerNode?.operation === 'core.chat_trigger'
            ? 'chat'
            : triggerNode?.operation === 'core.webhook_trigger'
              ? 'webhook'
              : triggerNode?.operation === 'core.form_trigger'
                ? 'form'
                : 'manual';

        const inputPayload =
          triggerType === 'chat' && typeof body.input === 'object' && body.input !== null
            ? { submitted_at: new Date().toISOString(), ...body.input }
            : body.input ?? {};

        const ex = startWorkflowExecution(wf.id, user.id, wf.definition, inputPayload, triggerType);
        return NextResponse.json({ execution_id: ex.id, status: ex.status }, { status: 202 });
      }

      if (segs[2] === 'executions' && method === 'GET') {
        const list = Array.from(store.executions.values())
          .filter((ex) => ex.workflowId === wf.id && ex.userId === user.id)
          .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
          .map(toExecutionSummary);
        return NextResponse.json(list);
      }

      if (segs[2] === 'webhook' && method === 'POST') {
        if (wf.webhookToken) store.webhooksByToken.delete(wf.webhookToken);
        const token = crypto.randomBytes(18).toString('hex');
        wf.webhookToken = token;
        store.webhooksByToken.set(token, wf.id);
        saveStoreToDisk(store);
        const hookNode = wf.definition.nodes.find((n) => n.operation === 'core.webhook_trigger');
        return NextResponse.json({
          token,
          url: `${origin}/api/webhooks/${token}`,
          method: hookNode?.config?.method || 'POST',
        });
      }

      if (segs[2] === 'webhook' && method === 'DELETE') {
        if (wf.webhookToken) {
          store.webhooksByToken.delete(wf.webhookToken);
          wf.webhookToken = null;
          saveStoreToDisk(store);
        }
        return new NextResponse(null, { status: 204 });
      }

      if (segs[2] === 'forms' && !segs[3] && method === 'GET') {
        return NextResponse.json(getWorkflowForms(wf, origin));
      }

      if (segs[2] === 'forms' && segs[3] && segs[4] === 'rotate' && method === 'POST') {
        const nodeId = decodeURIComponent(segs[3]);
        for (const [fid, b] of Array.from(store.forms.entries())) {
          if (b.workflowId === wf.id && b.nodeId === nodeId) store.forms.delete(fid);
        }
        const formId = crypto.randomBytes(12).toString('hex');
        store.forms.set(formId, { formId, workflowId: wf.id, nodeId, userId: wf.userId, enabled: true });
        saveStoreToDisk(store);
        return NextResponse.json({
          node_id: nodeId,
          form_id: formId,
          url: `${origin}/forms/${formId}`,
          api_url: `${origin}/api/public/forms/${formId}`,
          enabled: true,
          workflow_active: wf.active,
        });
      }
    }
  }

  /* -------------------- WORKFLOW HUB (Public & Private Repositories) -------------------- */
  if (segs[0] === 'hub' && segs[1] === 'repos') {
    // GET /api/hub/repos?scope=explore|mine|starred&q=...&visibility=all|public|private
    if (!segs[2] && method === 'GET') {
      const scope = (request.nextUrl.searchParams.get('scope') || 'explore').toLowerCase();
      const q = (request.nextUrl.searchParams.get('q') || '').trim().toLowerCase();
      const visibilityFilter = (request.nextUrl.searchParams.get('visibility') || 'all').toLowerCase();

      const list = Array.from(store.hubRepos.values())
        .filter((repo) => {
          const canAccess = repo.visibility === 'public' || repo.ownerId === user.id;
          if (!canAccess) return false;
          if (scope === 'mine') {
            if (repo.ownerId !== user.id) return false;
          } else if (scope === 'starred') {
            if (!repo.starredBy.has(user.id)) return false;
          } else {
            // explore: public repositories across all users
            if (repo.visibility !== 'public') return false;
          }
          if (visibilityFilter === 'public' && repo.visibility !== 'public') return false;
          if (visibilityFilter === 'private' && repo.visibility !== 'private') return false;
          if (q) {
            const hay = [
              repo.name,
              repo.slug,
              repo.description,
              repo.ownerHandle,
              ...repo.tags,
              ...repo.composioApps,
            ]
              .join(' ')
              .toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((repo) => toHubRepoSummary(repo, user.id));

      return NextResponse.json(list);
    }

    // POST /api/hub/repos — publish a workflow as a public or private repository
    if (!segs[2] && method === 'POST') {
      const body = await readJson(request);
      const rawDef = body.definition;
      if (!rawDef || typeof rawDef !== 'object' || !Array.isArray(rawDef.nodes)) {
        return jsonError('A valid workflow definition is required to publish.', 400);
      }
      const name = String(body.name || rawDef.workflow_name || '').trim();
      if (!name) return jsonError('Repository name is required.', 400);

      const visibility = body.visibility === 'private' ? 'private' : 'public';
      const version = String(body.version || '1.0.0').trim() || '1.0.0';
      const description = String(body.description ?? rawDef.description ?? '').trim();
      const readme = String(body.readme ?? '').trim();
      const tags: string[] = Array.isArray(body.tags)
        ? Array.from(
            new Set(
              body.tags
                .map((t: unknown) => String(t || '').trim().toLowerCase())
                .filter(Boolean)
                .slice(0, 10),
            ),
          )
        : [];

      const id = newId('repo');
      const ownerHandle = handleFromEmail(user.email);
      const baseSlug = `${ownerHandle}/${slugifyHubSegment(name)}`;
      let slug = baseSlug;
      let suffix = 2;
      while (Array.from(store.hubRepos.values()).some((r) => r.slug === slug)) {
        slug = `${baseSlug}-${suffix}`;
        suffix += 1;
      }

      const normalized = normalizeDefinition({ ...rawDef, workflow_id: id, workflow_name: name, description });
      const sanitized = sanitizeDefinitionForHub(normalized);
      const now = new Date().toISOString();

      const repo: StoredHubRepo = {
        id,
        slug,
        ownerId: user.id,
        ownerHandle,
        ownerEmail: user.email,
        name,
        description,
        readme,
        visibility,
        version,
        tags,
        definition: sanitized.definition,
        composioApps: sanitized.composioApps,
        requiredCredentials: sanitized.requiredCredentials,
        starredBy: new Set<string>(),
        forks: 0,
        sourceWorkflowId: body.source_workflow_id ? String(body.source_workflow_id) : null,
        createdAt: now,
        updatedAt: now,
      };
      store.hubRepos.set(repo.id, repo);
      saveStoreToDisk(store);
      return NextResponse.json(toHubRepoDetail(repo, user.id), { status: 201 });
    }

    // /api/hub/repos/:id/*
    if (segs[2]) {
      const repo = store.hubRepos.get(segs[2]);
      if (!repo) return jsonError('Repository not found.', 404);
      const canAccess = repo.visibility === 'public' || repo.ownerId === user.id;
      if (!canAccess) return jsonError('Repository not found.', 404);

      // GET /api/hub/repos/:id
      if (!segs[3] && method === 'GET') {
        return NextResponse.json(toHubRepoDetail(repo, user.id));
      }

      // PATCH /api/hub/repos/:id (owner only)
      if (!segs[3] && method === 'PATCH') {
        if (repo.ownerId !== user.id) return jsonError('Only the repository owner can modify this repository.', 403);
        const body = await readJson(request);
        if (body.name !== undefined && String(body.name).trim()) {
          repo.name = String(body.name).trim();
        }
        if (body.description !== undefined) {
          repo.description = String(body.description).trim();
        }
        if (body.readme !== undefined) {
          repo.readme = String(body.readme).trim();
        }
        if (body.visibility === 'public' || body.visibility === 'private') {
          repo.visibility = body.visibility;
        }
        if (body.version !== undefined && String(body.version).trim()) {
          repo.version = String(body.version).trim();
        }
        if (Array.isArray(body.tags)) {
          repo.tags = Array.from(
            new Set(
              body.tags
                .map((t: unknown) => String(t || '').trim().toLowerCase())
                .filter(Boolean)
                .slice(0, 10),
            ),
          );
        }
        if (body.definition && typeof body.definition === 'object' && Array.isArray(body.definition.nodes)) {
          const normalized = normalizeDefinition({
            ...body.definition,
            workflow_id: repo.id,
            workflow_name: repo.name,
            description: repo.description,
          });
          const sanitized = sanitizeDefinitionForHub(normalized);
          repo.definition = sanitized.definition;
          repo.composioApps = sanitized.composioApps;
          repo.requiredCredentials = sanitized.requiredCredentials;
        }
        repo.updatedAt = new Date().toISOString();
        saveStoreToDisk(store);
        return NextResponse.json(toHubRepoDetail(repo, user.id));
      }

      // DELETE /api/hub/repos/:id (owner only)
      if (!segs[3] && method === 'DELETE') {
        if (repo.ownerId !== user.id) return jsonError('Only the repository owner can delete this repository.', 403);
        store.hubRepos.delete(repo.id);
        saveStoreToDisk(store);
        return new NextResponse(null, { status: 204 });
      }

      // POST /api/hub/repos/:id/star
      if (segs[3] === 'star' && method === 'POST') {
        if (repo.starredBy.has(user.id)) repo.starredBy.delete(user.id);
        else repo.starredBy.add(user.id);
        saveStoreToDisk(store);
        return NextResponse.json({
          starred: repo.starredBy.has(user.id),
          stars: repo.starredBy.size,
        });
      }

      // POST /api/hub/repos/:id/use — fork/clone into current user's workspace with their own credentials
      if (segs[3] === 'use' && method === 'POST') {
        const body = await readJson(request);
        const newWfId = newId('wf');
        const customName = String(body.name || repo.name).trim() || repo.name;
        const overrides =
          body.credential_overrides && typeof body.credential_overrides === 'object'
            ? (body.credential_overrides as Record<string, string>)
            : undefined;

        const withUserCreds = applyUserCredentialsToDefinition(repo.definition, overrides, user.id);
        const def = normalizeDefinition({
          ...withUserCreds,
          workflow_id: newWfId,
          workflow_name: customName,
          description: repo.description,
        });

        const now = new Date().toISOString();
        const wf: StoredWorkflow = {
          id: newWfId,
          userId: user.id,
          name: def.workflow_name,
          description: def.description,
          definition: def,
          webhookToken: null,
          active: true,
          createdAt: now,
          updatedAt: now,
        };
        store.workflows.set(newWfId, wf);
        syncWorkflowForms(wf);
        repo.forks += 1;
        saveStoreToDisk(store);

        return NextResponse.json(toWorkflowRecord(wf, validateWorkflow(def, user.id)), { status: 201 });
      }
    }
  }

  return jsonError(`API route not found: ${method} /api/${segs.join('/')}`, 404);
}

export {
  handleApi as GET,
  handleApi as POST,
  handleApi as PUT,
  handleApi as PATCH,
  handleApi as DELETE,
};
