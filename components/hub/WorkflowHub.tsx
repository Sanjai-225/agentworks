'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  GitFork,
  Globe,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  LogOut,
  Moon,
  Search,
  Star,
  Sun,
  Trash2,
  Upload,
  Workflow,
  X,
} from 'lucide-react';

import AppLink from '@/components/AppLink';
import { AppLogo, formatToolkitLabel } from '@/components/editor/AppLogos';
import { PublishHubDialog } from '@/components/hub/PublishHubDialog';
import { UseRepoDialog } from '@/components/hub/UseRepoDialog';
import { api } from '@/lib/api';
import { clearSession, getEmail } from '@/lib/auth';
import { isEmbedded, nav } from '@/lib/host';
import { getNodeVisualSpec } from '@/lib/nodeVisualRegistry';
import { useTheme } from '@/lib/theme';
import type { HubRepoDetail, HubRepoSummary, HubRepoVisibility } from '@/types/workflow';

type HubScope = 'explore' | 'mine' | 'starred';

function relativeTime(iso: string | null): string {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diff)) return '—';
  const s = Math.round(diff / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString();
}

export default function WorkflowHub() {
  const { theme, toggleTheme } = useTheme();
  const [scope, setScope] = useState<HubScope>('explore');
  const [search, setSearch] = useState('');
  const [visFilter, setVisFilter] = useState<'all' | HubRepoVisibility>('all');
  const [repos, setRepos] = useState<HubRepoSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [showPublish, setShowPublish] = useState(false);
  const [usingRepo, setUsingRepo] = useState<HubRepoSummary | null>(null);
  const [inspectDetail, setInspectDetail] = useState<HubRepoDetail | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectTab, setInspectTab] = useState<'overview' | 'nodes'>('overview');
  const [mutatingId, setMutatingId] = useState<string | null>(null);

  const email = getEmail() || '';
  const initial = (email[0] || '?').toUpperCase();
  const embedded = isEmbedded();

  const loadRepos = useCallback(async () => {
    setError(null);
    try {
      const list = await api.hubListRepos({
        scope,
        q: search.trim() || undefined,
        visibility: scope === 'mine' ? visFilter : 'all',
      });
      setRepos(list);
    } catch (e: any) {
      setError(e?.message || 'Failed to load repositories.');
    }
  }, [scope, search, visFilter]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadRepos();
    }, 120);
    return () => clearTimeout(t);
  }, [loadRepos]);

  const openInspector = async (id: string) => {
    setInspectLoading(true);
    setInspectTab('overview');
    try {
      const detail = await api.hubGetRepo(id);
      setInspectDetail(detail);
    } catch (e: any) {
      setError(e?.message || 'Could not load repository.');
    } finally {
      setInspectLoading(false);
    }
  };

  const handleToggleStar = async (repoId: string) => {
    setMutatingId(repoId);
    try {
      const res = await api.hubToggleStar(repoId);
      setRepos((prev) =>
        prev
          ? prev.map((r) => (r.id === repoId ? { ...r, starred_by_me: res.starred, stars: res.stars } : r))
          : prev,
      );
      if (inspectDetail && inspectDetail.id === repoId) {
        setInspectDetail({ ...inspectDetail, starred_by_me: res.starred, stars: res.stars });
      }
    } catch (e: any) {
      setError(e?.message || 'Failed to update star.');
    } finally {
      setMutatingId(null);
    }
  };

  const handleToggleVisibility = async (repo: HubRepoDetail) => {
    const nextVis: HubRepoVisibility = repo.visibility === 'public' ? 'private' : 'public';
    setMutatingId(repo.id);
    try {
      const updated = await api.hubUpdateRepo(repo.id, { visibility: nextVis });
      setInspectDetail(updated);
      await loadRepos();
    } catch (e: any) {
      setError(e?.message || 'Failed to update visibility.');
    } finally {
      setMutatingId(null);
    }
  };

  const handleDeleteRepo = async (repo: HubRepoSummary) => {
    setMutatingId(repo.id);
    try {
      await api.hubDeleteRepo(repo.id);
      if (inspectDetail?.id === repo.id) setInspectDetail(null);
      await loadRepos();
    } catch (e: any) {
      setError(e?.message || 'Failed to delete repository.');
    } finally {
      setMutatingId(null);
    }
  };

  return (
    <div className="min-h-full bg-[var(--background)]">
      {!embedded && (
        <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--header-bg)] backdrop-blur-xl">
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:px-6">
            <AppLink to="/workflows" className="group flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-500 transition-colors group-hover:bg-indigo-600">
                <Workflow size={16} className="text-white" strokeWidth={2.25} />
              </span>
              <span className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">AgentWorks</span>
            </AppLink>

            <nav className="ml-2 flex items-center gap-1" aria-label="Main navigation">
              <AppLink
                to="/workflows"
                className="rounded-md px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
              >
                Workflows
              </AppLink>
              <AppLink
                to="/hub"
                className="rounded-md bg-[var(--accent-light)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)]"
              >
                Workflow Hub
              </AppLink>
            </nav>

            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                className="btn-icon"
                onClick={toggleTheme}
                title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                aria-label="Toggle theme"
              >
                {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
              </button>
              {email && (
                <span className="hidden max-w-[240px] items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] py-1 pl-1 pr-3 sm:flex">
                  <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-indigo-500 text-[11px] font-semibold text-white">
                    {initial}
                  </span>
                  <span className="truncate text-xs text-[var(--text-secondary)]">{email}</span>
                </span>
              )}
              <button
                className="btn-icon"
                title="Sign out"
                aria-label="Sign out"
                onClick={() => {
                  clearSession();
                  nav().push('/login');
                }}
              >
                <LogOut size={16} />
              </button>
            </div>
          </div>
        </header>
      )}

      <main className={`mx-auto max-w-6xl px-4 pb-16 sm:px-6 ${embedded ? 'pt-6' : 'pt-10'}`}>
        {/* Page Header */}
        <section className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">Workflow Hub</h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Save public and private workflows. Clone any workflow and run it with your own credentials.
            </p>
          </div>
          <button
            type="button"
            className="btn-primary h-10 rounded-md px-4 text-sm sm:ml-auto"
            onClick={() => setShowPublish(true)}
            data-testid="hub-open-publish"
          >
            <Upload size={15} />
            Publish workflow
          </button>
        </section>

        {/* Scope Tabs + Search + Visibility Filter */}
        <div className="mb-5 flex flex-col gap-3 border-b border-[var(--border)] pb-3.5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-1" role="tablist" aria-label="Repository scope">
            {(
              [
                { id: 'explore', label: 'Explore Public', icon: Globe },
                { id: 'mine', label: 'My Workflows', icon: BookOpen },
                { id: 'starred', label: 'Starred', icon: Star },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = scope === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setScope(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[var(--accent-light)] text-[var(--accent)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon size={13} />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-1 items-center gap-2 sm:ml-auto sm:max-w-md">
            <div className="relative flex-1">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                className="field pl-8"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search workflows, tags, apps…"
              />
            </div>
            {scope === 'mine' && (
              <select
                aria-label="Filter visibility"
                className="field w-28"
                value={visFilter}
                onChange={(e) => setVisFilter(e.target.value as 'all' | HubRepoVisibility)}
              >
                <option value="all">All</option>
                <option value="public">Public</option>
                <option value="private">Private</option>
              </select>
            )}
          </div>
        </div>

        {error && (
          <p className="mb-4 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-[var(--danger)]">
            <AlertTriangle size={14} />
            {error}
          </p>
        )}

        {/* Loading skeleton */}
        {repos === null && !error && (
          <div className="space-y-2.5">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-[88px] animate-pulse rounded-lg border border-[var(--border)] bg-[var(--surface)]" />
            ))}
          </div>
        )}

        {/* Authentic Empty State (zero pre-populated example workflows) */}
        {repos && repos.length === 0 && (
          <div className="flex flex-col items-center rounded-xl border border-[var(--border)] bg-[var(--card-bg)] px-6 py-16 text-center">
            <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text-muted)]">
              {scope === 'starred' ? <Star size={20} /> : <BookOpen size={20} />}
            </span>
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {search.trim()
                ? 'No matching workflows found'
                : scope === 'mine'
                  ? 'You have not published any workflows yet'
                  : scope === 'starred'
                    ? 'No starred workflows yet'
                    : 'No public workflows published yet'}
            </p>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--text-muted)]">
              {scope === 'starred'
                ? 'Star public workflows you want to revisit and reuse with your own credentials.'
                : 'Publish any workflow from your workspace as public or private. All API keys and credential IDs are stripped automatically.'}
            </p>
            {scope !== 'starred' && !search.trim() && (
              <button type="button" className="btn-primary mt-5" onClick={() => setShowPublish(true)}>
                <Upload size={14} />
                Publish your first workflow
              </button>
            )}
          </div>
        )}

        {/* Repository List */}
        {repos && repos.length > 0 && (
          <div className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card-bg)]">
            {repos.map((repo) => (
              <article
                key={repo.id}
                className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-[var(--surface)] sm:flex-row sm:items-center"
                data-testid={`hub-repo-${repo.id}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openInspector(repo.id)}
                      className="text-left font-mono text-sm font-semibold text-[var(--accent)] hover:underline"
                    >
                      {repo.slug}
                    </button>
                    <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                      {repo.visibility === 'private' ? <Lock size={10} /> : <Globe size={10} />}
                      {repo.visibility}
                    </span>
                    <span className="font-mono text-[10.5px] text-[var(--text-muted)]">v{repo.version}</span>
                  </div>

                  {repo.description && (
                    <p className="mt-1 line-clamp-2 text-xs text-[var(--text-secondary)]">{repo.description}</p>
                  )}

                  <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Layers size={12} />
                      {repo.node_count} {repo.node_count === 1 ? 'node' : 'nodes'}
                    </span>

                    {repo.composio_apps.length > 0 && (
                      <span className="inline-flex items-center gap-1.5">
                        {repo.composio_apps.slice(0, 4).map((slug) => (
                          <AppLogo key={slug} slug={slug} size={14} />
                        ))}
                        <span>{repo.composio_apps.map(formatToolkitLabel).slice(0, 2).join(', ')}</span>
                      </span>
                    )}

                    {repo.tags.length > 0 && (
                      <span className="truncate font-mono text-[10.5px] text-[var(--text-muted)]">
                        {repo.tags.slice(0, 4).map((t) => `#${t}`).join(' ')}
                      </span>
                    )}

                    <span className="tabular-nums">Updated {relativeTime(repo.updated_at)}</span>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={mutatingId === repo.id}
                    onClick={() => handleToggleStar(repo.id)}
                    className={`btn-ghost h-8 px-2.5 text-xs tabular-nums ${
                      repo.starred_by_me ? 'border-amber-500/40 text-amber-500' : ''
                    }`}
                    title={repo.starred_by_me ? 'Unstar' : 'Star repository'}
                  >
                    <Star size={13} fill={repo.starred_by_me ? 'currentColor' : 'none'} />
                    {repo.stars}
                  </button>

                  <span
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 text-xs tabular-nums text-[var(--text-muted)]"
                    title="Clones / Uses"
                  >
                    <GitFork size={13} />
                    {repo.forks}
                  </span>

                  <button
                    type="button"
                    className="btn-primary h-8 px-3 text-xs"
                    onClick={() => setUsingRepo(repo)}
                    data-testid={`hub-use-btn-${repo.id}`}
                  >
                    Use workflow
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      {/* Repository Inspector Modal */}
      {(inspectDetail || inspectLoading) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--overlay)] p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectDetail(null);
          }}
        >
          <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-strong)] shadow-2xl">
            {inspectLoading && !inspectDetail ? (
              <div className="flex items-center justify-center py-16 text-xs text-[var(--text-muted)]">
                <Loader2 size={16} className="mr-2 animate-spin" />
                Loading repository…
              </div>
            ) : inspectDetail ? (
              <>
                <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-mono text-sm font-semibold text-[var(--text-primary)]">
                        {inspectDetail.slug}
                      </h2>
                      <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] font-medium uppercase text-[var(--text-muted)]">
                        {inspectDetail.visibility === 'private' ? <Lock size={10} /> : <Globe size={10} />}
                        {inspectDetail.visibility}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">v{inspectDetail.version}</span>
                    </div>
                    {inspectDetail.description && (
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">{inspectDetail.description}</p>
                    )}
                  </div>
                  <button type="button" className="btn-icon" onClick={() => setInspectDetail(null)} aria-label="Close">
                    <X size={16} />
                  </button>
                </div>

                {/* Inspector tabs */}
                <div className="flex items-center justify-between border-b border-[var(--border)] px-5">
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => setInspectTab('overview')}
                      className={`border-b-2 py-2.5 text-xs font-medium transition-colors ${
                        inspectTab === 'overview'
                          ? 'border-[var(--accent)] text-[var(--text-primary)]'
                          : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      Overview &amp; README
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectTab('nodes')}
                      className={`border-b-2 py-2.5 text-xs font-medium tabular-nums transition-colors ${
                        inspectTab === 'nodes'
                          ? 'border-[var(--accent)] text-[var(--text-primary)]'
                          : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      Nodes ({inspectDetail.definition.nodes.length})
                    </button>
                  </div>

                  {inspectDetail.is_owner && (
                    <div className="flex items-center gap-2 py-1.5">
                      <button
                        type="button"
                        className="btn-ghost h-7 px-2.5 text-[11px]"
                        disabled={mutatingId === inspectDetail.id}
                        onClick={() => handleToggleVisibility(inspectDetail)}
                      >
                        {inspectDetail.visibility === 'public' ? <Lock size={11} /> : <Globe size={11} />}
                        Make {inspectDetail.visibility === 'public' ? 'Private' : 'Public'}
                      </button>
                      <button
                        type="button"
                        className="btn-danger h-7 px-2.5 text-[11px]"
                        disabled={mutatingId === inspectDetail.id}
                        onClick={() => handleDeleteRepo(inspectDetail)}
                      >
                        <Trash2 size={11} />
                        Delete
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                  {inspectTab === 'overview' ? (
                    <>
                      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] p-4">
                        <p className="label">README</p>
                        <p className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-secondary)]">
                          {inspectDetail.readme || 'No README provided for this repository.'}
                        </p>
                      </div>

                      <div>
                        <p className="label">Credentials you will configure on clone</p>
                        {inspectDetail.required_credentials.length === 0 ? (
                          <p className="text-xs text-[var(--text-muted)]">None required.</p>
                        ) : (
                          <ul className="space-y-1.5">
                            {inspectDetail.required_credentials.map((req) => (
                              <li
                                key={req.key}
                                className="flex items-center justify-between rounded-lg border border-[var(--border)] px-3 py-2 text-xs"
                              >
                                <span className="flex items-center gap-2 text-[var(--text-primary)]">
                                  <KeyRound size={13} className="text-[var(--text-muted)]" />
                                  {req.label}
                                </span>
                                <span className="font-mono text-[10.5px] text-[var(--text-muted)]">{req.kind}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </>
                  ) : (
                    <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
                      {inspectDetail.definition.nodes.map((node) => {
                        const spec = getNodeVisualSpec(node.operation, node.type);
                        return (
                          <li key={node.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                            <div className="min-w-0">
                              <p className="truncate font-medium text-[var(--text-primary)]">{node.label}</p>
                              <p className="font-mono text-[10.5px] text-[var(--text-muted)]">
                                {node.operation || node.type} · {node.id}
                              </p>
                            </div>
                            <span className="flex-shrink-0 font-mono text-[10px] uppercase text-[var(--text-muted)]">
                              Level {spec.level}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div className="flex items-center justify-between border-t border-[var(--border)] px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className={`btn-ghost h-8 px-2.5 text-xs tabular-nums ${
                        inspectDetail.starred_by_me ? 'border-amber-500/40 text-amber-500' : ''
                      }`}
                      onClick={() => handleToggleStar(inspectDetail.id)}
                    >
                      <Star size={13} fill={inspectDetail.starred_by_me ? 'currentColor' : 'none'} />
                      {inspectDetail.stars}
                    </button>
                    <span className="text-xs tabular-nums text-[var(--text-muted)]">
                      {inspectDetail.forks} {inspectDetail.forks === 1 ? 'clone' : 'clones'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => {
                      const target = inspectDetail;
                      setInspectDetail(null);
                      setUsingRepo(target);
                    }}
                  >
                    <GitFork size={13} />
                    Use with my credentials
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {showPublish && (
        <PublishHubDialog
          onClose={() => setShowPublish(false)}
          onPublished={(repo) => {
            setShowPublish(false);
            setScope(repo.visibility === 'private' ? 'mine' : 'explore');
            void loadRepos();
          }}
        />
      )}

      {usingRepo && <UseRepoDialog repo={usingRepo} onClose={() => setUsingRepo(null)} />}
    </div>
  );
}
