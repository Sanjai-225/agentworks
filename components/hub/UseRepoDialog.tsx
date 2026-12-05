'use client';

import { useEffect, useState } from 'react';
import { GitFork, KeyRound, Loader2, ShieldCheck, X } from 'lucide-react';

import { AppLogo, formatToolkitLabel } from '@/components/editor/AppLogos';
import { CredentialsDialog } from '@/components/editor/Dialogs';
import { api } from '@/lib/api';
import { nav } from '@/lib/host';
import type { CredentialSummary, HubRepoSummary } from '@/types/workflow';

export interface UseRepoDialogProps {
  repo: HubRepoSummary;
  onClose: () => void;
  onUsed?: (workflowId: string) => void;
}

export function UseRepoDialog({ repo, onClose, onUsed }: UseRepoDialogProps) {
  const [name, setName] = useState(repo.name);
  const [creds, setCreds] = useState<CredentialSummary[]>([]);
  const [loadingCreds, setLoadingCreds] = useState(true);
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [showAddCred, setShowAddCred] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadCreds = () => {
    setLoadingCreds(true);
    api
      .listCredentials()
      .then((list) => {
        setCreds(list);
        // Auto-preselect the first matching user credential for convenience (user can change or clear)
        setOverrides((prev) => {
          const next = { ...prev };
          for (const req of repo.required_credentials) {
            if (!next[req.key]) {
              const match = list.find((c) => c.type === req.kind);
              if (match) next[req.key] = match.id;
            }
          }
          return next;
        });
      })
      .catch(() => {})
      .finally(() => setLoadingCreds(false));
  };

  useEffect(() => {
    loadCreds();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showAddCred) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, showAddCred]);

  const handleUse = async () => {
    setBusy(true);
    setError(null);
    try {
      const cleanedOverrides: Record<string, string> = {};
      for (const [k, v] of Object.entries(overrides)) {
        if (v) cleanedOverrides[k] = v;
      }
      const created = await api.hubUseRepo(repo.id, {
        name: name.trim() || repo.name,
        credential_overrides: cleanedOverrides,
      });
      if (onUsed) onUsed(created.id);
      else nav().push(`/workflows/${created.id}`);
    } catch (e: any) {
      setError(e?.message || 'Failed to clone workflow.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--overlay)] p-4 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label={`Use ${repo.name}`}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-strong)] shadow-2xl">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-light)] text-[var(--accent)]">
                <GitFork size={16} />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Use Workflow in Workspace</h2>
                <p className="font-mono text-[11px] text-[var(--text-muted)]">{repo.slug}</p>
              </div>
            </div>
            <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
              <X size={16} />
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <div>
              <label className="label" htmlFor="hub-use-name">
                Workflow name in your workspace
              </label>
              <input
                id="hub-use-name"
                className="field"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={repo.name}
              />
            </div>

            {repo.composio_apps.length > 0 && (
              <div>
                <span className="label">External apps used</span>
                <div className="flex flex-wrap items-center gap-2">
                  {repo.composio_apps.map((slug) => (
                    <span
                      key={slug}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface-sunken)] px-2 py-1 text-xs text-[var(--text-secondary)]"
                    >
                      <AppLogo slug={slug} size={14} />
                      {formatToolkitLabel(slug)}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="label !mb-0">Bind your credentials</span>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline"
                  onClick={() => setShowAddCred(true)}
                >
                  <KeyRound size={11} />
                  Manage credentials
                </button>
              </div>

              {repo.required_credentials.length === 0 ? (
                <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] px-3 py-2.5 text-xs text-[var(--text-secondary)]">
                  <ShieldCheck size={14} className="text-[var(--success)]" />
                  No external credentials required — ready to run immediately.
                </div>
              ) : loadingCreds ? (
                <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2.5 text-xs text-[var(--text-muted)]">
                  <Loader2 size={13} className="animate-spin" />
                  Loading your credentials…
                </div>
              ) : (
                <div className="space-y-2.5">
                  {repo.required_credentials.map((req) => {
                    const matching = creds.filter((c) => c.type === req.kind);
                    return (
                      <div
                        key={req.key}
                        className="rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] p-3"
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-[var(--text-primary)]">{req.label}</span>
                          <span className="font-mono text-[10px] text-[var(--text-muted)]">
                            {req.node_ids.length} {req.node_ids.length === 1 ? 'node' : 'nodes'}
                          </span>
                        </div>
                        <select
                          className="field"
                          value={overrides[req.key] || ''}
                          onChange={(e) => setOverrides((p) => ({ ...p, [req.key]: e.target.value }))}
                        >
                          <option value="">
                            {req.kind === 'gemini_api_key'
                              ? 'Use default platform key (configure later)'
                              : 'Leave unassigned (configure in editor)'}
                          </option>
                          {matching.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        {matching.length === 0 && req.kind !== 'gemini_api_key' && (
                          <p className="mt-1 text-[10.5px] text-[var(--text-muted)]">
                            No saved <span className="font-mono">{req.kind}</span> yet — add one via Manage credentials or inside the editor.
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {error && (
              <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-[var(--danger)]">
                {error}
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[var(--border)] px-5 py-3.5">
            <button type="button" className="btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={handleUse}
              data-testid="hub-use-submit"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <GitFork size={13} />}
              {busy ? 'Cloning…' : 'Clone & Open in Editor'}
            </button>
          </div>
        </div>
      </div>

      {showAddCred && (
        <CredentialsDialog
          onClose={() => {
            setShowAddCred(false);
            loadCreds();
          }}
        />
      )}
    </>
  );
}
