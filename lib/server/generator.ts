import { ThinkingLevel } from '@google/genai';
import type {
  ClarificationQuestion,
  DesignAnalysis,
  WorkflowDefinition,
  WorkflowEdge,
  WorkflowNode,
  WorkflowResponse,
} from '@/types/workflow';
import {
  CURATED_COMPOSIO_TOOLKITS,
  findCuratedAction,
  findCuratedToolkit,
  listComposioConnections,
} from './composio';
import {
  DEFAULT_GEMINI_MODEL,
  generateContentWithFailover,
  resolveActiveGeminiModel,
} from './gemini';

const FAST_GEMINI_MODEL = 'gemini-3.1-flash-lite';
import { AI_TOOLS, EXECUTABLE_NODES, hasPlatformGeminiKey, resolveNodeDefinition } from './registry';
import { getStore } from './store';
import { normalizeDefinition, validateWorkflow } from './validator';

function resolveDesignerApiKey(userId: string): string | null {
  const store = getStore();
  for (const c of Array.from(store.credentials.values())) {
    if (c.userId === userId && c.type === 'gemini_api_key' && c.data.api_key) {
      return c.data.api_key.trim();
    }
  }
  if (hasPlatformGeminiKey()) return process.env.GEMINI_API_KEY!.trim();
  return null;
}

function extractJsonObject(raw: string): any {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('AI Designer returned malformed JSON.');
  }
}

function isRetryableGeminiError(err: any): boolean {
  const msg = String(err?.message || err || '').toLowerCase();
  const status = Number(err?.status || err?.code || 0);
  return (
    status === 429 ||
    status === 500 ||
    status === 503 ||
    msg.includes('503') ||
    msg.includes('429') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('resource_exhausted')
  );
}

/** Resilient Gemini call for the AI Designer: uses generateContentWithFailover across all verified free-tier models. */
async function callDesignerGemini(
  apiKey: string,
  systemInstruction: string,
  userPrompt: string,
  thinking: ThinkingLevel = ThinkingLevel.LOW,
): Promise<string> {
  const { response } = await generateContentWithFailover({
    apiKey,
    model: DEFAULT_GEMINI_MODEL,
    contents: userPrompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      maxOutputTokens: 8192,
    },
    thinkingLevel: thinking === ThinkingLevel.HIGH ? 'HIGH' : thinking === ThinkingLevel.MEDIUM ? 'MEDIUM' : 'LOW',
  });
  const text = (response.text || '').trim();
  if (!text) throw new Error('Gemini returned an empty response.');
  return text;
}

function buildComposioCatalogPrompt(connectedSlugs: Set<string>): string {
  return CURATED_COMPOSIO_TOOLKITS.map((tk) => {
    const connMark = connectedSlugs.has(tk.slug) ? ' [CONNECTED]' : '';
    const acts = tk.actions
      .map((a) => {
        const req = new Set(a.parameters.required || []);
        const params = Object.keys(a.parameters.properties || {})
          .map((k) => `${k}${req.has(k) ? '*' : ''}`)
          .join(', ');
        return `    - ${a.slug} (${a.name}${a.side_effects ? ', write' : ', read'}): params=[${params}]`;
      })
      .join('\n');
    return `  * toolkit="${tk.slug}" (${tk.name}, ${tk.category})${connMark}\n${acts}`;
  }).join('\n');
}

