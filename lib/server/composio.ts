/**
 * Real Composio REST API v3/v2 client & curated external application catalog.
 * Allows AI Agent nodes and standalone Composio Action nodes to connect external apps
 * (Gmail, Slack, GitHub, Notion, Google Calendar, Sheets, Linear, Jira, HubSpot, etc.)
 * via OAuth and execute real actions on behalf of the authenticated user.
 */

import { getStore } from './store';

const COMPOSIO_API_BASE = 'https://backend.composio.dev/api';

export interface ComposioActionParam {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object';
  description: string;
  enum?: string[];
  required?: boolean;
  default?: unknown;
}

export interface ComposioActionSpec {
  slug: string;
  toolkit: string;
  name: string;
  description: string;
  side_effects: boolean;
  parameters: {
    type: 'object';
    properties: Record<string, ComposioActionParam>;
    required: string[];
  };
}

export interface ComposioToolkitSpec {
  slug: string;
  name: string;
  category: string;
  description: string;
  auth_schemes: string[];
  color: string;
  logo?: string | null;
  actions: ComposioActionSpec[];
}

export interface ComposioConnection {
  id: string;
  toolkit: string;
  status: 'ACTIVE' | 'INITIATED' | 'EXPIRED' | 'FAILED';
  account_label?: string;
  redirect_url?: string | null;
  created_at: string;
  source: 'composio_live' | 'local';
}

