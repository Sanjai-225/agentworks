import type {
  AgentToolInfo,
  AIModelInfo,
  AIProviderInfo,
  CredentialTypeSpec,
  LegacyNodeType,
  NodeDefinition,
  PortDefinition,
  RetryPolicy,
} from '@/types/workflow';

export const CATEGORY_ORDER: string[] = [
  'triggers',
  'logic_flow',
  'data_operations',
  'ai',
  'human_in_the_loop',
  'tools_utilities',
  'integrations',
];

const DEFAULT_RETRY: RetryPolicy = {
  max_attempts: 1,
  backoff_seconds: 1,
  backoff_multiplier: 2,
  max_backoff_seconds: 30,
};

function pIn(id: string, name: string, data_type = 'any', description = ''): PortDefinition {
  return { id, name, port_type: 'input', data_type, description };
}

function pOut(id: string, name: string, data_type = 'any', description = ''): PortDefinition {
  return { id, name, port_type: 'output', data_type, description };
}

function makeNode(
  partial: Partial<NodeDefinition> &
    Pick<NodeDefinition, 'operation_id' | 'node_type' | 'label' | 'category' | 'description'>,
): NodeDefinition {
  return {
    inputs: [pIn('in_main', 'Input')],
    outputs: [pOut('out_main', 'Output')],
    default_config: {},
    compatible_tools: [],
    icon: 'box',
    tags: [],
    version: 1,
    executable: true,
    status: 'ready',
    aliases: [],
    is_trigger: false,
    ports_in: ['main'],
    ports_out: ['main'],
    ui_fields: [],
    config_schema: {},
    output_schema: {},
    credentials: [],
    side_effects: false,
    idempotent: true,
    default_retry: { ...DEFAULT_RETRY },
    default_timeout_seconds: 60,
    id_prefix: null,
    dynamic_ports: null,
    ai_guidance: null,
    ...partial,
  };
}

const MODEL_HELP =
  'Provider and verified model. The API key comes from the selected credential, or from the platform GEMINI_API_KEY when none is selected.';