function buildDesignerSystemPrompt(connectedComposio: Set<string>): string {
  const nodeCatalog = EXECUTABLE_NODES.map(
    (n) => `- ${n.operation_id} (${n.label}, ${n.category}, ports_in:[${n.ports_in.join(',')}], ports_out:[${n.ports_out.join(',')}])`,
  ).join('\n');

  const builtinTools = AI_TOOLS.map((t) => `${t.id} (${t.name})`).join(', ');
  const composioCatalog = buildComposioCatalogPrompt(connectedComposio);

  return `You are the OneInfer AgentWorks AI Workflow Architect — an expert automation engineer who builds production-grade, immediately executable workflows with Gemini AI nodes and external Connector integrations.

=== AVAILABLE EXECUTABLE NODES ===
${nodeCatalog}

=== BUILT-IN AI AGENT TOOLS ===
${builtinTools}

=== EXTERNAL CONNECTORS & EXACT ACTION SLUGS ===
Use \`composio.action\` (Connector node) for deterministic steps (e.g. "Create HubSpot Contact", "Send Slack Message", "Send Gmail Email", "Append Google Sheet Row") OR attach action slugs to \`ai.agent\` config.composio_tools when an autonomous agent should decide which external app tools to invoke.
${composioCatalog}

=== EXACT RUNTIME CONFIG CONTRACTS (CRITICAL — MUST MATCH ENGINE) ===
1. Triggers (EXACTLY ONE trigger per workflow):
   - \`core.manual_trigger\`: { "sample_payload": { ...realistic sample fields... } }
   - \`core.form_trigger\`: { "title": "...", "description": "...", "submit_label": "Submit", "fields": [{ "key": "email", "label": "Work Email", "type": "email", "required": true }, ...] } (valid types: text, email, number, textarea, select, checkbox; fields MUST be non-empty! Access in expressions as \`{{trigger.submission.<key>}}\`)
   - \`core.webhook_trigger\`: { "method": "POST" } (access body as \`{{trigger.body.<field>}}\`)
   - \`core.chat_trigger\`: { "welcome": "...", "placeholder": "..." } (access user text as \`{{trigger.message}}\`)

2. AI Nodes:
   - \`ai.generate\`: {
       "prompt_source": "define",
       "system_prompt": "Clear role & instructions",
       "prompt": "Prompt using {{trigger...}} or {{nodes.<id>.output...}}",
       "model": { "provider": "gemini", "model": "gemini-4-hydrogen", "thinking_level": "MEDIUM", "max_output_tokens": 4096 },
       "output_format": "json" | "text",
       "output_schema": { "type": "object", "properties": { ... }, "required": [...] } // include whenever output_format is "json" so downstream nodes can reference {{nodes.<id>.output.result.<field>}}!
       "grounding": { "google_search": false, "url_context": false }
     }
   - \`ai.agent\`: {
       "agent_type": "tools_agent",
       "prompt_source": "define",
       "instructions": "Detailed system persona & operating rules",
       "task": "Task prompt using {{trigger...}} or {{nodes.<id>.output...}}",
       "model": { "provider": "gemini", "model": "gemini-4-hydrogen", "thinking_level": "MEDIUM", "max_output_tokens": 4096 },
       "fallback_model": { "provider": "gemini", "model": "gemini-3.1-flash-lite", "thinking_level": "LOW", "max_output_tokens": 2048 },
       "tools": ["calculator", "current_time", "json_transform"], // subset of built-in tools
       "composio_tools": ["HUBSPOT_SEARCH_CONTACTS_BY_CRITERIA", "GMAIL_CREATE_EMAIL_DRAFT"], // exact uppercase slugs from Composio catalog above
       "grounding": { "google_search": true|false, "url_context": false },
       "memory": { "mode": "none" | "window_buffer", "session_key": "{{trigger.session_id}}", "window_size": 10 },
       "require_output_parser": true | false,
       "output_schema": { ... } // required if require_output_parser is true
     }

3. Connector Node (\`composio.action\`):
   {
     "toolkit": "hubspot", // lowercase toolkit slug from catalog above
     "action": "HUBSPOT_CREATE_CONTACT", // exact uppercase action slug from catalog above
     "arguments": { "email": "{{trigger.submission.email}}", "firstname": "{{trigger.submission.name}}" }
   }

4. Flow Control & Branching:
   - \`core.if\`: {
       "conditions": {
         "combinator": "all" | "any",
         "rules": [{ "left": "{{nodes.qualify_1.output.result.qualified}}", "operator": "eq", "right": "true" }]
       }
     }
     Operators: eq, neq, gt, gte, lt, lte, contains, not_contains, starts_with, ends_with, is_empty, is_not_empty, exists, in.
     Outgoing edge \`source_port\` MUST be "true" or "false"!
   - \`core.switch\`: {
       "mode": "first",
       "cases": [
         { "key": "enterprise", "conditions": { "combinator": "all", "rules": [{ "left": "{{nodes.score_1.output.result.tier}}", "operator": "eq", "right": "enterprise" }] } }
       ]
     }
     Outgoing edge \`source_port\` MUST match a case \`key\` or "default"!
   - \`hitl.approval\`: { "title": "Approve ...", "description": "...", "data": "{{nodes.<id>.output}}" }
     Outgoing edge \`source_port\` MUST be "approved" or "rejected"!
   - \`core.loop\`: { "items": "{{nodes.<id>.output.items}}", "max_items": 50, "on_item_error": "continue" }
     Outgoing edge \`source_port\` MUST be "item" (body) and/or "done" (after loop)!
   - \`core.merge\`: { "mode": "by_input" | "merge_objects" | "append", "inputs": 2, "require": "any" }
     Incoming edge \`target_port\` MUST be "input_1", "input_2", etc.!

5. Data & HTTP & End:
   - \`core.set\`: { "keep_input": true, "fields": [{ "name": "status", "value": "qualified", "type": "string" }] }
   - \`core.transform\`: { "mappings": { "email": "{{trigger.body.email}}", "score": "{{nodes.ai_1.output.result.score}}" } }
   - \`core.filter\`: { "items": "{{nodes.<id>.output.items}}", "conditions": { "combinator": "all", "rules": [...] } }
   - \`core.end\`: { "output": { "status": "completed", "summary": "{{nodes.<last>.output}}" } }

6. Expressions:
   - Trigger data: \`{{trigger.submission.email}}\` (form), \`{{trigger.body.email}}\` (webhook), \`{{trigger.message}}\` (chat), \`{{trigger.<field>}}\` (manual trigger sample_payload).
   - Upstream node output: \`{{nodes.<node_id>.output.<field>}}\`.
   - For \`ai.generate\` / \`ai.agent\` with structured JSON output: \`{{nodes.<node_id>.output.result.<field>}}\`.
   - For \`composio.action\`: \`{{nodes.<node_id>.output.data}}\`.
   - NEVER invent node IDs in expressions that do not exist upstream!
   - Workflows MUST be valid DAGs (no cycles, no self-loops, every edge source/target must exist).

=== WORKFLOW TOPOLOGY & ARCHITECTURE (CRITICAL FOR READABLE GRAPHS) ===
- Design realistic, well-structured automation graphs rather than flat straight-line chains whenever the use case benefits from routing, safety, or multi-channel actions:
  * Use \`core.if\` or \`core.switch\` to branch by qualification score, urgency, sentiment, category, or validation outcome (connecting BOTH \`true\`/\`false\` or all switch routes to meaningful downstream steps).
  * Fan out in parallel when multiple independent actions follow a decision or AI step (e.g., update CRM + notify Slack + log to Google Sheets from the same upstream port).
  * Use \`hitl.approval\` before high-impact external actions (outbound emails, refunds, deal updates) when human review is appropriate, handling both \`approved\` and \`rejected\` paths.
  * Reconverge branches cleanly into \`core.merge\` or dedicated \`core.end\` nodes with structured summary outputs.
- Every node MUST be connected to the main workflow graph (ZERO disconnected/orphan nodes).
- Give Connector nodes concise, specific labels (e.g. "Create HubSpot Contact", "Post Slack Alert", "Save to Notion") instead of generic names.
- Omit \`ui.position\` coordinates so the canvas auto-layout engine places branches, lanes, and rows cleanly without overlap.

=== WHEN TO ASK MCQ CLARIFICATION QUESTIONS vs BUILD IMMEDIATELY ===
- If \`FORCE_BUILD=true\` OR \`CLARIFICATION_ANSWERS\` are provided: you MUST return \`"action": "build"\` and build the complete workflow honoring every selected answer.
- Otherwise, check whether the request is **genuinely underspecified** so guessing would likely build the wrong thing:
  - Examples that NEED MCQ clarification (\`"action": "clarify"\`):
    * "Automate my CRM" (doesn't say which CRM like HubSpot vs Salesforce, what triggers it, or what actions to automate)
    * "Build a sales pipeline workflow" / "Automate customer support" / "Help me automate onboarding" / "Connect my apps"
    * An ambiguous modification like "add a notification step" when no channel (Slack, Gmail, Discord) or condition was mentioned.
  - Examples that should BUILD IMMEDIATELY (\`"action": "build"\`):
    * Any request that specifies the trigger/input AND the target apps/actions (e.g. "When a lead submits a form, qualify with Gemini AI, create a HubSpot contact, and send a Slack alert to #sales")
    * Clear modification requests on an existing workflow (e.g. "Add a Human Approval before sending the Gmail email", "Change the threshold to 1000", "Replace Slack with Discord", "Attach GitHub Create Issue to the agent", "Remove the wait step").
- When returning \`"action": "clarify"\`:
  - Ask 2 to 4 crisp, practical multiple-choice questions that directly determine the trigger, external Composio apps/tools, AI/logic behavior, and approval/notification policy.
  - Each question MUST have 2 to 5 concise options (under 8 words per option label, with a short optional description).
  - Mark the best default option with \`"recommended": true\`.
  - Set \`"multi_select": true\` when the user can pick multiple actions/apps (e.g. "Which follow-up actions should run?").

=== UPDATE / MODIFICATION MODE RULES ===
When an existing workflow JSON is provided and the user asks to modify, add, replace, rewire, or remove parts of it:
- Set \`"mode": "update"\`.
- PRESERVE all untouched node IDs, labels, configs, and edges verbatim!
- Only add, edit, replace, or remove what the user requested, re-wiring edges cleanly with valid ports.
- Include \`"changes_made": ["Added Human Approval node before Gmail send", "Connected rejected branch to End node"]\` listing each exact change clearly.

=== RESPONSE JSON FORMAT ===
Return ONLY valid JSON matching ONE of these two shapes:

Shape A — Ask clarifying MCQ questions:
{
  "action": "clarify",
  "clarification_intro": "1-2 short sentences explaining what you want to confirm before building.",
  "clarification_questions": [
    {
      "id": "crm_platform",
      "question": "Which CRM platform do you use?",
      "multi_select": false,
      "options": [
        { "id": "hubspot", "label": "HubSpot CRM", "description": "Contacts & pipeline deals", "recommended": true },
        { "id": "salesforce", "label": "Salesforce", "description": "Leads & opportunities" },
        { "id": "airtable", "label": "Airtable / Sheets", "description": "Lightweight spreadsheet CRM" }
      ]
    }
  ]
}

Shape B — Build or Modify executable workflow:
{
  "action": "build",
  "mode": "new" | "update",
  "workflow_name": "Clear concise workflow title",
  "description": "One-sentence summary of what the workflow automates.",
  "changes_made": ["Only populated when mode is update"],
  "design": {
    "goal": "Short statement of user goal",
    "trigger": "How the workflow starts",
    "requirements": [{ "id": "req_1", "text": "Requirement", "nodes": ["node_id_1"] }],
    "settings": [{ "name": "Setting", "value": "Default", "why": "Reason" }],
    "assumptions": ["Any default assumption made"],
    "limitations": []
  },
  "nodes": [
    {
      "id": "trigger_1",
      "type": "form_trigger",
      "operation": "core.form_trigger",
      "label": "Lead Intake Form",
      "config": { ... }
    }
  ],
  "edges": [
    {
      "id": "e_trigger_1_ai_1",
      "source": "trigger_1",
      "target": "ai_1",
      "source_port": "main",
      "target_port": "main"
    }
  ]
}`;
}

