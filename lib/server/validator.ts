import type {
  InferredOutputFields,
  ValidationIssue,
  ValidationResult,
  WorkflowDefinition,
  WorkflowNode,
} from '@/types/workflow';
import { findLegacyNode, hasPlatformGeminiKey, resolveNodeDefinition } from './registry';
import { getStore } from './store';

export function normalizeDefinition(def: WorkflowDefinition): WorkflowDefinition {
  const nodes = (def.nodes || []).map((n) => {
    const resolved = resolveNodeDefinition(n.operation, n.type);
    return {
      ...n,
      operation: n.operation || resolved?.operation_id || n.type,
      type: resolved?.node_type || n.type,
      config: n.config && typeof n.config === 'object' ? n.config : {},
      inputs: n.inputs && typeof n.inputs === 'object' ? n.inputs : {},
      on_error: n.on_error || 'fail',
    };
  });
  const edges = (def.edges || []).map((e) => ({
    ...e,
    source_port: e.source_port || 'main',
    target_port: e.target_port || 'main',
  }));

  const incoming = new Set(edges.map((e) => e.target));
  const outgoing = new Set(edges.map((e) => e.source));
  const start_nodes = nodes
    .filter((n) => {
      const resolved = resolveNodeDefinition(n.operation, n.type);
      return resolved?.is_trigger || !incoming.has(n.id);
    })
    .map((n) => n.id);
  const end_nodes = nodes
    .filter((n) => n.operation === 'core.end' || !outgoing.has(n.id))
    .map((n) => n.id);

  return {
    schema_version: def.schema_version ?? 2,
    workflow_id: def.workflow_id || 'draft',
    workflow_name: (def.workflow_name || 'Untitled workflow').trim() || 'Untitled workflow',
    description: def.description ?? '',
    nodes,
    edges,
    start_nodes,
    end_nodes,
    settings: def.settings,
    ui: def.ui,
  };
}