/** Curated external connector apps with live v3 tool slugs & parameter schemas. */
export const CURATED_COMPOSIO_TOOLKITS: ComposioToolkitSpec[] = [
  {
    slug: 'gmail',
    name: 'Gmail',
    category: 'Communication',
    description: 'Send emails, create drafts, search inbox threads, and read messages.',
    auth_schemes: ['OAUTH2'],
    color: '#EA4335',
    actions: [
      {
        slug: 'GMAIL_SEND_EMAIL',
        toolkit: 'gmail',
        name: 'Send Email',
        description: 'Send an email via Gmail to a recipient with subject and body.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            recipient_email: { type: 'string', description: 'Recipient email address (e.g. alex@company.com)' },
            subject: { type: 'string', description: 'Email subject line' },
            body: { type: 'string', description: 'Email body content (plain text or HTML)' },
            cc: { type: 'string', description: 'Optional CC email addresses (comma-separated)' },
          },
          required: ['recipient_email', 'subject', 'body'],
        },
      },
      {
        slug: 'GMAIL_FETCH_EMAILS',
        toolkit: 'gmail',
        name: 'Search & Fetch Emails',
        description: 'Search Gmail messages using Gmail query syntax (e.g. "is:unread from:billing").',
        side_effects: false,
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Gmail search query (e.g. is:unread)' },
            max_results: { type: 'integer', description: 'Maximum emails to return (1-50)', default: 10 },
          },
          required: ['query'],
        },
      },
      {
        slug: 'GMAIL_CREATE_EMAIL_DRAFT',
        toolkit: 'gmail',
        name: 'Create Draft',
        description: 'Create a Gmail draft ready for human review before sending.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            recipient_email: { type: 'string', description: 'Recipient email address' },
            subject: { type: 'string', description: 'Draft subject line' },
            body: { type: 'string', description: 'Draft message body' },
          },
          required: ['recipient_email', 'subject', 'body'],
        },
      },
    ],
  },
  {
    slug: 'slack',
    name: 'Slack',
    category: 'Communication',
    description: 'Post channel messages, reply in threads, list channels, and search workspace history.',
    auth_schemes: ['OAUTH2'],
    color: '#4A154B',
    actions: [
      {
        slug: 'SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL',
        toolkit: 'slack',
        name: 'Send Channel Message',
        description: 'Post a formatted message to a Slack channel or DM.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            channel: { type: 'string', description: 'Slack channel ID or name (e.g. #alerts or C012345)' },
            text: { type: 'string', description: 'Message text (supports Slack mrkdwn)' },
            thread_ts: { type: 'string', description: 'Optional parent thread timestamp to reply in thread' },
          },
          required: ['channel', 'text'],
        },
      },
      {
        slug: 'SLACK_LIST_ALL_SLACK_TEAM_CHANNELS_WITH_VARIOUS_FILTERS',
        toolkit: 'slack',
        name: 'List Channels',
        description: 'List public and private Slack channels in the workspace.',
        side_effects: false,
        parameters: {
          type: 'object',
          properties: {
            limit: { type: 'integer', description: 'Max channels to return', default: 50 },
          },
          required: [],
        },
      },
      {
        slug: 'SLACK_FETCH_CONVERSATION_HISTORY',
        toolkit: 'slack',
        name: 'Fetch Channel Messages',
        description: 'Read recent messages from a Slack channel.',
        side_effects: false,
        parameters: {
          type: 'object',
          properties: {
            channel: { type: 'string', description: 'Channel ID' },
            limit: { type: 'integer', description: 'Number of messages to fetch', default: 20 },
          },
          required: ['channel'],
        },
      },
    ],
  },
  {
    slug: 'github',
    name: 'GitHub',
    category: 'Developer',
    description: 'Create and search issues, inspect pull requests, comment on PRs, and manage repositories.',
    auth_schemes: ['OAUTH2'],
    color: '#24292F',
    actions: [
      {
        slug: 'GITHUB_CREATE_AN_ISSUE',
        toolkit: 'github',
        name: 'Create Issue',
        description: 'Open a new GitHub issue in a repository.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            owner: { type: 'string', description: 'Repository owner or organization' },
            repo: { type: 'string', description: 'Repository name' },
            title: { type: 'string', description: 'Issue title' },
            body: { type: 'string', description: 'Issue markdown body' },
          },
          required: ['owner', 'repo', 'title'],
        },
      },
      {
        slug: 'GITHUB_LIST_REPOSITORY_ISSUES',
        toolkit: 'github',
        name: 'List Repository Issues',
        description: 'List open or closed issues in a GitHub repository.',
        side_effects: false,
        parameters: {
          type: 'object',
          properties: {
            owner: { type: 'string', description: 'Repository owner' },
            repo: { type: 'string', description: 'Repository name' },
            state: { type: 'string', description: 'Filter by state', enum: ['open', 'closed', 'all'] },
          },
          required: ['owner', 'repo'],
        },
      },
      {
        slug: 'GITHUB_CREATE_AN_ISSUE_COMMENT',
        toolkit: 'github',
        name: 'Comment on Issue / PR',
        description: 'Post a comment on an existing GitHub issue or pull request.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            owner: { type: 'string', description: 'Repository owner' },
            repo: { type: 'string', description: 'Repository name' },
            issue_number: { type: 'integer', description: 'Issue or pull request number' },
            body: { type: 'string', description: 'Comment markdown text' },
          },
          required: ['owner', 'repo', 'issue_number', 'body'],
        },
      },
    ],
  },
  {
    slug: 'notion',
    name: 'Notion',
    category: 'Productivity',
    description: 'Search pages, create Notion documents, query databases, and append content blocks.',
    auth_schemes: ['OAUTH2'],
    color: '#111827',
    actions: [
      {
        slug: 'NOTION_SEARCH_NOTION_PAGE',
        toolkit: 'notion',
        name: 'Search Pages & Databases',
        description: 'Search across Notion pages and databases by title or keyword.',
        side_effects: false,
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Search keyword' },
          },
          required: ['query'],
        },
      },
      {
        slug: 'NOTION_CREATE_NOTION_PAGE',
        toolkit: 'notion',
        name: 'Create Page',
        description: 'Create a new page inside a Notion parent page or database.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            parent_id: { type: 'string', description: 'Parent page or database UUID' },
            title: { type: 'string', description: 'New page title' },
            content: { type: 'string', description: 'Initial page markdown/text content' },
          },
          required: ['parent_id', 'title'],
        },
      },
    ],
  },
  {
    slug: 'googlecalendar',
    name: 'Google Calendar',
    category: 'Productivity',
    description: 'List upcoming meetings, check free/busy slots, and create calendar events.',
    auth_schemes: ['OAUTH2'],
    color: '#4285F4',
    actions: [
      {
        slug: 'GOOGLECALENDAR_FIND_EVENT',
        toolkit: 'googlecalendar',
        name: 'Find Events',
        description: 'Search or list upcoming events on Google Calendar.',
        side_effects: false,
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Optional search text' },
            calendar_id: { type: 'string', description: 'Calendar ID (default "primary")', default: 'primary' },
          },
          required: [],
        },
      },
      {
        slug: 'GOOGLECALENDAR_CREATE_EVENT',
        toolkit: 'googlecalendar',
        name: 'Create Event',
        description: 'Schedule a new Google Calendar event with start/end time and attendees.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            summary: { type: 'string', description: 'Event title' },
            start_datetime: { type: 'string', description: 'ISO-8601 start date/time (e.g. 2026-12-05T10:00:00Z)' },
            end_datetime: { type: 'string', description: 'ISO-8601 end date/time' },
            description: { type: 'string', description: 'Optional agenda or notes' },
            attendees: { type: 'string', description: 'Comma-separated attendee email addresses' },
          },
          required: ['summary', 'start_datetime', 'end_datetime'],
        },
      },
    ],
  },
  {
    slug: 'googlesheets',
    name: 'Google Sheets',
    category: 'Data & Spreadsheets',
    description: 'Read spreadsheet ranges, append rows, and update cells in Google Sheets.',
    auth_schemes: ['OAUTH2'],
    color: '#0F9D58',
    actions: [
      {
        slug: 'GOOGLESHEETS_BATCH_GET',
        toolkit: 'googlesheets',
        name: 'Read Range',
        description: 'Read values from a Google Sheet range (e.g. Sheet1!A1:E50).',
        side_effects: false,
        parameters: {
          type: 'object',
          properties: {
            spreadsheet_id: { type: 'string', description: 'Google Spreadsheet ID' },
            ranges: { type: 'string', description: 'A1 notation range (e.g. Sheet1!A1:D20)' },
          },
          required: ['spreadsheet_id', 'ranges'],
        },
      },
      {
        slug: 'GOOGLESHEETS_BATCH_UPDATE',
        toolkit: 'googlesheets',
        name: 'Append / Update Rows',
        description: 'Write or append rows to a Google Sheet.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            spreadsheet_id: { type: 'string', description: 'Google Spreadsheet ID' },
            sheet_name: { type: 'string', description: 'Target tab name (e.g. Sheet1)' },
            values_json: { type: 'string', description: 'JSON array of row arrays e.g. [["Alice","alice@co.com"]]' },
          },
          required: ['spreadsheet_id', 'sheet_name', 'values_json'],
        },
      },
    ],
  },
  {
    slug: 'linear',
    name: 'Linear',
    category: 'Developer',
    description: 'Create Linear issues, search backlog tickets, and update issue status.',
    auth_schemes: ['OAUTH2'],
    color: '#5E6AD2',
    actions: [
      {
        slug: 'LINEAR_CREATE_LINEAR_ISSUE',
        toolkit: 'linear',
        name: 'Create Issue',
        description: 'Create a new issue in a Linear team.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            team_id: { type: 'string', description: 'Linear Team ID' },
            title: { type: 'string', description: 'Issue title' },
            description: { type: 'string', description: 'Markdown description' },
            priority: { type: 'integer', description: 'Priority (0=None, 1=Urgent, 2=High, 3=Medium, 4=Low)' },
          },
          required: ['team_id', 'title'],
        },
      },
      {
        slug: 'LINEAR_GET_ALL_LINEAR_TEAMS',
        toolkit: 'linear',
        name: 'List Teams',
        description: 'List available Linear teams and IDs.',
        side_effects: false,
        parameters: { type: 'object', properties: {}, required: [] },
      },
    ],
  },
  {
    slug: 'jira',
    name: 'Jira',
    category: 'Developer',
    description: 'Create Jira issues, query JQL boards, and post issue comments.',
    auth_schemes: ['OAUTH2'],
    color: '#0052CC',
    actions: [
      {
        slug: 'JIRA_CREATE_ISSUE',
        toolkit: 'jira',
        name: 'Create Issue',
        description: 'Create a new Jira issue in a project.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            project_key: { type: 'string', description: 'Jira project key (e.g. ENG)' },
            summary: { type: 'string', description: 'Issue summary' },
            description: { type: 'string', description: 'Issue description' },
            issue_type: { type: 'string', description: 'Issue type (Bug, Task, Story)', default: 'Task' },
          },
          required: ['project_key', 'summary'],
        },
      },
      {
        slug: 'JIRA_SEARCH_ISSUES',
        toolkit: 'jira',
        name: 'Search Issues (JQL)',
        description: 'Search Jira issues using a JQL query.',
        side_effects: false,
        parameters: {
          type: 'object',
          properties: {
            jql: { type: 'string', description: 'JQL query string (e.g. project = ENG AND status = Open)' },
          },
          required: ['jql'],
        },
      },
    ],
  },
  {
    slug: 'hubspot',
    name: 'HubSpot',
    category: 'CRM & Sales',
    description: 'Search CRM contacts, create leads, manage pipeline deals, and log activity.',
    auth_schemes: ['OAUTH2'],
    color: '#FF7A59',
    actions: [
      {
        slug: 'HUBSPOT_CREATE_CONTACT',
        toolkit: 'hubspot',
        name: 'Create Contact',
        description: 'Create a new contact record in HubSpot CRM.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            email: { type: 'string', description: 'Contact email address' },
            firstname: { type: 'string', description: 'First name' },
            lastname: { type: 'string', description: 'Last name' },
            company: { type: 'string', description: 'Company name' },
            lifecyclestage: { type: 'string', description: 'Lifecycle stage (lead, marketingqualifiedlead, salesqualifiedlead, customer)' },
          },
          required: ['email'],
        },
      },
      {
        slug: 'HUBSPOT_SEARCH_CONTACTS_BY_CRITERIA',
        toolkit: 'hubspot',
        name: 'Search Contacts',
        description: 'Search HubSpot contacts by email, name, or company.',
        side_effects: false,
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Search query (email or name)' },
          },
          required: ['query'],
        },
      },
      {
        slug: 'HUBSPOT_UPDATE_CONTACT',
        toolkit: 'hubspot',
        name: 'Update Contact',
        description: 'Update an existing HubSpot contact record properties.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            contact_id: { type: 'string', description: 'HubSpot Contact ID' },
            properties_json: { type: 'string', description: 'JSON object of contact properties to update (e.g. {"lifecyclestage":"salesqualifiedlead"})' },
          },
          required: ['contact_id', 'properties_json'],
        },
      },
      {
        slug: 'HUBSPOT_CREATE_DEAL',
        toolkit: 'hubspot',
        name: 'Create Deal',
        description: 'Create a new deal in a HubSpot sales pipeline.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            dealname: { type: 'string', description: 'Deal title (e.g. Acme Corp — Enterprise Plan)' },
            amount: { type: 'string', description: 'Estimated deal amount in USD' },
            dealstage: { type: 'string', description: 'Pipeline stage (e.g. appointmentscheduled, qualifiedtobuy)' },
            pipeline: { type: 'string', description: 'Pipeline ID (default "default")', default: 'default' },
          },
          required: ['dealname'],
        },
      },
    ],
  },
  {
    slug: 'salesforce',
    name: 'Salesforce',
    category: 'CRM & Sales',
    description: 'Create CRM leads, search accounts & contacts, and manage sales opportunities.',
    auth_schemes: ['OAUTH2'],
    color: '#00A1E0',
    actions: [
      {
        slug: 'SALESFORCE_CREATE_LEAD',
        toolkit: 'salesforce',
        name: 'Create Lead',
        description: 'Create a new lead record in Salesforce CRM.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            FirstName: { type: 'string', description: 'Lead first name' },
            LastName: { type: 'string', description: 'Lead last name' },
            Company: { type: 'string', description: 'Company name' },
            Email: { type: 'string', description: 'Lead email address' },
            Status: { type: 'string', description: 'Lead status (e.g. Open - Not Contacted, Working - Contacted)' },
          },
          required: ['LastName', 'Company'],
        },
      },
      {
        slug: 'SALESFORCE_SEARCH_CONTACTS',
        toolkit: 'salesforce',
        name: 'Search Contacts',
        description: 'Find Salesforce contacts by email, name, or account.',
        side_effects: false,
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Contact name or email search string' },
          },
          required: ['query'],
        },
      },
      {
        slug: 'SALESFORCE_CREATE_OPPORTUNITY',
        toolkit: 'salesforce',
        name: 'Create Opportunity',
        description: 'Create a sales opportunity in Salesforce.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            Name: { type: 'string', description: 'Opportunity name' },
            StageName: { type: 'string', description: 'Sales stage (e.g. Prospecting, Qualification, Proposal)' },
            CloseDate: { type: 'string', description: 'Expected close date (YYYY-MM-DD)' },
            Amount: { type: 'number', description: 'Estimated opportunity value' },
          },
          required: ['Name', 'StageName', 'CloseDate'],
        },
      },
    ],
  },
  {
    slug: 'stripe',
    name: 'Stripe',
    category: 'Finance & Billing',
    description: 'Create billing customers, inspect invoices, and generate payment links.',
    auth_schemes: ['API_KEY', 'OAUTH2'],
    color: '#635BFF',
    actions: [
      {
        slug: 'STRIPE_CREATE_CUSTOMER',
        toolkit: 'stripe',
        name: 'Create Customer',
        description: 'Create a new customer profile in Stripe.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            email: { type: 'string', description: 'Customer email address' },
            name: { type: 'string', description: 'Customer full name or company' },
            description: { type: 'string', description: 'Optional account notes' },
          },
          required: ['email'],
        },
      },
      {
        slug: 'STRIPE_LIST_INVOICES',
        toolkit: 'stripe',
        name: 'List Invoices',
        description: 'List recent invoices filtered by customer or status.',
        side_effects: false,
        parameters: {
          type: 'object',
          properties: {
            customer: { type: 'string', description: 'Optional Stripe Customer ID (cus_...)' },
            status: { type: 'string', description: 'Invoice status', enum: ['draft', 'open', 'paid', 'uncollectible', 'void'] },
            limit: { type: 'integer', description: 'Maximum invoices to fetch', default: 10 },
          },
          required: [],
        },
      },
    ],
  },
  {
    slug: 'zendesk',
    name: 'Zendesk',
    category: 'Support',
    description: 'Create support tickets, search customer issues, and post agent replies.',
    auth_schemes: ['OAUTH2'],
    color: '#03363D',
    actions: [
      {
        slug: 'ZENDESK_CREATE_TICKET',
        toolkit: 'zendesk',
        name: 'Create Ticket',
        description: 'Open a new support ticket in Zendesk.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            subject: { type: 'string', description: 'Ticket subject' },
            description: { type: 'string', description: 'Detailed ticket body' },
            priority: { type: 'string', description: 'Ticket priority', enum: ['low', 'normal', 'high', 'urgent'] },
            requester_email: { type: 'string', description: 'Customer email address' },
          },
          required: ['subject', 'description'],
        },
      },
      {
        slug: 'ZENDESK_SEARCH_TICKETS',
        toolkit: 'zendesk',
        name: 'Search Tickets',
        description: 'Search Zendesk tickets by keyword, requester, or status.',
        side_effects: false,
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Search query (e.g. status:open priority:urgent)' },
          },
          required: ['query'],
        },
      },
    ],
  },
  {
    slug: 'discord',
    name: 'Discord',
    category: 'Communication',
    description: 'Send messages to Discord channels and read server channels.',
    auth_schemes: ['OAUTH2', 'BOT_TOKEN'],
    color: '#5865F2',
    actions: [
      {
        slug: 'DISCORD_SEND_MESSAGE',
        toolkit: 'discord',
        name: 'Send Channel Message',
        description: 'Send a text message to a Discord channel.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            channel_id: { type: 'string', description: 'Discord channel ID' },
            content: { type: 'string', description: 'Message content' },
          },
          required: ['channel_id', 'content'],
        },
      },
    ],
  },
  {
    slug: 'airtable',
    name: 'Airtable',
    category: 'Data & Spreadsheets',
    description: 'Query Airtable bases, list records, and create or update rows.',
    auth_schemes: ['OAUTH2'],
    color: '#18BFFF',
    actions: [
      {
        slug: 'AIRTABLE_LIST_RECORDS',
        toolkit: 'airtable',
        name: 'List Records',
        description: 'Fetch records from an Airtable table.',
        side_effects: false,
        parameters: {
          type: 'object',
          properties: {
            base_id: { type: 'string', description: 'Airtable Base ID (app...)' },
            table_name: { type: 'string', description: 'Table name or ID' },
          },
          required: ['base_id', 'table_name'],
        },
      },
      {
        slug: 'AIRTABLE_CREATE_RECORD',
        toolkit: 'airtable',
        name: 'Create Record',
        description: 'Insert a new record into an Airtable table.',
        side_effects: true,
        parameters: {
          type: 'object',
          properties: {
            base_id: { type: 'string', description: 'Airtable Base ID' },
            table_name: { type: 'string', description: 'Table name or ID' },
            fields_json: { type: 'string', description: 'JSON object of field key/value pairs' },
          },
          required: ['base_id', 'table_name', 'fields_json'],
        },
      },
    ],
  },
  {
    slug: 'googledrive',
    name: 'Google Drive',
    category: 'Storage',
    description: 'Search files in Google Drive, inspect metadata, and create folders or docs.',
    auth_schemes: ['OAUTH2'],
    color: '#34A853',
    actions: [
      {
        slug: 'GOOGLEDRIVE_FIND_FILE',
        toolkit: 'googledrive',
        name: 'Find Files',
        description: 'Search Google Drive files by name or query.',
        side_effects: false,
        parameters: {
          type: 'object',
          properties: {
            q: { type: 'string', description: 'Drive query (e.g. name contains "Invoice")' },
            page_size: { type: 'integer', description: 'Max files to return', default: 10 },
          },
          required: [],
        },
      },
    ],
  },
];