export const EXECUTABLE_NODES: NodeDefinition[] = [
  // ---------------- Triggers ----------------
  makeNode({
    operation_id: 'core.manual_trigger',
    node_type: 'manual_trigger',
    aliases: ['manual', 'trigger', 'manual_start', 'start', 'click', 'click_trigger'],
    label: 'Click',
    category: 'triggers',
    description:
      'Starts the workflow when you click its Run button (or via the API). The run payload becomes its output.',
    inputs: [],
    outputs: [pOut('out_payload', 'Run Payload', 'object', 'JSON payload supplied when the run starts')],
    default_config: { sample_payload: {} },
    icon: 'play',
    tags: ['trigger', 'manual', 'click', 'button', 'start', 'user_input'],
    is_trigger: true,
    ports_in: [],
    ports_out: ['main'],
    id_prefix: 'manual_trigger',
    ui_fields: [
      {
        key: 'sample_payload',
        label: 'Default run payload',
        widget: 'json',
        help: 'Pre-filled JSON for the Run dialog.',
      },
    ],
    output_schema: { type: 'object', description: 'The JSON payload passed to the run.' },
  }),

  makeNode({
    operation_id: 'core.webhook_trigger',
    node_type: 'webhook_trigger',
    aliases: ['webhook'],
    label: 'Webhook',
    category: 'triggers',
    description: "Starts the workflow when an HTTP request hits the workflow's secret webhook URL.",
    inputs: [],
    outputs: [
      pOut('out_payload', 'Payload', 'object', 'Parsed request body'),
      pOut('out_headers', 'Headers', 'object', 'Request headers (sensitive headers removed)'),
    ],
    default_config: { method: 'POST' },
    icon: 'webhook',
    tags: ['trigger', 'webhook', 'http', 'api', 'ingress'],
    is_trigger: true,
    ports_in: [],
    ports_out: ['main'],
    id_prefix: 'webhook_trigger',
    ui_fields: [{ key: 'method', label: 'HTTP method', widget: 'select', options: ['POST', 'GET', 'PUT'] }],
    output_schema: {
      type: 'object',
      properties: {
        body: {},
        headers: { type: 'object' },
        query: { type: 'object' },
        method: { type: 'string' },
      },
    },
  }),

  makeNode({
    operation_id: 'core.chat_trigger',
    node_type: 'chat_trigger',
    aliases: ['chat', 'chat_input', 'user_message'],
    label: 'Chat',
    category: 'triggers',
    description: 'Starts the workflow from a text message typed by the user.',
    inputs: [],
    outputs: [pOut('out_message', 'Message', 'object', 'Submitted chat message')],
    default_config: { placeholder: 'Type a message…', sample_message: '' },
    icon: 'message-square',
    tags: ['trigger', 'chat', 'message', 'prompt', 'input'],
    is_trigger: true,
    ports_in: [],
    ports_out: ['main'],
    id_prefix: 'chat_trigger',
    ai_guidance:
      'Use for workflows that start from text the user types (summarise, extract, classify, answer). Reference the text as {{trigger.message}}.',
    ui_fields: [
      { key: 'placeholder', label: 'Chat box placeholder', widget: 'text' },
      {
        key: 'sample_message',
        label: 'Pre-filled message',
        widget: 'textarea',
        help: 'Optional text that pre-fills the chat box.',
      },
    ],
    output_schema: {
      type: 'object',
      properties: { message: { type: 'string' }, submitted_at: { type: 'string' } },
    },
  }),

  makeNode({
    operation_id: 'core.form_trigger',
    node_type: 'form_trigger',
    aliases: ['form', 'public_form'],
    label: 'Form',
    category: 'triggers',
    description:
      'Publishes a hosted form at a secret public URL. Each valid submission starts the workflow with the submitted fields.',
    inputs: [],
    outputs: [pOut('out_submission', 'Submission', 'object')],
    default_config: {
      title: 'Contact us',
      description: '',
      fields: [
        { key: 'name', label: 'Name', type: 'text', required: true },
        { key: 'email', label: 'Email', type: 'email', required: true },
      ],
      submit_label: 'Submit',
      success_message: 'Thank you! Your response has been received.',
    },
    icon: 'form',
    tags: ['trigger', 'form', 'public', 'submission', 'input'],
    is_trigger: true,
    ports_in: [],
    ports_out: ['main'],
    id_prefix: 'form_trigger',
    ai_guidance:
      'Output: {{trigger.submission.<field_key>}} for each configured field, plus {{trigger.submitted_at}}.',
    ui_fields: [
      { key: 'title', label: 'Form title', widget: 'text', required: true },
      { key: 'description', label: 'Description', widget: 'textarea' },
      { key: 'fields', label: 'Fields', widget: 'form_fields', required: true },
      { key: 'submit_label', label: 'Submit button label', widget: 'text' },
      { key: 'success_message', label: 'Success message', widget: 'textarea' },
    ],
    output_schema: {
      type: 'object',
      properties: {
        submission: { type: 'object' },
        submitted_at: { type: 'string' },
        form_id: { type: 'string' },
      },
    },
  }),

  // ---------------- Data Operations ----------------
  makeNode({
    operation_id: 'core.set',
    node_type: 'set_variable',
    aliases: ['set', 'edit_fields', 'set_fields', 'assign'],
    label: 'Set',
    category: 'data_operations',
    description: 'Creates or overwrites named fields using literals or references to upstream data.',
    inputs: [pIn('in_data', 'Input', 'object')],
    outputs: [pOut('out_data', 'Fields', 'object')],
    default_config: { fields: [], keep_input: false },
    icon: 'pencil',
    tags: ['data', 'set', 'variable', 'fields', 'assign'],
    id_prefix: 'set',
    ui_fields: [
      { key: 'fields', label: 'Fields', widget: 'set_fields', supports_expressions: true },
      { key: 'keep_input', label: 'Include upstream data', widget: 'boolean' },
    ],
    output_schema: { type: 'object', description: 'Object containing the configured fields.' },
  }),

  makeNode({
    operation_id: 'core.filter',
    node_type: 'filter',
    aliases: ['data_filter'],
    label: 'Filter',
    category: 'data_operations',
    description: 'Keeps the items of an array that match structured rules.',
    inputs: [pIn('in_items', 'Item List', 'array', 'Input array to filter')],
    outputs: [pOut('out_passed', 'Passed Items', 'array', 'Items matching filter criteria')],
    default_config: {
      items: '',
      conditions: { combinator: 'all', rules: [{ left: '{{item.status}}', operator: 'eq', right: '' }] },
    },
    icon: 'filter',
    tags: ['data', 'filter', 'predicate', 'clean'],
    id_prefix: 'filter',
    ui_fields: [
      {
        key: 'items',
        label: 'Items (array)',
        widget: 'expression',
        required: true,
        supports_expressions: true,
        placeholder: '{{nodes.http_1.output.body.items}}',
      },
      {
        key: 'conditions',
        label: 'Keep items where',
        widget: 'conditions',
        supports_expressions: true,
        help: 'Use {{item.<field>}} to reference the current item.',
      },
    ],
    output_schema: {
      type: 'object',
      properties: { items: { type: 'array' }, kept: { type: 'integer' }, dropped: { type: 'integer' } },
    },
  }),

  makeNode({
    operation_id: 'core.transform',
    node_type: 'data_transform',
    aliases: ['transform', 'mapper', 'map_fields'],
    label: 'Transform',
    category: 'data_operations',
    description: 'Builds a new object by mapping target fields to upstream values. Declarative, no code.',
    inputs: [pIn('in_raw_data', 'Raw Data', 'object', 'Input structure to transform')],
    outputs: [pOut('out_transformed', 'Transformed Data', 'object', 'Restructured output')],
    default_config: { mappings: {} },
    icon: 'shuffle',
    tags: ['data', 'transform', 'mapping', 'json', 'format'],
    id_prefix: 'transform',
    ui_fields: [
      {
        key: 'mappings',
        label: 'Mappings (target path → value)',
        widget: 'keyvalue_json',
        supports_expressions: true,
        help: 'Values may be JSON (objects, arrays, numbers) or references. A value that is exactly one {{reference}} keeps its original type.',
      },
    ],
    output_schema: { type: 'object' },
  }),

  makeNode({
    operation_id: 'core.array',
    node_type: 'array_ops',
    label: 'Array',
    category: 'data_operations',
    description:
      'Sort, limit, de-duplicate, pluck a field, sum/average/min/max/count, flatten, chunk or reverse an array.',
    inputs: [pIn('in_items', 'Items')],
    outputs: [pOut('out_result', 'Result')],
    default_config: { items: '', operation: 'count' },
    icon: 'list',
    tags: ['data', 'array', 'list', 'sort', 'aggregate', 'sum', 'unique'],
    id_prefix: 'array',
    ai_guidance: "Read the value with {{nodes.<id>.output.result}}; 'field' is a dot path inside each item.",
    ui_fields: [
      {
        key: 'items',
        label: 'Items (array)',
        widget: 'expression',
        required: true,
        supports_expressions: true,
        placeholder: '{{nodes.http_1.output.body.items}}',
      },
      {
        key: 'operation',
        label: 'Operation',
        widget: 'select',
        options: ['sort', 'limit', 'unique', 'pluck', 'sum', 'avg', 'min', 'max', 'count', 'flatten', 'chunk', 'reverse'],
      },
      {
        key: 'field',
        label: 'Field (dot path)',
        widget: 'text',
        placeholder: 'price',
        show_if: { operation: ['sort', 'unique', 'pluck', 'sum', 'avg', 'min', 'max'] },
      },
      { key: 'order', label: 'Order', widget: 'select', options: ['asc', 'desc'], show_if: { operation: ['sort'] } },
      { key: 'limit', label: 'Limit', widget: 'number', show_if: { operation: ['limit'] } },
      { key: 'size', label: 'Chunk size', widget: 'number', show_if: { operation: ['chunk'] } },
    ],
    output_schema: { type: 'object', properties: { result: {}, count: { type: 'integer' } } },
  }),

  // ---------------- Logic / Flow Control ----------------
  makeNode({
    operation_id: 'core.if',
    node_type: 'condition',
    aliases: ['if', 'if_else', 'decision', 'branch', 'conditional'],
    label: 'If',
    category: 'logic_flow',
    description: "Evaluates structured rules and routes execution to the 'true' or 'false' branch.",
    inputs: [pIn('in_val', 'Evaluation Input', 'any', 'Value or object evaluated in condition')],
    outputs: [
      pOut('out_true', 'True (Yes)', 'any', 'Fires when condition evaluates to true'),
      pOut('out_false', 'False (No)', 'any', 'Fires when condition evaluates to false'),
    ],
    default_config: { conditions: { combinator: 'all', rules: [{ left: '', operator: 'eq', right: '' }] } },
    icon: 'git-branch',
    tags: ['logic', 'condition', 'branch', 'if', 'decision'],
    ports_out: ['true', 'false'],
    id_prefix: 'if',
    ui_fields: [{ key: 'conditions', label: 'Conditions', widget: 'conditions', supports_expressions: true }],
    output_schema: { description: 'Passes the upstream data through unchanged and selects the branch.' },
  }),

  makeNode({
    operation_id: 'core.switch',
    node_type: 'switch_router',
    label: 'Switch',
    category: 'logic_flow',
    description:
      "Routes to one output per matching case, or to 'default' when no case matches. Passes upstream data through unchanged.",
    inputs: [pIn('in_val', 'Input')],
    outputs: [pOut('out_case', 'Case outputs')],
    default_config: {
      mode: 'first',
      cases: [
        {
          key: 'case_1',
          label: 'Case 1',
          conditions: { combinator: 'all', rules: [{ left: '{{input.status}}', operator: 'eq', right: 'paid' }] },
        },
      ],
    },
    icon: 'route',
    tags: ['logic', 'switch', 'router', 'branch', 'case'],
    ports_out: ['default'],
    dynamic_ports: {
      direction: 'out',
      source: 'list',
      config_key: 'cases',
      key_field: 'key',
      fixed: ['default'],
      min_count: 1,
      max_count: 10,
    },
    id_prefix: 'switch',
    ai_guidance:
      "Output ports are the case keys plus 'default'; connect edges with source_port set to a case key or 'default'.",
    ui_fields: [
      {
        key: 'cases',
        label: 'Cases',
        widget: 'switch_cases',
        required: true,
        supports_expressions: true,
        help: "Each case becomes an output port. Unmatched data goes to 'default'.",
      },
      { key: 'mode', label: 'Routing', widget: 'select', options: ['first', 'all'] },
    ],
    output_schema: { description: 'Passes upstream data through unchanged.' },
  }),

  makeNode({
    operation_id: 'core.merge',
    node_type: 'merge_inputs',
    label: 'Merge',
    category: 'logic_flow',
    description:
      'Combines the outputs of several branches into one object. Runs once after every connected branch has finished or been skipped.',
    inputs: [pIn('input_1', 'Input 1'), pIn('input_2', 'Input 2')],
    outputs: [pOut('out_merged', 'Merged')],
    default_config: { inputs: 2, mode: 'by_input', require: 'all' },
    icon: 'merge',
    tags: ['data', 'merge', 'combine', 'join', 'branches'],
    ports_in: ['input_1', 'input_2'],
    dynamic_ports: {
      direction: 'in',
      source: 'count',
      config_key: 'inputs',
      prefix: 'input_',
      fixed: [],
      min_count: 2,
      max_count: 5,
    },
    id_prefix: 'merge',
    ui_fields: [
      { key: 'inputs', label: 'Number of inputs', widget: 'number' },
      { key: 'mode', label: 'Combine as', widget: 'select', options: ['by_input', 'append', 'merge_objects'] },
      {
        key: 'require',
        label: 'Inputs required',
        widget: 'select',
        options: ['all', 'any'],
        help: "'any' is needed when the inputs come from alternative branches (If/Switch).",
      },
    ],
    output_schema: { description: 'by_input: {input_1, input_2, ...}; append: {items, count}; merge_objects: object.' },
  }),

  makeNode({
    operation_id: 'core.loop',
    node_type: 'loop_items',
    label: 'Loop',
    category: 'logic_flow',
    description:
      "Runs the nodes connected to the 'item' output once for every element of an array ({{item}} and {{loop.index}}), collects results, then continues on 'done'.",
    inputs: [pIn('in_items', 'Items')],
    outputs: [pOut('item', 'Each item'), pOut('done', 'Done')],
    default_config: { items: '', max_items: 100, on_item_error: 'stop', timeout_seconds: 300 },
    icon: 'repeat',
    tags: ['logic', 'loop', 'iterate', 'for each', 'items', 'batch'],
    ports_out: ['item', 'done'],
    id_prefix: 'loop',
    ui_fields: [
      {
        key: 'items',
        label: 'Items (array)',
        widget: 'expression',
        required: true,
        supports_expressions: true,
        placeholder: '{{trigger.records}}',
      },
      { key: 'max_items', label: 'Maximum items', widget: 'number' },
      { key: 'on_item_error', label: 'When an item fails', widget: 'select', options: ['stop', 'continue'] },
      { key: 'timeout_seconds', label: 'Loop timeout (seconds)', widget: 'number' },
    ],
    output_schema: {
      type: 'object',
      properties: {
        results: { type: 'array' },
        count: { type: 'integer' },
        succeeded: { type: 'integer' },
        failed: { type: 'integer' },
        errors: { type: 'array' },
        items: { type: 'array' },
      },
    },
  }),

  makeNode({
    operation_id: 'core.wait',
    node_type: 'wait',
    aliases: ['delay', 'wait_node', 'sleep'],
    label: 'Wait',
    category: 'logic_flow',
    description:
      'Pauses the run for a duration (seconds, minutes, hours or days) or until a date/time, then continues with its input unchanged.',
    inputs: [pIn('in_main', 'Input')],
    outputs: [pOut('out_main', 'Output')],
    default_config: { mode: 'duration', amount: 5, unit: 'seconds', timezone: 'UTC' },
    icon: 'timer',
    tags: ['logic', 'wait', 'delay', 'pause', 'sleep', 'schedule', 'timer'],
    id_prefix: 'wait',
    default_timeout_seconds: 120,
    ui_fields: [
      {
        key: 'mode',
        label: 'Wait',
        widget: 'select',
        options: ['duration', 'until'],
        help: 'duration: wait for an amount of time. until: wait until a date/time.',
      },
      {
        key: 'amount',
        label: 'Amount',
        widget: 'expression',
        supports_expressions: true,
        placeholder: '5',
        show_if: { mode: ['duration'] },
      },
      {
        key: 'unit',
        label: 'Unit',
        widget: 'select',
        options: ['seconds', 'minutes', 'hours', 'days'],
        show_if: { mode: ['duration'] },
      },
      {
        key: 'until',
        label: 'Until (date/time)',
        widget: 'expression',
        supports_expressions: true,
        placeholder: '2026-12-01T09:00:00',
        show_if: { mode: ['until'] },
        help: 'ISO-8601 date/time, or a {{reference}} to one.',
      },
      {
        key: 'timezone',
        label: 'Time zone',
        widget: 'text',
        placeholder: 'UTC',
        show_if: { mode: ['until'] },
      },
    ],
    output_schema: { description: 'Passes the upstream data through unchanged.' },
  }),

  makeNode({
    operation_id: 'core.code',
    node_type: 'code',
    aliases: ['python_code', 'code_node', 'js_code'],
    label: 'Code',
    category: 'logic_flow',
    description:
      'Runs custom transformation code (JavaScript or simple Python-style return expressions) in an isolated runtime. Access input, nodes, trigger, and execution.',
    inputs: [pIn('in_main', 'Input')],
    outputs: [pOut('out_main', 'Output')],
    default_config: {
      language: 'javascript',
      timeout_seconds: 30,
      code:
        '// Available: input (previous node output), nodes["<node_id>"], trigger, execution\n' +
        '// Return the output of this node (object, array, string, number, boolean or null).\n' +
        'const data = input || {};\n' +
        'return { received: data };\n',
    },
    icon: 'code',
    tags: ['code', 'javascript', 'python', 'script', 'function', 'custom', 'transform'],
    id_prefix: 'code',
    default_timeout_seconds: 240,
    ui_fields: [
      {
        key: 'code',
        label: 'Code',
        widget: 'code',
        required: true,
        help: 'Variables: input, nodes["<id>"], trigger, execution (and item, loop inside a loop). Return the node output.',
      },
      { key: 'timeout_seconds', label: 'Timeout (seconds)', widget: 'number' },
    ],
    output_schema: { description: 'Whatever the code returns (JSON-compatible).' },
  }),

  makeNode({
    operation_id: 'core.end',
    node_type: 'end',
    aliases: ['finish', 'stop', 'terminate', 'output', 'end_node'],
    label: 'End',
    category: 'logic_flow',
    description: "Terminates a path and sets the workflow's final output.",
    inputs: [pIn('in_data', 'Final Data', 'any')],
    outputs: [],
    default_config: { output: null },
    icon: 'flag',
    tags: ['logic', 'end', 'terminate', 'output'],
    ports_out: [],
    id_prefix: 'end',
    ui_fields: [
      {
        key: 'output',
        label: 'Final output',
        widget: 'json_template',
        supports_expressions: true,
        help: "Leave empty to return the upstream node's output. JSON with {{references}} keeps exact types.",
      },
    ],
    output_schema: { description: 'The final workflow output.' },
  }),

  // ---------------- AI ----------------
  makeNode({
    operation_id: 'ai.generate',
    node_type: 'ai_generate',
    label: 'AI Generate',
    category: 'ai',
    description:
      'Single bounded Gemini call with system instructions, few-shot examples, Google Search / URL grounding, Thinking depth control, and optional JSON Schema output.',
    inputs: [pIn('in_data', 'Input')],
    outputs: [pOut('out_result', 'Result')],
    default_config: {
      model: {
        provider: 'gemini',
        model: 'gemini-4-hydrogen',
        thinking_level: 'LOW',
        max_output_tokens: 2048,
        timeout_seconds: 60,
        seed: null,
      },
      prompt_source: 'define',
      system_prompt: '',
      prompt: '',
      messages: [],
      inputs: {},
      grounding: { google_search: false, url_context: false },
      output_format: 'text',
      output_schema: null,
      max_repair_attempts: 1,
      max_retries: 2,
    },
    icon: 'sparkles',
    tags: ['ai', 'llm', 'generate', 'summarize', 'classify', 'extract', 'gemini', 'chain', 'search'],
    id_prefix: 'ai_generate',
    default_timeout_seconds: 300,
    ai_guidance:
      "Use for a single LLM step. `prompt` may contain {{...}} references; set `grounding.google_search: true` for live web info, or `output_format: 'json'` + `output_schema` for structured JSON. Read outputs via {{nodes.<id>.output.result}}.",
    ui_fields: [
      { key: 'model', label: 'Chat Model', widget: 'model_select', required: true, help: MODEL_HELP },
      { key: 'system_prompt', label: 'System Message', widget: 'textarea', supports_expressions: true },
      {
        key: 'prompt',
        label: 'Prompt (User Message)',
        widget: 'textarea',
        required: true,
        supports_expressions: true,
        placeholder: 'Summarise this message: {{trigger.message}}',
      },
      {
        key: 'inputs',
        label: 'Mapped inputs',
        widget: 'keyvalue_json',
        supports_expressions: true,
        help: 'Sent to the model as structured JSON context after the prompt.',
      },
      { key: 'output_format', label: 'Output Format', widget: 'select', options: ['text', 'json'] },
      {
        key: 'output_schema',
        label: 'Output schema (JSON Schema)',
        widget: 'json_schema',
        show_if: { output_format: ['json'] },
      },
      {
        key: 'max_repair_attempts',
        label: 'Auto-fix JSON attempts',
        widget: 'number',
        show_if: { output_format: ['json'] },
      },
      { key: 'max_retries', label: 'Retries on provider errors', widget: 'number' },
    ],
    output_schema: {
      type: 'object',
      properties: {
        result: { description: 'Text, or the schema-validated JSON object' },
        provider: { type: 'string' },
        model: { type: 'string' },
        grounding_sources: { type: 'array' },
        usage: { type: 'object' },
        finish_reason: {},
      },
    },
  }),

  makeNode({
    operation_id: 'ai.agent',
    node_type: 'ai_agent',
    label: 'AI Agent',
    category: 'ai',
    description:
      'Autonomous AI agent with Gemini models, external app connectors, Google Search, and optional conversation memory.',
    inputs: [pIn('in_data', 'Input')],
    outputs: [pOut('out_result', 'Result')],
    default_config: {
      agent_type: 'tools_agent',
      prompt_source: 'define',
      model: {
        provider: 'gemini',
        model: 'gemini-4-hydrogen',
        thinking_level: 'MEDIUM',
        max_output_tokens: 4096,
        timeout_seconds: 90,
        seed: null,
      },
      fallback_model: {
        provider: 'gemini',
        model: 'gemini-3.5-flash-lite',
        thinking_level: 'LOW',
        max_output_tokens: 2048,
      },
      instructions: 'You are a capable autonomous AI assistant. Use your connected tools accurately and verify results before answering.',
      task: '{{trigger.message}}',
      inputs: {},
      memory: {
        mode: 'none',
        session_key: '{{trigger.session_id}}',
        window_size: 10,
      },
      tools: [],
      composio_tools: [],
      composio_credential_id: null,
      custom_http_tools: [],
      grounding: { google_search: false, url_context: false },
      require_output_parser: false,
      output_schema: null,
      options: {
        tool_choice: 'auto',
        return_intermediate_steps: true,
        require_approval_for_side_effects: false,
        passthrough_binary: false,
      },
      limits: {
        max_iterations: 8,
        max_tool_calls: 15,
        tool_timeout_seconds: 15,
        timeout_seconds: 180,
        max_repair_attempts: 1,
      },
    },
    icon: 'bot',
    tags: ['ai', 'agent', 'llm', 'tools', 'connector', 'memory', 'reasoning', 'gemini'],
    id_prefix: 'agent',
    default_timeout_seconds: 600,
    ai_guidance:
      'Use when the task needs multi-step reasoning, memory, web search, or tools (built-in or Connector external apps like Gmail/Slack/GitHub/Notion). Put system persona in `instructions`, user request in `task`, built-in tools in `tools`, and Connector action slugs in `composio_tools`.',
    ui_fields: [
      { key: 'model', label: 'Primary Chat Model', widget: 'model_select', required: true, help: MODEL_HELP },
      { key: 'fallback_model', label: 'Fallback Chat Model (optional)', widget: 'model_select' },
      {
        key: 'instructions',
        label: 'System Message (Agent Persona & Rules)',
        widget: 'textarea',
        required: true,
        supports_expressions: true,
      },
      {
        key: 'task',
        label: 'Prompt (User Message)',
        widget: 'textarea',
        supports_expressions: true,
        placeholder: '{{trigger.message}}',
      },
      { key: 'inputs', label: 'Mapped inputs', widget: 'keyvalue_json', supports_expressions: true },
      { key: 'tools', label: 'Built-in tools', widget: 'tool_select' },
      { key: 'output_schema', label: 'Structured Output Schema (optional)', widget: 'json_schema' },
      { key: 'limits.max_iterations', label: 'Max iterations', widget: 'number' },
      { key: 'limits.max_tool_calls', label: 'Max tool calls', widget: 'number' },
      { key: 'limits.tool_timeout_seconds', label: 'Per-tool timeout (s)', widget: 'number' },
      { key: 'limits.timeout_seconds', label: 'Overall agent timeout (s)', widget: 'number' },
    ],
    output_schema: {
      type: 'object',
      properties: {
        result: { description: 'Final answer: text, or the schema-validated JSON object' },
        provider: { type: 'string' },
        model: { type: 'string' },
        fallback_used: { type: 'boolean' },
        fallback_reason: {},
        iterations: { type: 'integer' },
        tool_calls: { type: 'array' },
        intermediate_steps: { type: 'array' },
        grounding_sources: { type: 'array' },
        memory_turns: { type: 'integer' },
        usage: { type: 'object' },
      },
    },
  }),

  // ---------------- Integrations (Composio) ----------------
  makeNode({
    operation_id: 'composio.action',
    node_type: 'composio_action',
    aliases: ['composio', 'connector', 'app_action', 'external_app'],
    label: 'Connector',
    category: 'integrations',
    description:
      'Connect and run actions across external apps (Gmail, Slack, GitHub, Notion, Google Calendar, Sheets, Linear, Jira, HubSpot, Discord, Airtable, and more).',
    inputs: [pIn('in_data', 'Input')],
    outputs: [pOut('out_result', 'Action Result')],
    default_config: {
      toolkit: 'gmail',
      action: 'GMAIL_SEND_EMAIL',
      credential_id: null,
      connected_account_id: null,
      arguments: {},
    },
    icon: 'blocks',
    tags: ['connector', 'integrations', 'gmail', 'slack', 'github', 'notion', 'calendar', 'sheets', 'linear', 'jira', 'hubspot', 'app'],
    id_prefix: 'connector',
    credentials: ['composio_api_key'],
    side_effects: true,
    idempotent: false,
    default_timeout_seconds: 120,
    ai_guidance:
      'Runs an external SaaS app action via Connector. Set `toolkit` (e.g. "gmail", "slack", "github", "notion"), `action` (e.g. "GMAIL_SEND_EMAIL", "SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL"), and `arguments` with {{expressions}}.',
    ui_fields: [
      { key: 'toolkit', label: 'Application (Toolkit)', widget: 'text', required: true, placeholder: 'gmail' },
      { key: 'action', label: 'Action Slug', widget: 'text', required: true, placeholder: 'GMAIL_SEND_EMAIL' },
      { key: 'arguments', label: 'Action Parameters', widget: 'keyvalue_json', supports_expressions: true },
    ],
    output_schema: {
      type: 'object',
      properties: {
        toolkit: { type: 'string' },
        action: { type: 'string' },
        data: {},
        elapsed_ms: { type: 'number' },
      },
    },
  }),

  // ---------------- Human in the Loop ----------------
  makeNode({
    operation_id: 'hitl.approval',
    node_type: 'approval',
    aliases: ['human_approval', 'approval_request', 'manual_approval'],
    label: 'Approval',
    category: 'human_in_the_loop',
    description:
      "Pauses the run and asks a person to approve or reject. The same run then continues on the 'approved' or 'rejected' output.",
    inputs: [pIn('in_main', 'Input')],
    outputs: [pOut('out_approved', 'Approved'), pOut('out_rejected', 'Rejected')],
    default_config: {
      title: 'Please review',
      description: '',
      review_data: '{{input}}',
      on_reject: 'branch',
    },
    icon: 'user-check',
    tags: ['human', 'approval', 'review', 'sign-off', 'pause', 'manual'],
    ports_in: ['main'],
    ports_out: ['approved', 'rejected'],
    id_prefix: 'approval',
    ai_guidance:
      "Pauses for a human decision. Connect output 'approved' to the next steps and 'rejected' to an alternative path.",
    ui_fields: [
      { key: 'title', label: 'Approval title', widget: 'text', required: true },
      {
        key: 'description',
        label: 'Description',
        widget: 'textarea',
        supports_expressions: true,
        help: 'Explain what to check. Expressions are resolved when the run pauses.',
      },
      {
        key: 'review_data',
        label: 'Data to review',
        widget: 'json_template',
        supports_expressions: true,
        help: 'Shown to the reviewer, e.g. {{input}} or {"amount": "{{input.amount}}"}.',
      },
      {
        key: 'on_reject',
        label: 'When rejected',
        widget: 'select',
        options: ['branch', 'fail'],
        help: "branch: continue on the 'rejected' output. fail: stop the run as failed.",
      },
    ],
    output_schema: {
      type: 'object',
      properties: {
        decision: { type: 'string', enum: ['approved', 'rejected'] },
        approved: { type: 'boolean' },
        comment: { type: ['string', 'null'] },
        decided_by: { type: 'string' },
        decided_at: { type: 'string' },
        title: { type: 'string' },
        data: {},
      },
    },
  }),

  // ---------------- Tools & Utilities ----------------
  makeNode({
    operation_id: 'http.request',
    node_type: 'api_call',
    aliases: ['http_request', 'http', 'api', 'rest_api', 'api_request'],
    label: 'HTTP Request',
    category: 'tools_utilities',
    description: 'Makes an HTTP request (GET, POST, PUT, PATCH, DELETE) to an external endpoint.',
    inputs: [pIn('in_params', 'Request Parameters', 'object', 'Query params, body payload')],
    outputs: [
      pOut('out_response', 'Response Data', 'object', 'Response body'),
      pOut('out_status_code', 'Status Code', 'number', 'HTTP response status code'),
    ],
    default_config: { method: 'GET', url: 'https://', timeout_seconds: 30, body_type: 'none', auth: { type: 'none' } },
    icon: 'globe',
    tags: ['tools', 'api', 'rest', 'http', 'fetch'],
    id_prefix: 'http',
    credentials: ['http_bearer', 'http_basic', 'http_header'],
    side_effects: true,
    idempotent: false,
    default_timeout_seconds: 120,
    ui_fields: [
      { key: 'method', label: 'Method', widget: 'select', options: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] },
      {
        key: 'url',
        label: 'URL',
        widget: 'expression',
        required: true,
        supports_expressions: true,
        placeholder: 'https://api.example.com/items',
      },
      { key: 'query', label: 'Query parameters', widget: 'keyvalue', supports_expressions: true },
      { key: 'headers', label: 'Headers', widget: 'keyvalue', supports_expressions: true },
      { key: 'body_type', label: 'Body type', widget: 'select', options: ['none', 'json', 'form', 'raw'] },
      {
        key: 'body',
        label: 'Body',
        widget: 'json_template',
        supports_expressions: true,
        show_if: { body_type: ['json', 'form', 'raw'] },
      },
      { key: 'auth.type', label: 'Authentication', widget: 'select', options: ['none', 'bearer', 'basic', 'header'] },
      {
        key: 'auth.credential_id',
        label: 'Credential',
        widget: 'credential',
        show_if: { 'auth.type': ['bearer', 'basic', 'header'] },
      },
      { key: 'timeout_seconds', label: 'Timeout (seconds)', widget: 'number' },
      { key: 'response_format', label: 'Response format', widget: 'select', options: ['auto', 'json', 'text'] },
      { key: 'ignore_http_errors', label: 'Treat non-2xx as success', widget: 'boolean' },
      { key: 'follow_redirects', label: 'Follow redirects', widget: 'boolean' },
    ],
    output_schema: {
      type: 'object',
      properties: {
        status_code: { type: 'integer' },
        headers: { type: 'object' },
        body: {},
        url: { type: 'string' },
        elapsed_ms: { type: 'number' },
      },
    },
  }),
];