export function validateWorkflow(def: WorkflowDefinition, userId?: string): ValidationResult {
  const issues: ValidationIssue[] = [];
  const nodes = def.nodes || [];
  const edges = def.edges || [];
  const nodeMap = new Map<string, WorkflowNode>();

  for (const n of nodes) {
    if (nodeMap.has(n.id)) {
      issues.push({
        category: 'GRAPH_VALIDATION',
        code: 'graph.duplicate_node',
        message: `Duplicate node id "${n.id}".`,
        severity: 'error',
        node_id: n.id,
      });
    }
    nodeMap.set(n.id, n);
  }

  const triggers: WorkflowNode[] = [];

  for (const node of nodes) {
    const resolved = resolveNodeDefinition(node.operation, node.type);
    if (!resolved) {
      const legacy = findLegacyNode(node.operation, node.type);
      if (legacy) {
        issues.push({
          category: 'UNSUPPORTED_CAPABILITY',
          code: 'node.legacy',
          message: `Node "${node.label}" uses "${legacy.label}" (${legacy.node_type}), which is no longer supported. ${legacy.reason}`,
          severity: 'error',
          node_id: node.id,
          suggestion: legacy.replacement || 'Delete or replace this node with a supported node.',
        });
      } else {
        issues.push({
          category: 'UNSUPPORTED_CAPABILITY',
          code: 'node.unknown',
          message: `Node "${node.label}" has unknown operation "${node.operation || node.type}".`,
          severity: 'error',
          node_id: node.id,
          suggestion: 'Replace this node with one from the node library.',
        });
      }
      continue;
    }

    if (resolved.is_trigger) {
      triggers.push(node);
    }

    const cfg = node.config || {};
    const op = resolved.operation_id;

    if (op === 'http.request') {
      const url = String(cfg.url ?? '').trim();
      if (!url || url === 'https://' || url === 'http://') {
        issues.push({
          category: 'SCHEMA_VALIDATION',
          code: 'config.required',
          message: 'HTTP Request requires a valid URL.',
          severity: 'error',
          node_id: node.id,
          field: 'url',
          field_label: 'URL',
          suggestion: 'Enter a full URL such as https://api.example.com/data.',
        });
      }
      if (cfg.auth?.type && cfg.auth.type !== 'none' && !cfg.auth.credential_id) {
        issues.push({
          category: 'MISSING_CREDENTIALS',
          code: 'credentials.missing',
          message: `HTTP Request uses "${cfg.auth.type}" authentication but no credential is selected.`,
          severity: 'error',
          node_id: node.id,
          field: 'auth.credential_id',
          field_label: 'Credential',
          suggestion: 'Select a saved credential or switch Authentication to "none".',
        });
      }
    }

    if (op === 'ai.generate') {
      if (cfg.prompt_source !== 'connected' && !String(cfg.prompt ?? '').trim()) {
        issues.push({
          category: 'SCHEMA_VALIDATION',
          code: 'config.required',
          message: 'AI Generate requires a prompt (or switch Prompt Source to Connected Input).',
          severity: 'error',
          node_id: node.id,
          field: 'prompt',
          field_label: 'Prompt',
        });
      }
      checkAiCredentials(node, cfg.model, userId, issues);
    }

    if (op === 'ai.agent') {
      if (!String(cfg.instructions ?? '').trim()) {
        issues.push({
          category: 'SCHEMA_VALIDATION',
          code: 'config.required',
          message: 'AI Agent requires System Message / agent instructions.',
          severity: 'error',
          node_id: node.id,
          field: 'instructions',
          field_label: 'System Message',
        });
      }
      checkAiCredentials(node, cfg.model, userId, issues);
    }

    if (op === 'composio.action') {
      if (!String(cfg.toolkit ?? '').trim()) {
        issues.push({
          category: 'SCHEMA_VALIDATION',
          code: 'config.required',
          message: 'Connector requires an Application / Toolkit.',
          severity: 'error',
          node_id: node.id,
          field: 'toolkit',
          field_label: 'Application',
        });
      }
      if (!String(cfg.action ?? '').trim()) {
        issues.push({
          category: 'SCHEMA_VALIDATION',
          code: 'config.required',
          message: 'Connector requires an Action slug.',
          severity: 'error',
          node_id: node.id,
          field: 'action',
          field_label: 'Action',
        });
      }
    }

    if (op === 'core.filter' && !String(cfg.items ?? '').trim()) {
      issues.push({
        category: 'SCHEMA_VALIDATION',
        code: 'config.required',
        message: 'Filter requires an Items expression.',
        severity: 'error',
        node_id: node.id,
        field: 'items',
        field_label: 'Items (array)',
      });
    }

    if (op === 'core.loop' && !String(cfg.items ?? '').trim()) {
      issues.push({
        category: 'SCHEMA_VALIDATION',
        code: 'config.required',
        message: 'Loop requires an Items expression.',
        severity: 'error',
        node_id: node.id,
        field: 'items',
        field_label: 'Items (array)',
      });
    }

    if (op === 'core.array' && !String(cfg.items ?? '').trim()) {
      issues.push({
        category: 'SCHEMA_VALIDATION',
        code: 'config.required',
        message: 'Array node requires an Items expression.',
        severity: 'error',
        node_id: node.id,
        field: 'items',
        field_label: 'Items (array)',
      });
    }

    if (op === 'core.json_parse' && !String(cfg.source ?? '').trim()) {
      issues.push({
        category: 'SCHEMA_VALIDATION',
        code: 'config.required',
        message: 'JSON Parse requires a source expression.',
        severity: 'error',
        node_id: node.id,
        field: 'source',
        field_label: 'JSON source',
      });
    }

    if (op === 'core.code' && !String(cfg.code ?? '').trim()) {
      issues.push({
        category: 'SCHEMA_VALIDATION',
        code: 'config.required',
        message: 'Code node requires code to execute.',
        severity: 'error',
        node_id: node.id,
        field: 'code',
        field_label: 'Code',
      });
    }

    if (op === 'hitl.approval' && !String(cfg.title ?? '').trim()) {
      issues.push({
        category: 'SCHEMA_VALIDATION',
        code: 'config.required',
        message: 'Approval node requires an Approval title.',
        severity: 'error',
        node_id: node.id,
        field: 'title',
        field_label: 'Approval title',
      });
    }

    if (op === 'core.form_trigger') {
      const fields = Array.isArray(cfg.fields) ? cfg.fields : [];
      if (fields.length === 0) {
        issues.push({
          category: 'SCHEMA_VALIDATION',
          code: 'config.required',
          message: 'Form trigger must have at least one field.',
          severity: 'error',
          node_id: node.id,
          field: 'fields',
          field_label: 'Fields',
        });
      }
    }
  }

  if (nodes.length === 0) {
    issues.push({
      category: 'GRAPH_VALIDATION',
      code: 'graph.empty',
      message: 'Workflow has no nodes. Add a trigger node to begin.',
      severity: 'error',
      suggestion: 'Drag a Click, Chat, Webhook, or Form trigger onto the canvas.',
    });
  } else if (triggers.length === 0) {
    issues.push({
      category: 'GRAPH_VALIDATION',
      code: 'graph.no_trigger',
      message: 'Workflow must have a trigger node (Click, Chat, Webhook, or Form).',
      severity: 'error',
      suggestion: 'Add a trigger from the Triggers section of the node library.',
    });
  } else if (triggers.length > 1) {
    issues.push({
      category: 'GRAPH_VALIDATION',
      code: 'graph.multiple_triggers',
      message: `Workflow has ${triggers.length} trigger nodes; only 1 trigger is allowed.`,
      severity: 'error',
      node_id: triggers[1].id,
      suggestion: 'Keep a single trigger node for this workflow.',
    });
  }

  // Edge validation + topological sort
  const indeg = new Map<string, number>();
  const children = new Map<string, string[]>();
  for (const n of nodes) {
    indeg.set(n.id, 0);
    children.set(n.id, []);
  }

  for (const e of edges) {
    if (!nodeMap.has(e.source) || !nodeMap.has(e.target)) {
      issues.push({
        category: 'GRAPH_VALIDATION',
        code: 'graph.dangling_edge',
        message: `Edge "${e.id}" references a missing node.`,
        severity: 'error',
        edge_id: e.id,
      });
      continue;
    }
    if (e.source === e.target) {
      issues.push({
        category: 'GRAPH_VALIDATION',
        code: 'graph.self_loop',
        message: `Node "${e.source}" cannot connect to itself.`,
        severity: 'error',
        node_id: e.source,
        edge_id: e.id,
      });
      continue;
    }
    children.get(e.source)!.push(e.target);
    indeg.set(e.target, (indeg.get(e.target) || 0) + 1);
  }

  const queue: string[] = [];
  for (const [id, d] of Array.from(indeg.entries())) {
    if (d === 0) queue.push(id);
  }

  const order: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    order.push(id);
    for (const c of children.get(id) || []) {
      const next = (indeg.get(c) || 0) - 1;
      indeg.set(c, next);
      if (next === 0) queue.push(c);
    }
  }

  if (order.length < nodes.length) {
    const cycleNode = nodes.find((n) => !order.includes(n.id));
    issues.push({
      category: 'GRAPH_VALIDATION',
      code: 'graph.cycle',
      message: 'Workflow contains a cycle. Workflows must be acyclic directed graphs (DAGs).',
      severity: 'error',
      node_id: cycleNode?.id ?? null,
      suggestion: 'Remove the edge creating a loop; use a Loop node for iteration.',
    });
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;

  return {
    valid: errorCount === 0,
    issues,
    error_count: errorCount,
    warning_count: warningCount,
    order,
    trigger_node_id: triggers[0]?.id ?? null,
  };
}