export function findCuratedAction(slug: string): ComposioActionSpec | undefined {
  const upper = slug.trim().toUpperCase();
  for (const tk of CURATED_COMPOSIO_TOOLKITS) {
    const hit = tk.actions.find((a) => a.slug.toUpperCase() === upper);
    if (hit) return hit;
  }
  return undefined;
}

export function findCuratedToolkit(slug: string): ComposioToolkitSpec | undefined {
  const lower = slug.trim().toLowerCase();
  return CURATED_COMPOSIO_TOOLKITS.find((tk) => tk.slug === lower);
}

/** Resolve the Composio API key for a user (saved credential takes precedence over server env). */
export function resolveComposioApiKey(userId: string, credentialId?: string | null): string | null {
  const store = getStore();
  if (credentialId) {
    const cred = store.credentials.get(credentialId);
    if (cred && cred.userId === userId && cred.type === 'composio_api_key' && cred.data.api_key) {
      return cred.data.api_key.trim();
    }
  }
  // Check any composio_api_key credential owned by the user
  for (const cred of Array.from(store.credentials.values())) {
    if (cred.userId === userId && cred.type === 'composio_api_key' && cred.data.api_key) {
      return cred.data.api_key.trim();
    }
  }
  const envKey = (process.env.COMPOSIO_API_KEY || '').trim();
  if (envKey && !envKey.toLowerCase().startsWith('your_') && !envKey.toLowerCase().includes('placeholder')) {
    return envKey;
  }
  return null;
}