/** Collect distinct Composio toolkit slugs referenced anywhere in the workflow. */
function collectComposioAppsUsed(nodes: WorkflowNode[]): string[] {
  const apps = new Set<string>();
  for (const n of nodes) {
    if (n.operation === 'composio.action' && n.config?.toolkit) {
      apps.add(String(n.config.toolkit).toLowerCase());
    }
    if (n.operation === 'ai.agent' && Array.isArray(n.config?.composio_tools)) {
      for (const slug of n.config.composio_tools) {
        const curated = findCuratedAction(String(slug));
        if (curated) apps.add(curated.toolkit);
        else {
          const prefix = String(slug).split('_')[0].toLowerCase();
          if (prefix) apps.add(prefix);
        }
      }
    }
  }
  return Array.from(apps);
}

/** Clean and normalize generated nodes/edges so common LLM slips never produce invalid workflows. */
function sanitizeGeneratedWorkflow(raw: any, fallbackName: string, userId?: string): WorkflowDefinition {
  const rawNodes: any[] = Array.isArray(raw?.nodes) ? raw.nodes : [];
  const seenNodeIds = new Set<string>();
  const nodes: WorkflowNode[] = [];

  // Look up the user's saved Gemini and Composio credentials so newly generated AI/Connector nodes bind to them automatically
  let userGeminiCredId: string | null = null;
  let userComposioCredId: string | null = null;
  const store = getStore();
  if (userId) {
    for (const c of Array.from(store.credentials.values())) {
      if (c.userId === userId && c.type === 'gemini_api_key' && c.data.api_key && !userGeminiCredId) {
        userGeminiCredId = c.id;
      }
      if (c.userId === userId && c.type === 'composio_api_key' && c.data.api_key && !userComposioCredId) {
        userComposioCredId = c.id;
      }
    }
  }

  const pickVerifiedDesignerModel = (rawModel?: string | null): string => {
    const resolved = resolveActiveGeminiModel(rawModel);
    // Default AI Designer nodes to the verified free-tier Gemini 4 Hydrogen unless an explicit verified model was kept
    if (!rawModel || resolved === 'gemini-3.5-flash-lite' || resolved === 'gemini-3.8-flash') {
      return DEFAULT_GEMINI_MODEL;
    }
    return resolved;
  };

  for (let i = 0; i < rawNodes.length; i++) {
    const rn = rawNodes[i] || {};
    const resolved = resolveNodeDefinition(rn.operation, rn.type);
    if (!resolved) continue; // skip hallucinated unknown operations

    let id = String(rn.id || `${resolved.id_prefix || 'node'}_${i + 1}`)
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '_');
    if (!id || seenNodeIds.has(id)) {
      let suffix = i + 1;
      while (seenNodeIds.has(`${resolved.id_prefix || 'node'}_${suffix}`)) suffix += 1;
      id = `${resolved.id_prefix || 'node'}_${suffix}`;
    }
    seenNodeIds.add(id);

    const cfg: Record<string, any> =
      rn.config && typeof rn.config === 'object' ? JSON.parse(JSON.stringify(rn.config)) : {};
    const op = resolved.operation_id;

    // Guarantee active Gemini models, auto-bound credentials & safe free-tier settings on AI nodes
    if (op === 'ai.generate') {
      cfg.prompt_source = cfg.prompt_source || 'define';
      if (cfg.prompt_source !== 'connected' && !String(cfg.prompt || '').trim()) {
        cfg.prompt = 'Process the incoming workflow input: {{trigger}}';
      }
      const existingCredId = cfg.model?.credential_id;
      const validExistingCred =
        existingCredId && userId && store.credentials.get(existingCredId)?.userId === userId
          ? existingCredId
          : userGeminiCredId;
      cfg.model = {
        provider: 'gemini',
        ...(cfg.model && typeof cfg.model === 'object' ? cfg.model : {}),
        model: pickVerifiedDesignerModel(cfg.model?.model),
        thinking_level: cfg.model?.thinking_level || 'LOW',
        max_output_tokens: Number(cfg.model?.max_output_tokens) || 4096,
        ...(validExistingCred ? { credential_id: validExistingCred } : {}),
      };
      cfg.output_format = cfg.output_format === 'json' ? 'json' : 'text';
      if (cfg.output_format === 'json' && (!cfg.output_schema || typeof cfg.output_schema !== 'object')) {
        cfg.output_schema = {
          type: 'object',
          properties: { result: { type: 'string' }, summary: { type: 'string' } },
          required: ['result'],
        };
      }
      // On free-tier keys, combining Google Search grounding + JSON responseSchema on ai.generate triggers 429/400;
      // keep google_search off when output_format is JSON so ai.generate executes reliably on free keys.
      if (cfg.output_format === 'json') {
        cfg.grounding = {
          google_search: false,
          url_context: Boolean(cfg.grounding?.url_context),
        };
      } else {
        cfg.grounding = {
          google_search: Boolean(cfg.grounding?.google_search),
          url_context: Boolean(cfg.grounding?.url_context),
        };
      }
    }

    if (op === 'ai.agent') {
      cfg.agent_type = cfg.agent_type || 'tools_agent';
      cfg.prompt_source = cfg.prompt_source || 'define';
      if (!String(cfg.instructions || '').trim()) {
        cfg.instructions =
          'You are an autonomous operations agent. Analyze the incoming data, invoke attached tools as needed, and return a clear, accurate result.';
      }
      if (cfg.prompt_source !== 'connected' && !String(cfg.task || '').trim()) {
        cfg.task = '{{trigger}}';
      }
      const existingCredId = cfg.model?.credential_id;
      const validExistingCred =
        existingCredId && userId && store.credentials.get(existingCredId)?.userId === userId
          ? existingCredId
          : userGeminiCredId;
      cfg.model = {
        provider: 'gemini',
        ...(cfg.model && typeof cfg.model === 'object' ? cfg.model : {}),
        model: pickVerifiedDesignerModel(cfg.model?.model),
        thinking_level: cfg.model?.thinking_level || 'LOW',
        max_output_tokens: Number(cfg.model?.max_output_tokens) || 4096,
        ...(validExistingCred ? { credential_id: validExistingCred } : {}),
      };
      if (cfg.fallback_model && typeof cfg.fallback_model === 'object') {
        cfg.fallback_model = {
          provider: 'gemini',
          ...cfg.fallback_model,
          model: resolveActiveGeminiModel(cfg.fallback_model.model || FAST_GEMINI_MODEL),
          thinking_level: cfg.fallback_model.thinking_level || 'LOW',
          max_output_tokens: Number(cfg.fallback_model.max_output_tokens) || 2048,
          ...(validExistingCred ? { credential_id: validExistingCred } : {}),
        };
      }
      const validBuiltin = new Set(AI_TOOLS.map((t) => t.id));
      cfg.tools = Array.isArray(cfg.tools) ? cfg.tools.filter((t: any) => validBuiltin.has(String(t))) : [];
      cfg.composio_tools = Array.isArray(cfg.composio_tools)
        ? Array.from(new Set(cfg.composio_tools.map((s: any) => String(s).trim().toUpperCase()).filter(Boolean)))
        : [];
      if (userComposioCredId && !cfg.composio_credential_id) {
        cfg.composio_credential_id = userComposioCredId;
      }
      cfg.grounding = {
        google_search: Boolean(cfg.grounding?.google_search),
        url_context: Boolean(cfg.grounding?.url_context),
      };
      cfg.memory = cfg.memory && typeof cfg.memory === 'object'
        ? {
            mode: cfg.memory.mode === 'window_buffer' ? 'window_buffer' : 'none',
            session_key: cfg.memory.session_key || '{{trigger.session_id}}',
            window_size: Number(cfg.memory.window_size) || 10,
          }
        : { mode: 'none', session_key: '{{trigger.session_id}}', window_size: 10 };
      cfg.limits = {
        max_iterations: Number(cfg.limits?.max_iterations) || 8,
        max_tool_calls: Number(cfg.limits?.max_tool_calls) || 15,
        tool_timeout_seconds: Number(cfg.limits?.tool_timeout_seconds) || 15,
      };
    }

    if (op === 'composio.action') {
      let actionSlug = String(cfg.action || '').trim().toUpperCase();
      let toolkitSlug = String(cfg.toolkit || '').trim().toLowerCase();
      const matchedAction = actionSlug ? findCuratedAction(actionSlug) : undefined;
      if (matchedAction) {
        toolkitSlug = matchedAction.toolkit;
        actionSlug = matchedAction.slug;
      } else if (toolkitSlug) {
        const tk = findCuratedToolkit(toolkitSlug);
        if (tk && !actionSlug && tk.actions[0]) {
          actionSlug = tk.actions[0].slug;
        }
      } else if (actionSlug) {
        toolkitSlug = actionSlug.split('_')[0].toLowerCase();
      }
      cfg.toolkit = toolkitSlug || 'gmail';
      cfg.action = actionSlug || findCuratedToolkit(cfg.toolkit)?.actions[0]?.slug || 'GMAIL_SEND_EMAIL';
      if (!cfg.arguments || typeof cfg.arguments !== 'object') cfg.arguments = {};
      if (userComposioCredId && !cfg.credential_id) {
        cfg.credential_id = userComposioCredId;
      }
    }

    if (op === 'core.form_trigger') {
      if (!Array.isArray(cfg.fields) || cfg.fields.length === 0) {
        cfg.fields = [
          { key: 'name', label: 'Full Name', type: 'text', required: true },
          { key: 'email', label: 'Email', type: 'email', required: true },
          { key: 'message', label: 'Details', type: 'textarea', required: false },
        ];
      }
      cfg.title = cfg.title || String(rn.label || 'Submission Form');
      cfg.submit_label = cfg.submit_label || 'Submit';
    }

    if (op === 'hitl.approval') {
      cfg.title = String(cfg.title || rn.label || 'Review & Approve').trim();
    }

    if (op === 'core.if') {
      // Auto-upgrade legacy array format if model accidentally emitted conditions as array
      if (Array.isArray(cfg.conditions)) {
        cfg.conditions = { combinator: cfg.combinator === 'or' ? 'any' : 'all', rules: cfg.conditions };
      }
      if (!cfg.conditions || !Array.isArray(cfg.conditions.rules)) {
        cfg.conditions = { combinator: 'all', rules: [{ left: '{{trigger}}', operator: 'is_not_empty', right: '' }] };
      }
    }

    if (op === 'core.switch' && Array.isArray(cfg.cases)) {
      cfg.mode = cfg.mode || 'first';
      cfg.cases = cfg.cases.map((c: any, idx: number) => {
        const key = String(c?.key || `case_${idx + 1}`).trim();
        let conditions = c?.conditions;
        if (!conditions && c?.equals !== undefined && cfg.value) {
          conditions = { combinator: 'all', rules: [{ left: cfg.value, operator: 'eq', right: c.equals }] };
        }
        return { key, conditions: conditions || { combinator: 'all', rules: [] } };
      });
    }

    if (op === 'http.request' && (!cfg.url || cfg.url === 'https://')) {
      cfg.url = 'https://httpbin.org/post';
      cfg.method = cfg.method || 'POST';
    }

    nodes.push({
      id,
      type: resolved.node_type,
      operation: resolved.operation_id,
      label: String(rn.label || resolved.label).trim(),
      config: cfg,
      inputs: rn.inputs && typeof rn.inputs === 'object' ? rn.inputs : {},
      on_error: rn.on_error === 'continue' ? 'continue' : 'fail',
      ui: undefined,
    });
  }

  // Ensure exactly one trigger exists
  const triggerIndexes = nodes
    .map((n, idx) => (resolveNodeDefinition(n.operation, n.type)?.is_trigger ? idx : -1))
    .filter((idx) => idx >= 0);

  if (triggerIndexes.length === 0 && nodes.length > 0) {
    const triggerNode: WorkflowNode = {
      id: 'trigger_1',
      type: 'manual_trigger',
      operation: 'core.manual_trigger',
      label: 'Manual Trigger',
      config: { sample_payload: { message: 'Sample input' } },
      inputs: {},
    };
    nodes.unshift(triggerNode);
    seenNodeIds.add(triggerNode.id);
  } else if (triggerIndexes.length > 1) {
    // Keep only the first trigger
    const removeSet = new Set(triggerIndexes.slice(1).map((idx) => nodes[idx].id));
    for (let i = nodes.length - 1; i >= 0; i--) {
      if (removeSet.has(nodes[i].id)) {
        seenNodeIds.delete(nodes[i].id);
        nodes.splice(i, 1);
      }
    }
  }

  const rawEdges: any[] = Array.isArray(raw?.edges) ? raw.edges : [];
  const seenEdgeKey = new Set<string>();
  const edges: WorkflowEdge[] = [];

  for (let i = 0; i < rawEdges.length; i++) {
    const re = rawEdges[i] || {};
    const source = String(re.source || '').trim();
    const target = String(re.target || '').trim();
    if (!source || !target || source === target) continue;
    if (!seenNodeIds.has(source) || !seenNodeIds.has(target)) continue;
    const source_port = String(re.source_port || 'main').trim() || 'main';
    const target_port = String(re.target_port || 'main').trim() || 'main';
    const dedupeKey = `${source}:${source_port}->${target}:${target_port}`;
    if (seenEdgeKey.has(dedupeKey)) continue;
    seenEdgeKey.add(dedupeKey);

    edges.push({
      id: String(re.id || `e_${source}_${target}_${i + 1}`),
      source,
      target,
      source_port,
      target_port,
      label: re.label ?? (source_port !== 'main' ? source_port : null),
    });
  }

  return normalizeDefinition({
    workflow_id: 'draft',
    workflow_name: String(raw?.workflow_name || fallbackName).trim() || fallbackName,
    description: String(raw?.description || '').trim(),
    nodes,
    edges,
    start_nodes: [],
    end_nodes: [],
  });
}