const INTEGRATION_REASON = 'Use the executable Connector (composio.action) node instead.';
const TRIGGER_REPLACEMENT = 'Replace it with a Click, Chat, Webhook or Form trigger.';

export const LEGACY_NODE_TYPES: LegacyNodeType[] = [
  { node_type: 'schedule_trigger', label: 'Schedule Trigger (legacy)', category: 'triggers', description: 'Fires periodically based on a cron expression or interval.', reason: 'Scheduled triggers are no longer supported.', replacement: TRIGGER_REPLACEMENT },
  { node_type: 'core.schedule_trigger', label: 'Schedule Trigger (removed)', category: 'triggers', description: 'Started the workflow on a recurring schedule.', reason: 'Scheduled triggers are no longer supported.', replacement: TRIGGER_REPLACEMENT },
  { node_type: 'email_trigger', label: 'Inbound Email Trigger', category: 'triggers', description: 'Listens for incoming emails matching filters.', reason: INTEGRATION_REASON, replacement: 'Use a Webhook Trigger or Form Trigger for now.' },
  { node_type: 'webhook_output', label: 'HTTP / Webhook Response', category: 'triggers', description: 'Returns an HTTP response to the caller.', reason: 'Synchronous webhook responses are not supported.', replacement: 'To call another system use HTTP Request; to finish a path use End.' },
  { node_type: 'email_output', label: 'Send Email', category: 'triggers', description: 'Composes and sends an email.', reason: INTEGRATION_REASON, replacement: 'Use Connector (Gmail -> Send Email).' },
  { node_type: 'notification_output', label: 'Push Notification / Alert', category: 'triggers', description: 'Broadcasts alerts to Slack, Discord or SMS.', reason: INTEGRATION_REASON, replacement: 'Use Connector (Slack / Discord) or HTTP Request.' },
  { node_type: 'llm_agent', label: 'AI Agent / LLM Reasoning (legacy)', category: 'ai', description: 'Generative reasoning and instruction following.', reason: 'The legacy design-only AI node never executed.', replacement: 'Replace it with AI Agent (ai.agent) or AI Generate (ai.generate).' },
  { node_type: 'text_classifier', label: 'Intent & Category Classifier (legacy)', category: 'ai', description: 'Categorizes text into predefined classes.', reason: 'The legacy design-only AI node never executed.', replacement: 'Replace it with AI Generate (ai.generate) and an output schema.' },
  { node_type: 'entity_extractor', label: 'Entity & Data Extractor (legacy)', category: 'ai', description: 'Extracts structured entities from text.', reason: 'The legacy design-only AI node never executed.', replacement: 'Replace it with AI Generate (ai.generate) and a structured output schema.' },
  { node_type: 'summarizer', label: 'Document & Text Summarizer (legacy)', category: 'ai', description: 'Summarizes long text.', reason: 'The legacy design-only AI node never executed.', replacement: 'Replace it with AI Generate (ai.generate).' },
  { node_type: 'database_query', label: 'Database Query (Read)', category: 'tools_utilities', description: 'Queries database tables.', reason: 'No database connector exists.', replacement: "Query your database's HTTP API with HTTP Request." },
  { node_type: 'database_update', label: 'Database Write / Mutate', category: 'tools_utilities', description: 'Writes records to a database.', reason: 'No database connector exists.', replacement: "Call your database's HTTP API with HTTP Request." },
  { node_type: 'file_operation', label: 'File & Document Storage', category: 'tools_utilities', description: 'Reads or writes files.', reason: 'Use Google Drive Connector or HTTP Request.', replacement: 'Use Connector (Google Drive).' },
  { node_type: 'tool_integration', label: 'External Service Tool', category: 'tools_utilities', description: 'Invokes third-party SaaS actions.', reason: INTEGRATION_REASON, replacement: 'Use Connector (composio.action).' },
  { node_type: 'switch', label: 'Multi-Way Switch / Router (legacy)', category: 'logic_flow', description: 'Routes execution to one of several paths.', reason: 'The legacy design-only switch never executed.', replacement: 'Replace it with the executable Switch (core.switch).' },
  { node_type: 'loop', label: 'Loop / For-Each Iterator (legacy)', category: 'logic_flow', description: 'Iterates over an array of items.', reason: 'The legacy design-only loop never executed.', replacement: 'Replace it with the executable Loop (core.loop).' },
  { node_type: 'error_handler', label: 'Error / Exception Handler', category: 'logic_flow', description: 'Catches failures in upstream nodes.', reason: 'Error routes are not supported.', replacement: "Set the failing node's 'On error' setting to 'Continue'." },
  { node_type: 'code_execution', label: 'Custom Script Execution', category: 'data_operations', description: 'Runs a custom script.', reason: 'The legacy design-only script node never executed.', replacement: 'Replace it with the Code node (core.code).' },
  { node_type: 'vector_search', label: 'Vector Semantic Search', category: 'integrations', description: 'Vector similarity search.', reason: 'No vector store exists.', replacement: null },
  { node_type: 'knowledge_retrieval', label: 'Knowledge Base Lookup', category: 'integrations', description: 'Looks up knowledge bases.', reason: 'No knowledge store exists.', replacement: "Query your knowledge base's HTTP API with HTTP Request." },
  { node_type: 'merge', label: 'Merge (legacy)', category: 'data_operations', description: 'Combines data from several branches.', reason: 'The legacy design-only merge never executed.', replacement: 'Replace it with the executable Merge (core.merge).' },
  { node_type: 'wait', label: 'Wait (legacy)', category: 'logic_flow', description: 'Pauses execution for a duration or event.', reason: 'The legacy design-only wait never executed.', replacement: 'Replace it with the executable Wait (core.wait).' },
  { node_type: 'parallel_branch', label: 'Parallel Branch', category: 'logic_flow', description: 'Runs branches concurrently.', reason: 'The engine executes branches sequentially.', replacement: 'Connect several nodes to the same output; they run sequentially.' },
  { node_type: 'join', label: 'Join', category: 'logic_flow', description: 'Waits for parallel branches.', reason: 'The engine executes branches sequentially.', replacement: 'Use the executable Merge (core.merge) to combine branch outputs.' },
];

