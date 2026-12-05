'use client';

import { useEffect, useMemo, useState } from 'react';
import { Globe, Loader2, Lock, ShieldCheck, Upload, X } from 'lucide-react';

import { api } from '@/lib/api';
import type { HubRepoDetail, HubRepoVisibility, WorkflowDefinition, WorkflowSummary } from '@/types/workflow';

export interface PublishHubDialogProps {
  /** When opened from the editor, pass the active workflow directly. */
  initialDefinition?: WorkflowDefinition | null;
  sourceWorkflowId?: string | null;
  onClose: () => void;
  onPublished: (repo: HubRepoDetail) => void;
}

function detectSensitiveNodes(def: WorkflowDefinition | null): string[] {
  if (!def?.nodes) return [];
  const items = new Set<string>();
  for (const n of def.nodes) {
    if (n.operation === 'ai.generate' || n.operation === 'ai.agent') items.add('Gemini API credentials');
    if (
      n.operation === 'composio.action' ||
      (n.operation === 'ai.agent' && Array.isArray(n.config?.composio_tools) && n.config.composio_tools.length > 0)
    ) {
      items.add('Composio API & connected app account IDs');
    }
    if (n.operation === 'http.request' && n.config?.auth?.type && n.config.auth.type !== 'none') {
      items.add(`HTTP ${n.config.auth.type} credentials`);
    }
  }
  return Array.from(items);
}