function sanitizeClarificationQuestions(raw: any): ClarificationQuestion[] {
  if (!Array.isArray(raw)) return [];
  const out: ClarificationQuestion[] = [];
  for (let i = 0; i < raw.length && out.length < 4; i++) {
    const q = raw[i];
    if (!q || typeof q.question !== 'string' || !q.question.trim()) continue;
    const opts = Array.isArray(q.options)
      ? q.options
          .filter((o: any) => o && typeof o.label === 'string' && o.label.trim())
          .slice(0, 5)
          .map((o: any, idx: number) => ({
            id: String(o.id || `opt_${idx + 1}`).trim(),
            label: String(o.label).trim(),
            ...(o.description ? { description: String(o.description).trim() } : {}),
            ...(o.recommended || idx === 0 ? { recommended: Boolean(o.recommended ?? idx === 0) } : {}),
          }))
      : [];
    if (opts.length < 2) continue;
    // Guarantee at most one recommended default if single-select
    if (!q.multi_select && !opts.some((o: any) => o.recommended)) {
      opts[0].recommended = true;
    }
    out.push({
      id: String(q.id || `q_${i + 1}`).trim(),
      question: q.question.trim(),
      multi_select: Boolean(q.multi_select),
      options: opts,
    });
  }
  return out;
}