async function composioFetch(apiKey: string, path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('x-api-key', apiKey);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(`${COMPOSIO_API_BASE}${path}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
}

/** Verify a Composio API key against the live Composio API. */
export async function testComposioKey(apiKey: string): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await composioFetch(apiKey, '/v3/toolkits?limit=1');
    if (res.ok) {
      return { ok: true, message: 'Composio API key verified (v3 API reachable).' };
    }
    const v2 = await composioFetch(apiKey, '/v1/apps?limit=1');
    if (v2.ok) {
      return { ok: true, message: 'Composio API key verified.' };
    }
    const text = await res.text().catch(() => '');
    return { ok: false, message: `Composio returned HTTP ${res.status}: ${text.slice(0, 160)}` };
  } catch (err: any) {
    return { ok: false, message: `Could not reach Composio: ${err?.message || String(err)}` };
  }
}

/** Safely validate an external HTTPS logo URL returned by Composio. */
function safeLogoUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Fetch live toolkits from Composio when configured, merged cleanly with curated toolkit catalog. */
export async function listComposioToolkits(
  userId: string,
  opts: { search?: string; category?: string } = {},
): Promise<{ toolkits: ComposioToolkitSpec[]; live: boolean }> {
  const apiKey = resolveComposioApiKey(userId);
  let toolkits: ComposioToolkitSpec[] = CURATED_COMPOSIO_TOOLKITS.map((t) => ({ ...t }));
  let live = false;

  if (apiKey) {
    try {
      const qs = new URLSearchParams({ limit: '60' });
      if (opts.search) qs.set('search', opts.search);
      const res = await composioFetch(apiKey, `/v3/toolkits?${qs.toString()}`);
      if (res.ok) {
        live = true;
        const json = await res.json();
        const items: any[] = Array.isArray(json?.items) ? json.items : Array.isArray(json) ? json : [];
        const bySlug = new Map(toolkits.map((t) => [t.slug, t]));
        for (const item of items) {
          const slug = String(item.slug || item.key || '').toLowerCase();
          if (!slug) continue;
          const logo = safeLogoUrl(item.meta?.logo || item.logo || item.logoUrl || item.icon);
          const existing = bySlug.get(slug);
          if (existing) {
            if (!existing.logo && logo) existing.logo = logo;
            continue;
          }
          const spec: ComposioToolkitSpec = {
            slug,
            name: String(item.name || slug),
            category: String(item.meta?.categories?.[0]?.name || item.category || 'Apps'),
            description: String(item.meta?.description || item.description || `${item.name || slug} connector`),
            auth_schemes: Array.isArray(item.auth_schemes) ? item.auth_schemes : ['OAUTH2'],
            color: '#6366F1',
            logo,
            actions: [],
          };
          bySlug.set(slug, spec);
          toolkits.push(spec);
        }
      }
    } catch {
      // Keep curated catalog if live discovery fails
    }
  }

  if (opts.search) {
    const q = opts.search.trim().toLowerCase();
    toolkits = toolkits.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.slug.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.actions.some((a) => a.name.toLowerCase().includes(q) || a.slug.toLowerCase().includes(q)),
    );
  }
  if (opts.category && opts.category !== 'All') {
    toolkits = toolkits.filter((t) => t.category.toLowerCase() === opts.category!.toLowerCase());
  }

  return { toolkits, live };
}

/** Fetch live actions for a specific Composio toolkit, falling back to curated schemas. */
export async function listComposioToolkitActions(
  userId: string,
  toolkitSlug: string,
): Promise<{ actions: ComposioActionSpec[]; live: boolean }> {
  const slug = toolkitSlug.trim().toLowerCase();
  const curated = findCuratedToolkit(slug)?.actions || [];
  const apiKey = resolveComposioApiKey(userId);
  if (!apiKey) return { actions: curated, live: false };

  try {
    const res = await composioFetch(apiKey, `/v3/tools?toolkit_slug=${encodeURIComponent(slug)}&limit=40`);
    if (!res.ok) return { actions: curated, live: false };
    const json = await res.json();
    const items: any[] = Array.isArray(json?.items) ? json.items : Array.isArray(json) ? json : [];
    const liveActions: ComposioActionSpec[] = items
      .filter((it) => it && (it.slug || it.name))
      .map((it) => {
        const rawSlug = String(it.slug || it.name).toUpperCase();
        const rawProps = it.input_parameters?.properties || it.parameters?.properties || {};
        const props: Record<string, ComposioActionParam> = {};
        for (const [pk, pv] of Object.entries(rawProps) as [string, any][]) {
          props[pk] = {
            type: (['string', 'number', 'integer', 'boolean', 'array', 'object'].includes(pv?.type)
              ? pv.type
              : 'string') as ComposioActionParam['type'],
            description: String(pv?.description || pv?.title || pk),
            ...(Array.isArray(pv?.enum) ? { enum: pv.enum.map(String) } : {}),
          };
        }
        const req = Array.isArray(it.input_parameters?.required)
          ? it.input_parameters.required.map(String)
          : Array.isArray(it.parameters?.required)
            ? it.parameters.required.map(String)
            : [];
        return {
          slug: rawSlug,
          toolkit: slug,
          name: String(it.name || rawSlug),
          description: String(it.description || rawSlug),
          side_effects: /CREATE|SEND|POST|UPDATE|DELETE|WRITE|APPEND|PATCH|REMOVE/i.test(rawSlug),
          parameters: { type: 'object', properties: props, required: req },
        };
      });

    if (liveActions.length > 0) {
      // Merge curated actions that weren't in the first page
      const seen = new Set(liveActions.map((a) => a.slug));
      for (const c of curated) {
        if (!seen.has(c.slug)) liveActions.push(c);
      }
      return { actions: liveActions, live: true };
    }
  } catch {
    // Fall back to curated actions
  }

  return { actions: curated, live: false };
}

/** Normalize Composio v3 connection status strictly so incomplete OAuth never appears ACTIVE. */
function normalizeConnectionStatus(raw: unknown): ComposioConnection['status'] {
  const statusRaw = String(raw || '').trim().toUpperCase();
  if (statusRaw === 'ACTIVE' || statusRaw === 'CONNECTED') return 'ACTIVE';
  if (statusRaw === 'EXPIRED') return 'EXPIRED';
  if (statusRaw === 'FAILED' || statusRaw === 'ERROR') return 'FAILED';
  // INITIALIZING, INITIATED, PENDING, INACTIVE, or empty must NEVER report as ACTIVE
  return 'INITIATED';
}

/** List connected accounts from live Composio API for the authenticated user. */
export async function listComposioConnections(userId: string): Promise<{
  configured: boolean;
  connections: ComposioConnection[];
}> {
  const apiKey = resolveComposioApiKey(userId);
  if (!apiKey) {
    return { configured: false, connections: [] };
  }
  const connections: ComposioConnection[] = [];
  try {
    const res = await composioFetch(apiKey, `/v3/connected_accounts?user_ids=${encodeURIComponent(userId)}&limit=50`);
    if (res.ok) {
      const json = await res.json();
      const items: any[] = Array.isArray(json?.items) ? json.items : Array.isArray(json) ? json : [];
      for (const item of items) {
        const status = normalizeConnectionStatus(item.status);
        const rawRedirect =
          item.redirect_url ||
          item.redirectUrl ||
          item.data?.redirect_url ||
          item.state?.val?.redirect_url ||
          null;
        connections.push({
          id: String(item.id || item.nanoid || ''),
          toolkit: String(item.toolkit?.slug || item.appName || item.appUniqueId || 'unknown').toLowerCase(),
          status,
          account_label: item.data?.email || item.member?.email || item.id,
          redirect_url: validateSafeHttpsUrl(rawRedirect),
          created_at: String(item.created_at || item.createdAt || new Date().toISOString()),
          source: 'composio_live',
        });
      }
    }
  } catch {
    // Return empty list if API is temporarily unreachable
  }
  return { configured: true, connections };
}

/** Validate redirect URLs returned by external OAuth APIs before sending to browser. */
function validateSafeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/** Initiate a real external app connection (OAuth2 redirect or direct API Key configuration). */
export async function initiateComposioConnection(
  userId: string,
  toolkitSlug: string,
  redirectAfterAuth?: string,
  opts: { apiKey?: string; authScheme?: string } = {},
): Promise<{
  ok: boolean;
  connected?: boolean;
  redirect_url?: string;
  connection_id?: string;
  message: string;
}> {
  const apiKey = resolveComposioApiKey(userId);
  if (!apiKey) {
    return {
      ok: false,
      message: 'Add a Connector API key in Credentials (or set COMPOSIO_API_KEY) before connecting external apps.',
    };
  }

  const slug = toolkitSlug.trim().toLowerCase();
  const userSecretKey = typeof opts.apiKey === 'string' ? opts.apiKey.trim() : '';
  const requestedScheme = typeof opts.authScheme === 'string' ? opts.authScheme.trim().toUpperCase() : '';

  try {
    // 1. Find or create an auth config for this toolkit in Composio v3
    let authConfigId: string | null = null;
    const listRes = await composioFetch(apiKey, `/v3/auth_configs?toolkit_slug=${encodeURIComponent(slug)}&limit=10`);
    if (listRes.ok) {
      const listJson = await listRes.json();
      const items: any[] = Array.isArray(listJson?.items) ? listJson.items : [];
      const preferred = userSecretKey
        ? items.find(
            (c) =>
              (c.status === 'ENABLED' || !c.status) &&
              String(c.auth_scheme || c.authScheme || '').toUpperCase().includes('API_KEY'),
          ) || items.find((c) => c.status === 'ENABLED' || !c.status)
        : items.find(
            (c) =>
              (c.status === 'ENABLED' || !c.status) &&
              String(c.auth_scheme || c.authScheme || '').toUpperCase().includes('OAUTH'),
          ) || items.find((c) => c.status === 'ENABLED' || !c.status);
      const chosen = preferred || items[0];
      if (chosen?.id) authConfigId = String(chosen.id);
    }

    if (!authConfigId) {
      const authConfigPayload = userSecretKey
        ? {
            toolkit: { slug },
            auth_config: {
              type: 'use_custom_auth',
              authScheme: requestedScheme || 'API_KEY',
              credentials: {},
            },
          }
        : {
            toolkit: { slug },
            auth_config: { type: 'use_composio_managed_auth' },
          };
      const createCfg = await composioFetch(apiKey, '/v3/auth_configs', {
        method: 'POST',
        body: JSON.stringify(authConfigPayload),
      });
      if (createCfg.ok) {
        const created = await createCfg.json();
        authConfigId = String(created?.auth_config?.id || created?.id || '');
      }
    }

    // 2A. Direct API-Key / Token connection path (when user explicitly supplied a key)
    if (userSecretKey) {
      if (!authConfigId) {
        return {
          ok: false,
          message: `Could not locate or create an API-key auth configuration for "${slug}".`,
        };
      }
      const scheme = requestedScheme || 'API_KEY';
      const stateVal =
        scheme === 'BEARER_TOKEN'
          ? { token: userSecretKey, generic_api_key: userSecretKey }
          : { api_key: userSecretKey, generic_api_key: userSecretKey };

      const connRes = await composioFetch(apiKey, '/v3/connected_accounts', {
        method: 'POST',
        body: JSON.stringify({
          auth_config: { id: authConfigId },
          connection: {
            user_id: userId,
            state: { authScheme: scheme, val: stateVal },
          },
        }),
      });
      if (connRes.ok) {
        const created = await connRes.json().catch(() => ({}));
        const createdStatus = normalizeConnectionStatus(created?.status);
        return {
          ok: true,
          connected: createdStatus === 'ACTIVE',
          connection_id: String(created?.id || created?.nanoid || ''),
          message:
            createdStatus === 'ACTIVE'
              ? `Connected ${slug} using your API key.`
              : `Saved credentials for ${slug}. Click Verify Connection to confirm.`,
        };
      }
      const errText = await connRes.text().catch(() => '');
      return {
        ok: false,
        message: `Could not connect "${slug}" with API key (HTTP ${connRes.status}): ${errText.slice(0, 220)}`,
      };
    }

    // 2B. OAuth2 hosted link flow — ALWAYS returns a real external authorization URL to complete sign-in
    const linkBody: Record<string, any> = {
      user_id: userId,
    };
    if (authConfigId) linkBody.auth_config_id = authConfigId;
    else linkBody.toolkit_slug = slug;
    if (redirectAfterAuth) linkBody.callback_url = redirectAfterAuth;

    const linkRes = await composioFetch(apiKey, '/v3/connected_accounts/link', {
      method: 'POST',
      body: JSON.stringify(linkBody),
    });

    if (linkRes.ok) {
      const linkJson = await linkRes.json();
      const safeUrl = validateSafeHttpsUrl(linkJson?.redirect_url || linkJson?.redirectUrl);
      if (safeUrl) {
        return {
          ok: true,
          connected: false,
          redirect_url: safeUrl,
          connection_id: String(linkJson?.connected_account_id || linkJson?.id || ''),
          message: `Open the sign-in window to authorize ${slug}, then verify the connection.`,
        };
      }
      return {
        ok: false,
        message: `No OAuth sign-in URL was returned for "${slug}". Try configuring an API key or check the app auth settings.`,
      };
    }

    const errText = await linkRes.text().catch(() => '');
    return {
      ok: false,
      message: `Could not start authentication for "${slug}" (HTTP ${linkRes.status}): ${errText.slice(0, 220)}`,
    };
  } catch (err: any) {
    return { ok: false, message: `Connector auth error: ${err?.message || String(err)}` };
  }
}

export async function deleteComposioConnection(userId: string, connectionId: string): Promise<{ ok: boolean; message: string }> {
  const apiKey = resolveComposioApiKey(userId);
  if (!apiKey) return { ok: false, message: 'Connector API key not configured.' };
  try {
    const res = await composioFetch(apiKey, `/v3/connected_accounts/${encodeURIComponent(connectionId)}`, {
      method: 'DELETE',
    });
    if (!res.ok && res.status !== 204) {
      const txt = await res.text().catch(() => '');
      return { ok: false, message: `Failed to disconnect (HTTP ${res.status}): ${txt.slice(0, 160)}` };
    }
    return { ok: true, message: 'Disconnected.' };
  } catch (err: any) {
    return { ok: false, message: err?.message || String(err) };
  }
}

/** Execute a real external connector action on behalf of the user. */
export async function executeComposioAction(
  userId: string,
  actionSlug: string,
  args: Record<string, any>,
  opts: { credentialId?: string | null; connectedAccountId?: string | null } = {},
): Promise<any> {
  const apiKey = resolveComposioApiKey(userId, opts.credentialId);
  if (!apiKey) {
    throw new Error(
      `Connector API key is not configured. Open Credentials and add your connector API key before running ${actionSlug}.`,
    );
  }

  const slug = actionSlug.trim().toUpperCase();
  const cleanArgs: Record<string, any> = {};
  for (const [k, v] of Object.entries(args || {})) {
    if (v === undefined || v === null || v === '') continue;
    cleanArgs[k] = v;
  }

  const payload: Record<string, any> = {
    user_id: userId,
    arguments: cleanArgs,
  };
  if (opts.connectedAccountId) {
    payload.connected_account_id = opts.connectedAccountId;
  }

  const res = await composioFetch(apiKey, `/v3/tools/execute/${encodeURIComponent(slug)}`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  const body = await res.json().catch(async () => ({ raw: await res.text().catch(() => '') }));
  if (!res.ok || body?.successful === false) {
    const rawMsg =
      body?.error?.message ||
      body?.error ||
      body?.message ||
      `Connector action ${slug} failed (HTTP ${res.status}).`;
    const msgStr = typeof rawMsg === 'string' ? rawMsg : JSON.stringify(rawMsg);
    if (/no connected account found/i.test(msgStr)) {
      const tk = slug.split('_')[0].toLowerCase();
      throw new Error(
        `App "${tk}" is not authenticated yet. Click Connectors in the top bar, select the app, complete sign-in in the external window, and verify the connection before running.`,
      );
    }
    throw new Error(msgStr);
  }

  return body?.data ?? body;
}