export function resolveNodeDefinition(operation?: string | null, nodeType?: string | null): NodeDefinition | null {
  const candidates = [operation, nodeType].filter(Boolean).map((s) => String(s).trim().toLowerCase());
  for (const c of candidates) {
    const exact = EXECUTABLE_NODES.find(
      (n) =>
        n.operation_id.toLowerCase() === c ||
        n.node_type.toLowerCase() === c ||
        n.aliases.some((a) => a.toLowerCase() === c),
    );
    if (exact) return exact;
  }
  return null;
}

export function findLegacyNode(operation?: string | null, nodeType?: string | null): LegacyNodeType | null {
  const candidates = [operation, nodeType]
    .filter(Boolean)
    .map((s) => {
      const lower = String(s).trim().toLowerCase();
      return lower.startsWith('unsupported:') ? lower.slice('unsupported:'.length) : lower;
    });
  for (const c of candidates) {
    const found = LEGACY_NODE_TYPES.find((l) => l.node_type.toLowerCase() === c);
    if (found) return found;
  }
  return null;
}

export function hasPlatformGeminiKey(): boolean {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key) return false;
  const lower = key.toLowerCase();
  return !lower.startsWith('your_') && !lower.includes('placeholder') && !lower.includes('my_gemini_api_key');
}