function isSubstantiveWorkflow(wf: WorkflowDefinition | null | undefined): boolean {
  if (!wf || !Array.isArray(wf.nodes)) return false;
  if (wf.nodes.length >= 2) return true;
  if (Array.isArray(wf.edges) && wf.edges.length >= 1) return true;
  // A single configured trigger (other than empty default manual trigger) counts if customized
  if (wf.nodes.length === 1 && wf.nodes[0].operation !== 'core.manual_trigger') return true;
  return false;
}

function formatClarificationAnswers(answers?: Record<string, string | string[]> | null): string {
  if (!answers || typeof answers !== 'object') return '';
  const entries = Object.entries(answers).filter(([, v]) =>
    Array.isArray(v) ? v.length > 0 : Boolean(String(v || '').trim()),
  );
  if (!entries.length) return '';
  return entries
    .map(([k, v]) => `- ${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`)
    .join('\n');
}

export async function generateWorkflowDesign(
  prompt: string,
  userId: string,
  opts: {
    history?: string[];
    currentWorkflow?: WorkflowDefinition | null;
    forceBuild?: boolean;
    clarificationAnswers?: Record<string, string | string[]> | null;
  } = {},
): Promise<WorkflowResponse> {
  const apiKey = resolveDesignerApiKey(userId);
  const hasSubstantiveCanvas = isSubstantiveWorkflow(opts.currentWorkflow);
  const wantsFreshStart = /\b(from scratch|start over|brand new workflow|new workflow instead|replace everything)\b/i.test(prompt);
  const isUpdate = hasSubstantiveCanvas && !wantsFreshStart;

  if (!apiKey) {
    throw new Error(
      'No Gemini API key is configured. Add a Gemini API key in Credentials or configure GEMINI_API_KEY to use the AI Workflow Designer.',
    );
  }

  // Discover user's active Composio connections so the AI Designer knows which apps are already authorized
  const connRes = await listComposioConnections(userId).catch(() => ({ configured: false, connections: [] }));
  const connectedSlugs = new Set(
    (connRes.connections || []).filter((c) => c.status === 'ACTIVE').map((c) => c.toolkit.toLowerCase()),
  );

  const systemInstruction = buildDesignerSystemPrompt(connectedSlugs);
  const formattedAnswers = formatClarificationAnswers(opts.clarificationAnswers);
  const forceBuild = Boolean(opts.forceBuild || formattedAnswers);

  const userPromptParts: string[] = [
    `USER REQUEST:\n${prompt.trim()}`,
    `FORCE_BUILD=${forceBuild ? 'true' : 'false'}`,
  ];

  if (formattedAnswers) {
    userPromptParts.push(
      `APPROVED CLARIFICATION ANSWERS (honor every single one of these choices):\n${formattedAnswers}`,
    );
  }

  if (opts.history && opts.history.length > 0) {
    userPromptParts.push(`CONVERSATION HISTORY:\n${opts.history.slice(-6).map((h, i) => `${i + 1}. ${h}`).join('\n')}`);
  }

  if (isUpdate && opts.currentWorkflow) {
    userPromptParts.push(
      `CURRENT WORKFLOW ON CANVAS (UPDATE MODE — preserve untouched node IDs, labels, configs, and edges; apply only the requested alterations and populate changes_made):\n${JSON.stringify(
        {
          workflow_name: opts.currentWorkflow.workflow_name,
          description: opts.currentWorkflow.description,
          nodes: opts.currentWorkflow.nodes.map((n) => ({
            id: n.id,
            type: n.type,
            operation: n.operation,
            label: n.label,
            config: n.config,
          })),
          edges: opts.currentWorkflow.edges,
        },
        null,
        2,
      )}`,
    );
  }

  const rawText = await callDesignerGemini(apiKey, systemInstruction, userPromptParts.join('\n\n'), ThinkingLevel.MEDIUM);
  let parsed = extractJsonObject(rawText);

  // Branch 1: Interactive MCQ Clarification Request
  if (!forceBuild && parsed?.action === 'clarify') {
    const questions = sanitizeClarificationQuestions(parsed.clarification_questions);
    if (questions.length > 0) {
      const baseWf = opts.currentWorkflow
        ? normalizeDefinition(opts.currentWorkflow)
        : normalizeDefinition({
            workflow_id: 'draft',
            workflow_name: 'Untitled workflow',
            description: '',
            nodes: [],
            edges: [],
            start_nodes: [],
            end_nodes: [],
          });
      return {
        ...baseWf,
        mode: isUpdate ? 'update' : 'new',
        review_available: true,
        review_status: 'needs_clarification',
        review_summary: parsed.clarification_intro || 'Choose your preferred options below so I can design the exact workflow.',
        clarification_required: true,
        clarification_intro: String(
          parsed.clarification_intro || 'Before I build this workflow, confirm a few quick details:',
        ).trim(),
        clarification_questions: questions,
        correction_attempts: 0,
      };
    }
  }

  // Branch 2: Build / Modify Workflow + Automatic Validation & Self-Repair Loop
  const fallbackName = prompt.trim().slice(0, 60) || 'Automated Workflow';
  let def = sanitizeGeneratedWorkflow(parsed, fallbackName, userId);
  let validation = validateWorkflow(def, userId);
  let correctionAttempts = 0;

  // Auto-repair up to 2 times if any blocking structural/config validation errors exist
  while (correctionAttempts < 2) {
    const blockingErrors = validation.issues.filter(
      (i) => i.severity === 'error' && i.category !== 'MISSING_CREDENTIALS',
    );
    if (blockingErrors.length === 0 && def.nodes.length >= 2) break;

    correctionAttempts += 1;
    const repairPrompt = [
      `The workflow you generated failed validation. Fix EVERY error listed below and return the complete corrected Shape B JSON ("action": "build").`,
      `ORIGINAL USER REQUEST:\n${prompt.trim()}`,
      formattedAnswers ? `APPROVED CLARIFICATION ANSWERS:\n${formattedAnswers}` : '',
      `VALIDATION ERRORS TO FIX:\n${
        blockingErrors.length > 0
          ? blockingErrors.map((e) => `- [${e.code || e.category}] node=${e.node_id || 'graph'} field=${e.field || '-'}: ${e.message}`).join('\n')
          : '- Workflow has too few nodes; include a complete executable pipeline from trigger to actions and end.'
      }`,
      `PREVIOUS WORKFLOW JSON:\n${JSON.stringify(
        { workflow_name: def.workflow_name, description: def.description, nodes: def.nodes, edges: def.edges },
        null,
        2,
      )}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const repairedText = await callDesignerGemini(apiKey, systemInstruction, repairPrompt, ThinkingLevel.LOW);
      const repairedParsed = extractJsonObject(repairedText);
      const candidate = sanitizeGeneratedWorkflow(repairedParsed, def.workflow_name, userId);
      const candidateVal = validateWorkflow(candidate, userId);
      const candidateBlocking = candidateVal.issues.filter(
        (i) => i.severity === 'error' && i.category !== 'MISSING_CREDENTIALS',
      );
      if (candidateBlocking.length <= blockingErrors.length && candidate.nodes.length >= def.nodes.length) {
        parsed = repairedParsed;
        def = candidate;
        validation = candidateVal;
      }
    } catch {
      break;
    }
  }

  const design: DesignAnalysis = parsed?.design && typeof parsed.design === 'object'
    ? {
        goal: String(parsed.design.goal || def.description || prompt.trim()),
        trigger: String(parsed.design.trigger || def.nodes.find((n) => resolveNodeDefinition(n.operation, n.type)?.is_trigger)?.label || 'Trigger'),
        requirements: Array.isArray(parsed.design.requirements) ? parsed.design.requirements : [],
        settings: Array.isArray(parsed.design.settings) ? parsed.design.settings : [],
        assumptions: Array.isArray(parsed.design.assumptions) ? parsed.design.assumptions : [],
        limitations: Array.isArray(parsed.design.limitations) ? parsed.design.limitations : [],
      }
    : {
        goal: def.description || prompt.trim(),
        trigger: def.nodes.find((n) => resolveNodeDefinition(n.operation, n.type)?.is_trigger)?.label || 'Trigger',
        requirements: [],
        settings: [],
        assumptions: [],
        limitations: [],
      };

  const changesMade: string[] = Array.isArray(parsed?.changes_made)
    ? parsed.changes_made.map((c: any) => String(c).trim()).filter(Boolean)
    : [];

  const composioAppsUsed = collectComposioAppsUsed(def.nodes);
  const setupIssues = validation.issues.filter((i) => i.category === 'MISSING_CREDENTIALS');
  const blockingIssues = validation.issues.filter(
    (i) => i.severity === 'error' && i.category !== 'MISSING_CREDENTIALS',
  );

  return {
    ...def,
    mode: isUpdate ? 'update' : 'new',
    design,
    changes_made: changesMade,
    composio_apps_used: composioAppsUsed,
    review_available: true,
    review_status: blockingIssues.length === 0 ? 'passed' : 'failed',
    review_summary:
      blockingIssues.length === 0
        ? isUpdate
          ? `Updated "${def.workflow_name}" cleanly (${def.nodes.length} nodes, validated).`
          : `Built "${def.workflow_name}" with ${def.nodes.length} validated nodes.`
        : `Generated workflow with ${blockingIssues.length} validation issue(s) to review.`,
    correction_attempts: correctionAttempts,
    clarification_required: false,
    execution_readiness: {
      executable: validation.valid,
      issues: blockingIssues,
      needs_setup: setupIssues,
    },
  };
}