function checkAiCredentials(
  node: WorkflowNode,
  modelCfg: any,
  userId: string | undefined,
  issues: ValidationIssue[],
): void {
  const store = getStore();
  const credId = modelCfg?.credential_id;
  if (credId && userId) {
    const cred = store.credentials.get(credId);
    if (cred && cred.userId === userId && cred.data.api_key) {
      return;
    }
  }

  if (userId) {
    const hasUserGeminiCred = Array.from(store.credentials.values()).some(
      (c) => c.userId === userId && c.type === 'gemini_api_key' && Boolean(c.data.api_key),
    );
    if (hasUserGeminiCred) {
      return;
    }
  }

  if (!hasPlatformGeminiKey()) {
    issues.push({
      category: 'MISSING_CREDENTIALS',
      code: 'credentials.platform_key_missing',
      message: 'No Gemini API key credential saved in your account and no platform GEMINI_API_KEY is configured.',
      severity: 'warning',
      node_id: node.id,
      field: 'model',
      field_label: 'Model',
      suggestion: 'Add a free Gemini API key in Credentials.',
    });
  }
}

export function inferOutputFields(def: WorkflowDefinition): { nodes: Record<string, InferredOutputFields> } {
  const result: Record<string, InferredOutputFields> = {};

  for (const node of def.nodes || []) {
    const resolved = resolveNodeDefinition(node.operation, node.type);
    const op = resolved?.operation_id || node.operation || node.type;
    const cfg = node.config || {};
    const fields: { path: string; expr: string }[] = [];
    let source: InferredOutputFields['source'] = 'schema';

    const push = (path: string, isTrigger = false) => {
      const expr = isTrigger
        ? `{{trigger${path}}}`
        : `{{nodes.${node.id}.output${path}}}`;
      fields.push({ path, expr });
    };

    if (op === 'core.manual_trigger') {
      source = 'config';
      const sample = cfg.sample_payload;
      if (sample && typeof sample === 'object' && !Array.isArray(sample)) {
        for (const k of Object.keys(sample)) push(`.${k}`, true);
      }
      if (fields.length === 0) push('', true);
    } else if (op === 'core.chat_trigger') {
      push('.message', true);
      push('.submitted_at', true);
    } else if (op === 'core.webhook_trigger') {
      push('.body', true);
      push('.headers', true);
      push('.query', true);
      push('.method', true);
    } else if (op === 'core.form_trigger') {
      source = 'config';
      const formFields = Array.isArray(cfg.fields) ? cfg.fields : [];
      for (const f of formFields) {
        if (f?.key) push(`.submission.${f.key}`, true);
      }
      push('.submitted_at', true);
    } else if (op === 'core.set') {
      source = 'config';
      const list = Array.isArray(cfg.fields) ? cfg.fields : [];
      for (const f of list) {
        if (f?.name) push(`.${f.name}`);
      }
    } else if (op === 'core.transform') {
      source = 'config';
      const mappings = cfg.mappings && typeof cfg.mappings === 'object' ? cfg.mappings : {};
      for (const k of Object.keys(mappings)) push(`.${k}`);
    } else if (op === 'core.filter') {
      push('.items');
      push('.items[0]');
      push('.kept');
      push('.dropped');
    } else if (op === 'core.array') {
      push('.result');
      push('.count');
    } else if (op === 'core.datetime') {
      push('.result');
      push('.timestamp');
    } else if (op === 'http.request') {
      push('.status_code');
      push('.body');
      push('.headers');
      push('.url');
      push('.elapsed_ms');
    } else if (op === 'ai.generate' || op === 'ai.agent') {
      push('.result');
      const schemaProps = cfg.output_schema?.properties;
      if (schemaProps && typeof schemaProps === 'object') {
        source = 'config';
        for (const k of Object.keys(schemaProps)) push(`.result.${k}`);
      }
      push('.grounding_sources');
      if (op === 'ai.agent') {
        push('.tool_calls');
        push('.intermediate_steps');
      }
      push('.provider');
      push('.model');
      push('.usage');
    } else if (op === 'composio.action') {
      push('.data');
      push('.toolkit');
      push('.action');
      push('.elapsed_ms');
    } else if (op === 'hitl.approval') {
      push('.decision');
      push('.approved');
      push('.comment');
      push('.decided_by');
      push('.decided_at');
      push('.title');
      push('.data');
    } else if (op === 'core.loop') {
      push('.results');
      push('.results[0]');
      push('.count');
      push('.succeeded');
      push('.failed');
      push('.errors');
    } else if (op === 'core.merge') {
      source = 'config';
      const mode = cfg.mode || 'by_input';
      if (mode === 'append') {
        push('.items');
        push('.count');
      } else {
        const count = Math.max(2, Math.min(5, Number(cfg.inputs) || 2));
        for (let i = 1; i <= count; i++) push(`.input_${i}`);
      }
    } else {
      source = 'inherited';
      push('');
    }

    result[node.id] = { source, fields };
  }

  return { nodes: result };
}