export function PublishHubDialog({
  initialDefinition = null,
  sourceWorkflowId = null,
  onClose,
  onPublished,
}: PublishHubDialogProps) {
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  const [loadingList, setLoadingList] = useState(!initialDefinition);
  const [selectedWfId, setSelectedWfId] = useState<string>(sourceWorkflowId || '');
  const [definition, setDefinition] = useState<WorkflowDefinition | null>(initialDefinition);
  const [loadingDef, setLoadingDef] = useState(false);

  const [name, setName] = useState(initialDefinition?.workflow_name || '');
  const [description, setDescription] = useState(initialDefinition?.description || '');
  const [visibility, setVisibility] = useState<HubRepoVisibility>('public');
  const [version, setVersion] = useState('1.0.0');
  const [tagsRaw, setTagsRaw] = useState('');
  const [readme, setReadme] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (initialDefinition) return;
    setLoadingList(true);
    api
      .listWorkflows()
      .then((list) => {
        setWorkflows(list);
        if (list.length > 0) {
          setSelectedWfId(list[0].id);
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoadingList(false));
  }, [initialDefinition]);

  useEffect(() => {
    if (initialDefinition || !selectedWfId) return;
    setLoadingDef(true);
    setError(null);
    api
      .getWorkflow(selectedWfId)
      .then((rec) => {
        setDefinition(rec.definition);
        setName(rec.name);
        setDescription(rec.description || '');
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoadingDef(false));
  }, [initialDefinition, selectedWfId]);

  const strippedKinds = useMemo(() => detectSensitiveNodes(definition), [definition]);

  const handlePublish = async () => {
    if (!definition) {
      setError('Select a workflow to publish.');
      return;
    }
    if (!name.trim()) {
      setError('Repository name is required.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const tags = tagsRaw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const repo = await api.hubPublishRepo({
        name: name.trim(),
        description: description.trim(),
        readme: readme.trim(),
        visibility,
        version: version.trim() || '1.0.0',
        tags,
        source_workflow_id: selectedWfId || sourceWorkflowId || null,
        definition,
      });
      onPublished(repo);
    } catch (e: any) {
      setError(e?.message || 'Failed to publish repository.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--overlay)] p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Publish workflow to Hub"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-strong)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-light)] text-[var(--accent)]">
              <Upload size={16} />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Publish to Workflow Hub</h2>
              <p className="text-xs text-[var(--text-muted)]">Save as a public or private repository for reuse</p>
            </div>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {!initialDefinition && (
            <div>
              <label className="label" htmlFor="hub-source-wf">
                Source workflow
              </label>
              {loadingList ? (
                <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-xs text-[var(--text-muted)]">
                  <Loader2 size={13} className="animate-spin" />
                  Loading your workflows…
                </div>
              ) : workflows.length === 0 ? (
                <p className="rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] px-3 py-2 text-xs text-[var(--text-muted)]">
                  You don&apos;t have any saved workflows yet. Save a workflow in the editor first.
                </p>
              ) : (
                <select
                  id="hub-source-wf"
                  className="field"
                  value={selectedWfId}
                  onChange={(e) => setSelectedWfId(e.target.value)}
                >
                  {workflows.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="hub-repo-name">
                Repository name
              </label>
              <input
                id="hub-repo-name"
                className="field"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. CRM Lead Qualification Pipeline"
              />
            </div>
            <div>
              <label className="label" htmlFor="hub-repo-version">
                Version
              </label>
              <input
                id="hub-repo-version"
                className="field-mono"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="1.0.0"
              />
            </div>
          </div>

          <div>
            <span className="label">Visibility</span>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setVisibility('public')}
                className={`flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors ${
                  visibility === 'public'
                    ? 'border-[var(--accent)] bg-[var(--accent-light)]'
                    : 'border-[var(--border)] bg-[var(--surface-sunken)] hover:border-[var(--border-strong)]'
                }`}
              >
                <Globe size={16} className="mt-0.5 flex-shrink-0 text-[var(--accent)]" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">Public</p>
                  <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                    Anyone can discover and clone using their own credentials.
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setVisibility('private')}
                className={`flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors ${
                  visibility === 'private'
                    ? 'border-[var(--accent)] bg-[var(--accent-light)]'
                    : 'border-[var(--border)] bg-[var(--surface-sunken)] hover:border-[var(--border-strong)]'
                }`}
              >
                <Lock size={16} className="mt-0.5 flex-shrink-0 text-[var(--text-secondary)]" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">Private</p>
                  <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                    Only visible in your own repositories.
                  </p>
                </div>
              </button>
            </div>
          </div>

          <div>
            <label className="label" htmlFor="hub-repo-desc">
              Description
            </label>
            <input
              id="hub-repo-desc"
              className="field"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Briefly explain what this workflow automates…"
            />
          </div>

          <div>
            <label className="label" htmlFor="hub-repo-tags">
              Tags (comma separated)
            </label>
            <input
              id="hub-repo-tags"
              className="field"
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
              placeholder="crm, sales, hubspot, gemini"
            />
          </div>

          <div>
            <label className="label" htmlFor="hub-repo-readme">
              README &amp; setup notes
            </label>
            <textarea
              id="hub-repo-readme"
              className="field min-h-[88px] resize-y"
              value={readme}
              onChange={(e) => setReadme(e.target.value)}
              placeholder="Explain expected trigger payload, required app connections, and customization tips…"
            />
          </div>

          {/* Credential sanitization notice */}
          <div className="flex items-start gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] p-3 text-xs">
            <ShieldCheck size={16} className="mt-0.5 flex-shrink-0 text-[var(--success)]" />
            <div className="min-w-0">
              <p className="font-medium text-[var(--text-primary)]">Credentials are automatically stripped</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                {strippedKinds.length > 0
                  ? `Private references (${strippedKinds.join(', ')}) are removed before publishing. Users who clone this workflow bind their own credentials.`
                  : 'Your API keys, tokens, and connected account IDs are never included in published repositories.'}
              </p>
            </div>
          </div>

          {error && (
            <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-[var(--danger)]">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border)] px-5 py-3.5">
          <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
            {loadingDef ? 'Loading nodes…' : definition ? `${definition.nodes.length} nodes ready` : 'No workflow selected'}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" className="btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={busy || loadingDef || !definition || !name.trim()}
              onClick={handlePublish}
              data-testid="hub-publish-submit"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
              {busy ? 'Publishing…' : `Publish ${visibility === 'private' ? 'Private' : 'Public'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