export { GEMINI_ACTIVE_MODELS as GEMINI_MODELS, resolveActiveGeminiModel as resolveGeminiModelId } from './gemini';

import { GEMINI_ACTIVE_MODELS } from './gemini';

export function getAIProviders(): AIProviderInfo[] {
  return [
    {
      id: 'gemini',
      label: 'Google Gemini',
      credential_type: 'gemini_api_key',
      docs_url: 'https://aistudio.google.com/apikey',
      platform_key_available: hasPlatformGeminiKey(),
      models: GEMINI_ACTIVE_MODELS,
    },
  ];
}

export const AI_TOOLS: AgentToolInfo[] = [
  {
    id: 'calculator',
    name: 'calculator',
    description: 'Evaluate an arithmetic expression exactly instead of computing mentally.',
    provider: 'builtin',
    permission: 'read_only',
    side_effects: false,
    timeout_seconds: 5,
    tags: ['math'],
  },
  {
    id: 'datetime',
    name: 'datetime',
    description: 'Current date/time, parse/format ISO dates, add durations, or compute date differences.',
    provider: 'builtin',
    permission: 'read_only',
    side_effects: false,
    timeout_seconds: 5,
    tags: ['date'],
  },
  {
    id: 'json_tools',
    name: 'json_tools',
    description: 'Parse JSON text or read a value by dot path.',
    provider: 'builtin',
    permission: 'read_only',
    side_effects: false,
    timeout_seconds: 5,
    tags: ['json', 'data'],
  },
  {
    id: 'text_tools',
    name: 'text_tools',
    description: 'Deterministic text operations: length, word count, case changes, trim, replace, split, truncate.',
    provider: 'builtin',
    permission: 'read_only',
    side_effects: false,
    timeout_seconds: 5,
    tags: ['text'],
  },
  {
    id: 'data_aggregate',
    name: 'data_aggregate',
    description: 'Aggregate a list of records: sum, avg, min, max, count, or group by a field.',
    provider: 'builtin',
    permission: 'read_only',
    side_effects: false,
    timeout_seconds: 5,
    tags: ['data', 'math'],
  },
  {
    id: 'http_get',
    name: 'http_get',
    description: 'Fetch a public URL with a read-only HTTP GET request.',
    provider: 'builtin',
    permission: 'network',
    side_effects: false,
    timeout_seconds: 12,
    tags: ['http', 'network'],
  },
];

export const CREDENTIAL_TYPE_SPECS: CredentialTypeSpec[] = [
  {
    type: 'http_bearer',
    label: 'HTTP Bearer token',
    fields: ['token'],
    secret_fields: ['token'],
    provider: null,
    testable: false,
  },
  {
    type: 'http_basic',
    label: 'HTTP Basic auth',
    fields: ['username', 'password'],
    secret_fields: ['password'],
    provider: null,
    testable: false,
  },
  {
    type: 'http_header',
    label: 'HTTP header',
    fields: ['name', 'value'],
    secret_fields: ['value'],
    provider: null,
    testable: false,
  },
  {
    type: 'gemini_api_key',
    label: 'Google Gemini API key',
    fields: ['api_key'],
    secret_fields: ['api_key'],
    provider: 'gemini',
    testable: true,
  },
  {
    type: 'composio_api_key',
    label: 'Composio API key',
    fields: ['api_key'],
    secret_fields: ['api_key'],
    provider: 'composio',
    testable: true,
  },
];
