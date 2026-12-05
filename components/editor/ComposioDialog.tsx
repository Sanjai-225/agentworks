'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Unplug,
  X,
} from 'lucide-react';

import { AppLogo } from '@/components/editor/AppLogos';
import { api } from '@/lib/api';
import type { ComposioAction, ComposioConnection, ComposioStatusResponse, ComposioToolkit } from '@/types/workflow';

const CATEGORIES = [
  'All',
  'Connected',
  'CRM & Sales',
  'Communication',
  'Developer',
  'Productivity',
  'Data & Spreadsheets',
  'Finance & Billing',
  'Support',
  'Storage',
];

function safeHttps(url?: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function ComposioDialog({
  onClose,
  onOpenCredentials,
  attachedActions,
  onToggleAttachAction,
  onAddComposioNode,
}: {
  onClose: () => void;
  onOpenCredentials: () => void;
  /** When opened while an AI Agent node is selected, allows 1-click attaching actions directly to the agent. */
  attachedActions?: string[];
  onToggleAttachAction?: (actionSlug: string) => void;
  /** Allows 1-click dropping a pre-configured `composio.action` Connector node onto the canvas. */
  onAddComposioNode?: (toolkit: ComposioToolkit, action: ComposioAction) => void;
}) {
  const [status, setStatus] = useState<ComposioStatusResponse | null>(null);
  const [toolkits, setToolkits] = useState<ComposioToolkit[]>([]);
  const [liveCatalog, setLiveCatalog] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [selectedSlug, setSelectedSlug] = useState<string>('hubspot');
  const [actionSearch, setActionSearch] = useState('');
  const [actionsByToolkit, setActionsByToolkit] = useState<Record<string, ComposioAction[]>>({});
  const [loadingActionsSlug, setLoadingActionsSlug] = useState<string | null>(null);
  const [busyToolkit, setBusyToolkit] = useState<string | null>(null);
  const [pendingAuth, setPendingAuth] = useState<{ toolkit: string; url: string; connectionId?: string } | null>(null);
  const [authMode, setAuthMode] = useState<'oauth' | 'apikey'>('oauth');
  const [appApiKey, setAppApiKey] = useState('');
  const [inlineMasterKey, setInlineMasterKey] = useState('');
  const [savingMasterKey, setSavingMasterKey] = useState(false);
  const [addedSlug, setAddedSlug] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'info' | 'error' | 'success'; text: string } | null>(null);

  const loadAll = useCallback(async (isRefresh = false): Promise<ComposioStatusResponse | null> => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [st, tk] = await Promise.all([api.composioStatus(), api.composioToolkits()]);
      setStatus(st);
      const list = tk.toolkits || [];
      setToolkits(list);
      setLiveCatalog(Boolean(tk.live));
      if (list.length > 0) {
        setSelectedSlug((prev) => (list.some((item) => item.slug === prev) ? prev : list[0].slug));
      }
      return st;
    } catch (err: any) {
      setNotice({ kind: 'error', text: err?.message || 'Could not load connectors.' });
      return null;
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const connectionsByToolkit = useMemo(() => {
    const map = new Map<string, ComposioConnection>();
    for (const c of status?.connections || []) {
      const prev = map.get(c.toolkit);
      // Prefer ACTIVE over INITIATED/EXPIRED/FAILED; otherwise keep newest
      if (!prev || (c.status === 'ACTIVE' && prev.status !== 'ACTIVE')) {
        map.set(c.toolkit, c);
      }
    }
    return map;
  }, [status]);

  // Auto-verify connection when returning from the external OAuth tab
  useEffect(() => {
    if (!pendingAuth) return;
    const onFocus = async () => {
      const fresh = await loadAll(true);
      const match = fresh?.connections.find(
        (c) => c.toolkit === pendingAuth.toolkit && c.status === 'ACTIVE',
      );
      if (match) {
        setPendingAuth(null);
        setNotice({
          kind: 'success',
          text: `Verified active connection for ${pendingAuth.toolkit}.`,
        });
      }
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [pendingAuth, loadAll]);

  const filteredToolkits = useMemo(() => {
    const q = search.trim().toLowerCase();
    return toolkits.filter((t) => {
      const conn = connectionsByToolkit.get(t.slug);
      const isConnected = conn?.status === 'ACTIVE';
      if (category === 'Connected') {
        if (!isConnected) return false;
      } else if (category !== 'All') {
        if (t.category.toLowerCase() !== category.toLowerCase()) return false;
      }
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.slug.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.actions.some((a) => a.name.toLowerCase().includes(q) || a.slug.toLowerCase().includes(q))
      );
    });
  }, [toolkits, search, category, connectionsByToolkit]);

  const selectedToolkit = useMemo(() => {
    return (
      toolkits.find((t) => t.slug === selectedSlug) ||
      filteredToolkits[0] ||
      toolkits[0] ||
      null
    );
  }, [toolkits, filteredToolkits, selectedSlug]);

  // Pick sensible default auth mode whenever selected toolkit changes
  useEffect(() => {
    if (!selectedToolkit) return;
    const schemes = (selectedToolkit.auth_schemes || ['OAUTH2']).map((s) => s.toUpperCase());
    const supportsOAuth = schemes.some((s) => s.includes('OAUTH'));
    const supportsApiKey = schemes.some((s) => s.includes('API_KEY') || s.includes('BEARER') || s.includes('TOKEN'));
    setAuthMode(supportsOAuth ? 'oauth' : supportsApiKey ? 'apikey' : 'oauth');
    setAppApiKey('');
  }, [selectedToolkit]);

  // Load live actions when selected app changes
  useEffect(() => {
    if (!selectedToolkit) return;
    const slug = selectedToolkit.slug;
    if (actionsByToolkit[slug]) return;
    let alive = true;
    setLoadingActionsSlug(slug);
    api
      .composioToolkitActions(slug)
      .then((res) => {
        if (!alive) return;
        setActionsByToolkit((prev) => ({
          ...prev,
          [slug]: res.actions?.length ? res.actions : selectedToolkit.actions,
        }));
      })
      .catch(() => {
        if (!alive) return;
        setActionsByToolkit((prev) => ({ ...prev, [slug]: selectedToolkit.actions }));
      })
      .finally(() => {
        if (alive) setLoadingActionsSlug((cur) => (cur === slug ? null : cur));
      });
    return () => {
      alive = false;
    };
  }, [selectedToolkit, actionsByToolkit]);

  const activeActions = useMemo(() => {
    if (!selectedToolkit) return [];
    const list = actionsByToolkit[selectedToolkit.slug] || selectedToolkit.actions || [];
    const q = actionSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.slug.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q),
    );
  }, [selectedToolkit, actionsByToolkit, actionSearch]);

  const startOAuthConnect = async (toolkitSlug: string) => {
    setBusyToolkit(toolkitSlug);
    setNotice(null);
    try {
      const callbackUrl = typeof window !== 'undefined' ? window.location.href : undefined;
      const res = await api.composioInitiateConnection(toolkitSlug, callbackUrl);
      const url = safeHttps(res.redirect_url);
      if (res.ok && url) {
        setPendingAuth({ toolkit: toolkitSlug, url, connectionId: res.connection_id });
        setNotice({
          kind: 'info',
          text: `Step 1 ready: Open the sign-in button below to authorize ${selectedToolkit?.name || toolkitSlug}, then click Verify Connection.`,
        });
      } else if (res.ok && res.connected) {
        await loadAll(true);
        setNotice({ kind: 'success', text: res.message });
      } else {
        setNotice({ kind: 'error', text: res.message || `Could not start authentication for ${toolkitSlug}.` });
      }
    } catch (err: any) {
      setNotice({ kind: 'error', text: err?.message || `Could not connect ${toolkitSlug}.` });
    } finally {
      setBusyToolkit(null);
    }
  };

  const submitApiKeyConnect = async (toolkitSlug: string) => {
    const trimmed = appApiKey.trim();
    if (!trimmed) {
      setNotice({ kind: 'error', text: 'Enter an API key or access token first.' });
      return;
    }
    setBusyToolkit(toolkitSlug);
    setNotice(null);
    try {
      const schemes = (selectedToolkit?.auth_schemes || []).map((s) => s.toUpperCase());
      const scheme = schemes.find((s) => s.includes('BEARER')) ? 'BEARER_TOKEN' : 'API_KEY';
      const res = await api.composioInitiateConnection(toolkitSlug, undefined, {
        apiKey: trimmed,
        authScheme: scheme,
      });
      if (res.ok) {
        setAppApiKey('');
        setPendingAuth(null);
        const fresh = await loadAll(true);
        const verified = fresh?.connections.some((c) => c.toolkit === toolkitSlug && c.status === 'ACTIVE');
        setNotice({
          kind: verified ? 'success' : 'info',
          text: verified
            ? `${selectedToolkit?.name || toolkitSlug} connected and verified.`
            : res.message,
        });
      } else {
        setNotice({ kind: 'error', text: res.message || `Could not connect ${toolkitSlug} with API key.` });
      }
    } catch (err: any) {
      setNotice({ kind: 'error', text: err?.message || `Could not connect ${toolkitSlug}.` });
    } finally {
      setBusyToolkit(null);
    }
  };

  const verifyConnection = async (toolkitSlug: string) => {
    setVerifying(true);
    setNotice(null);
    try {
      const fresh = await loadAll(true);
      const match = fresh?.connections.find((c) => c.toolkit === toolkitSlug && c.status === 'ACTIVE');
      if (match) {
        setPendingAuth(null);
        setNotice({
          kind: 'success',
          text: `${selectedToolkit?.name || toolkitSlug} is verified and active.`,
        });
      } else {
        setNotice({
          kind: 'error',
          text: `Authorization for ${selectedToolkit?.name || toolkitSlug} is not complete yet. Open the sign-in window, approve access, and try Verify again.`,
        });
      }
    } finally {
      setVerifying(false);
    }
  };

  const disconnect = async (conn: ComposioConnection) => {
    setBusyToolkit(conn.toolkit);
    setNotice(null);
    try {
      const res = await api.composioDeleteConnection(conn.id);
      if (res.ok) {
        if (pendingAuth?.toolkit === conn.toolkit) setPendingAuth(null);
        setNotice({ kind: 'success', text: `Removed connection for ${conn.toolkit}.` });
        await loadAll(true);
      } else {
        setNotice({ kind: 'error', text: res.message || 'Could not disconnect account.' });
      }
    } catch (err: any) {
      setNotice({ kind: 'error', text: err?.message || 'Could not disconnect account.' });
    } finally {
      setBusyToolkit(null);
    }
  };

  const saveInlineMasterKey = async () => {
    const key = inlineMasterKey.trim();
    if (!key) return;
    setSavingMasterKey(true);
    setNotice(null);
    try {
      await api.createCredential('composio_api_key', 'Workspace Connector Key', { api_key: key });
      setInlineMasterKey('');
      await loadAll(true);
      setNotice({ kind: 'success', text: 'Connector API key saved. You can now authenticate external apps.' });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err?.message || 'Could not save connector API key.' });
    } finally {
      setSavingMasterKey(false);
    }
  };

  const selectedConn = selectedToolkit ? connectionsByToolkit.get(selectedToolkit.slug) : undefined;
  const selectedStatus = selectedConn?.status ?? null;
  const selectedConnected = selectedStatus === 'ACTIVE';
  const selectedPending = selectedStatus === 'INITIATED';
  const selectedFailed = selectedStatus === 'EXPIRED' || selectedStatus === 'FAILED';
  const activeCount = status?.active_connections ?? 0;

  const schemes = (selectedToolkit?.auth_schemes || ['OAUTH2']).map((s) => s.toUpperCase());
  const supportsApiKey = schemes.some((s) => s.includes('API_KEY') || s.includes('BEARER') || s.includes('TOKEN'));
  const activePendingUrl =
    pendingAuth && pendingAuth.toolkit === selectedToolkit?.slug
      ? pendingAuth.url
      : selectedPending
        ? safeHttps(selectedConn?.redirect_url)
        : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Connectors"
      data-testid="composio-dialog"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-strong)] shadow-2xl">
        {/* Top Bar */}
        <div className="flex flex-shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface-strong)] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
              Connectors
            </h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-[var(--text-muted)]">
              <span className="tabular-nums">{toolkits.length} apps</span>
              <span>·</span>
              <span className={`tabular-nums font-medium ${activeCount > 0 ? 'text-[var(--success)]' : ''}`}>
                {activeCount} connected
              </span>
              {liveCatalog && (
                <>
                  <span>·</span>
                  <span>Live catalog</span>
                </>
              )}
              {onToggleAttachAction && (
                <>
                  <span>·</span>
                  <span className="font-medium text-indigo-500">Attaching to selected AI Agent</span>
                </>
              )}
            </p>
          </div>
          <div className="flex flex-shrink-0 items-center gap-2">
            <button
              type="button"
              className="btn-ghost flex items-center gap-1.5 whitespace-nowrap px-2.5 py-1.5 text-xs"
              onClick={() => void loadAll(true)}
              disabled={refreshing}
            >
              <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
              Refresh
            </button>
            <button type="button" onClick={onClose} className="btn-icon" aria-label="Close">
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Inline Connector Master Key Setup when unconfigured */}
        {!loading && !status?.configured && (
          <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface-sunken)] px-5 py-2.5 text-xs">
            <div className="flex items-center gap-2 text-[var(--text-secondary)]">
              <KeyRound size={14} className="flex-shrink-0 text-amber-500" />
              <span>
                Add your <strong>Connector API Key</strong> to enable external app OAuth sign-in and live execution.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                aria-label="Connector API key"
                className="field w-52 py-1 text-xs"
                placeholder="Paste connector API key…"
                value={inlineMasterKey}
                onChange={(e) => setInlineMasterKey(e.target.value)}
              />
              <button
                type="button"
                className="btn-primary px-2.5 py-1 text-xs"
                disabled={!inlineMasterKey.trim() || savingMasterKey}
                onClick={() => void saveInlineMasterKey()}
              >
                {savingMasterKey ? 'Saving…' : 'Save Key'}
              </button>
              <button
                type="button"
                className="btn-ghost px-2.5 py-1 text-xs"
                onClick={() => {
                  onClose();
                  onOpenCredentials();
                }}
              >
                Credentials
              </button>
            </div>
          </div>
        )}

        {notice && (
          <div
            className="flex flex-shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-2 text-xs"
            style={{
              background:
                notice.kind === 'error'
                  ? 'var(--error-light)'
                  : notice.kind === 'success'
                    ? 'color-mix(in srgb, var(--success) 12%, var(--surface-strong))'
                    : 'color-mix(in srgb, var(--accent) 10%, var(--surface-strong))',
              color:
                notice.kind === 'error'
                  ? 'var(--danger)'
                  : notice.kind === 'success'
                    ? 'var(--success)'
                    : 'var(--text-primary)',
            }}
            role="status"
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice">
              <X size={13} />
            </button>
          </div>
        )}

        {/* Master-Detail Body */}
        {loading ? (
          <div className="flex flex-1 items-center justify-center gap-2 bg-[var(--surface-strong)] text-xs text-[var(--text-muted)]">
            <Loader2 size={16} className="animate-spin" /> Loading connectors…
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col md:flex-row">
            {/* Left Directory Rail — solid opaque sunken surface */}
            <aside className="flex w-full flex-shrink-0 flex-col border-b border-[var(--border)] bg-[var(--surface-sunken)] md:w-72 md:border-b-0 md:border-r">
              <div className="space-y-2 border-b border-[var(--border)] p-3">
                <div className="relative">
                  <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    aria-label="Search apps"
                    className="field py-1.5 pl-8 text-xs"
                    placeholder="Search apps or actions…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {CATEGORIES.map((cat) => {
                    const active = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                          active
                            ? 'bg-indigo-600 text-white'
                            : 'text-[var(--text-secondary)] hover:bg-tint/[0.06] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2">
                {filteredToolkits.length === 0 ? (
                  <div className="px-3 py-8 text-center text-xs text-[var(--text-muted)]">
                    No apps match &ldquo;{search || category}&rdquo;.
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    {filteredToolkits.map((tk) => {
                      const isSelected = selectedToolkit?.slug === tk.slug;
                      const conn = connectionsByToolkit.get(tk.slug);
                      const isConnected = conn?.status === 'ACTIVE';
                      const isPending = conn?.status === 'INITIATED';
                      const actCount = (actionsByToolkit[tk.slug] || tk.actions || []).length;
                      return (
                        <button
                          key={tk.slug}
                          type="button"
                          onClick={() => {
                            setSelectedSlug(tk.slug);
                            setActionSearch('');
                            setPendingAuth(null);
                            setNotice(null);
                          }}
                          className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                            isSelected
                              ? 'bg-[var(--surface-strong)] text-[var(--text-primary)] shadow-[0_1px_3px_rgba(15,23,42,0.08)] ring-1 ring-[var(--border-strong)]'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--surface-strong)]/60 hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <AppLogo slug={tk.slug} logoUrl={tk.logo} size={32} framed />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="truncate text-[12.5px] font-semibold">{tk.name}</span>
                              {isConnected ? (
                                <CheckCircle2 size={13} className="flex-shrink-0 text-[var(--success)]" aria-label="Connected" />
                              ) : isPending ? (
                                <Clock size={13} className="flex-shrink-0 text-amber-500" aria-label="Authorization incomplete" />
                              ) : null}
                            </div>
                            <p className="truncate text-[10.5px] text-[var(--text-muted)] tabular-nums">
                              {tk.category}
                              {actCount > 0 ? ` · ${actCount} action${actCount === 1 ? '' : 's'}` : ''}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </aside>

            {/* Right Detail Pane — full smooth vertical scroll (header + auth + actions scroll together) */}
            <section className="min-w-0 flex-1 overflow-y-auto bg-[var(--surface-strong)]">
              {!selectedToolkit ? (
                <div className="flex h-full items-center justify-center p-6 text-xs text-[var(--text-muted)]">
                  Select an application on the left to authenticate or browse its actions.
                </div>
              ) : (
                <div className="flex flex-col">
                  {/* Selected App Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface-strong)] px-5 py-4">
                    <div className="flex min-w-0 items-start gap-3">
                      <AppLogo slug={selectedToolkit.slug} logoUrl={selectedToolkit.logo} size={42} framed />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
                            {selectedToolkit.name}
                          </h3>
                          {selectedConnected && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-[var(--success)]">
                              <CheckCircle2 size={12} /> Connected
                            </span>
                          )}
                          {selectedPending && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/12 px-2 py-0.5 text-[11px] font-medium text-amber-600">
                              <Clock size={12} /> Authorization Incomplete
                            </span>
                          )}
                          {selectedFailed && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/12 px-2 py-0.5 text-[11px] font-medium text-[var(--danger)]">
                              <AlertCircle size={12} /> {selectedStatus === 'EXPIRED' ? 'Expired' : 'Auth Failed'}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                          {selectedToolkit.category} · {(selectedToolkit.auth_schemes || ['OAUTH2']).join(' / ')}
                          {selectedConnected && selectedConn?.account_label ? ` · ${selectedConn.account_label}` : ''}
                        </p>
                        <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-[var(--text-secondary)]">
                          {selectedToolkit.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-shrink-0 items-center gap-2">
                      {selectedConnected && selectedConn ? (
                        <button
                          type="button"
                          className="btn-ghost flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs text-[var(--danger)]"
                          disabled={busyToolkit === selectedToolkit.slug}
                          onClick={() => void disconnect(selectedConn)}
                        >
                          {busyToolkit === selectedToolkit.slug ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Unplug size={12} />
                          )}
                          Disconnect
                        </button>
                      ) : (
                        <>
                          {selectedConn && (
                            <button
                              type="button"
                              className="btn-ghost flex items-center gap-1 whitespace-nowrap px-2.5 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--danger)]"
                              disabled={busyToolkit === selectedToolkit.slug}
                              onClick={() => void disconnect(selectedConn)}
                              title="Remove incomplete connection attempt"
                            >
                              <X size={12} />
                              Cancel
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn-primary flex items-center gap-1.5 whitespace-nowrap px-3.5 py-1.5 text-xs"
                            disabled={busyToolkit === selectedToolkit.slug || !status?.configured}
                            title={
                              !status?.configured
                                ? 'Save your Connector API key above first'
                                : `Authenticate ${selectedToolkit.name}`
                            }
                            onClick={() => {
                              if (authMode === 'apikey') {
                                void submitApiKeyConnect(selectedToolkit.slug);
                              } else {
                                void startOAuthConnect(selectedToolkit.slug);
                              }
                            }}
                          >
                            {busyToolkit === selectedToolkit.slug ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : authMode === 'apikey' ? (
                              <KeyRound size={12} />
                            ) : (
                              <Link2 size={12} />
                            )}
                            {selectedPending || selectedFailed
                              ? `Reconnect ${selectedToolkit.name}`
                              : `Connect ${selectedToolkit.name}`}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Real Authentication & Configuration Panel (shown when not yet ACTIVE) */}
                  {!selectedConnected && status?.configured && (
                    <div className="border-b border-[var(--border)] bg-[var(--surface-sunken)] px-5 py-3">
                      {/* Optional Auth Method Switcher when app supports API Key as well */}
                      {supportsApiKey && (
                        <div className="mb-3 flex items-center gap-2 text-[11px]">
                          <span className="font-medium text-[var(--text-muted)]">Authentication method:</span>
                          <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface-strong)] p-0.5">
                            <button
                              type="button"
                              onClick={() => setAuthMode('oauth')}
                              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                authMode === 'oauth'
                                  ? 'bg-indigo-600 text-white'
                                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              OAuth Sign-In
                            </button>
                            <button
                              type="button"
                              onClick={() => setAuthMode('apikey')}
                              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                authMode === 'apikey'
                                  ? 'bg-indigo-600 text-white'
                                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              API Key / Token
                            </button>
                          </div>
                        </div>
                      )}

                      {authMode === 'apikey' ? (
                        <div className="flex flex-wrap items-center gap-2.5">
                          <div className="flex-1 min-w-[220px]">
                            <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                              {selectedToolkit.name} API Key or Access Token
                            </label>
                            <input
                              type="password"
                              className="field py-1.5 text-xs"
                              placeholder={`Paste your ${selectedToolkit.name} secret API key…`}
                              value={appApiKey}
                              onChange={(e) => setAppApiKey(e.target.value)}
                            />
                          </div>
                          <button
                            type="button"
                            className="btn-primary mt-5 flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
                            disabled={!appApiKey.trim() || busyToolkit === selectedToolkit.slug}
                            onClick={() => void submitApiKeyConnect(selectedToolkit.slug)}
                          >
                            {busyToolkit === selectedToolkit.slug ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <ShieldCheck size={13} />
                            )}
                            Save &amp; Connect
                          </button>
                        </div>
                      ) : activePendingUrl ? (
                        <div className="flex flex-col gap-2.5 rounded-xl border border-indigo-500/30 bg-[var(--surface-strong)] p-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[var(--text-primary)]">
                                Complete {selectedToolkit.name} Sign-In
                              </p>
                              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                                1. Open the external authorization page · 2. Approve permissions · 3. Return here and verify.
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <a
                                href={activePendingUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
                              >
                                Continue to {selectedToolkit.name} Sign-In
                                <ExternalLink size={12} />
                              </a>
                              <button
                                type="button"
                                className="btn-ghost inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                                disabled={verifying}
                                onClick={() => void verifyConnection(selectedToolkit.slug)}
                              >
                                {verifying ? (
                                  <Loader2 size={12} className="animate-spin" />
                                ) : (
                                  <ShieldCheck size={12} />
                                )}
                                Verify Connection
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : selectedPending ? (
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-[var(--surface-strong)] p-3 text-xs">
                          <div className="min-w-0">
                            <p className="font-semibold text-[var(--text-primary)]">
                              Previous sign-in for {selectedToolkit.name} was not completed
                            </p>
                            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                              Click <strong>Reconnect {selectedToolkit.name}</strong> above to generate a fresh sign-in link, or verify if you just finished authorizing.
                            </p>
                          </div>
                          <button
                            type="button"
                            className="btn-ghost inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                            disabled={verifying}
                            onClick={() => void verifyConnection(selectedToolkit.slug)}
                          >
                            {verifying ? <Loader2 size={12} className="animate-spin" /> : <ShieldCheck size={12} />}
                            Verify Status
                          </button>
                        </div>
                      ) : (
                        <p className="text-[11.5px] text-[var(--text-secondary)]">
                          Click <strong>Connect {selectedToolkit.name}</strong> to sign in with your external account and authorize workflow actions. Connections are only marked active after external sign-in is verified.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Slim Sticky Actions Filter Bar */}
                  <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface-sunken)] px-5 py-2.5">
                    <span className="text-[11.5px] font-semibold text-[var(--text-secondary)] tabular-nums">
                      Available Actions ({activeActions.length})
                    </span>
                    <div className="relative w-56">
                      <Search size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                      <input
                        aria-label="Filter actions"
                        className="field py-1 pl-7 text-xs"
                        placeholder="Filter actions…"
                        value={actionSearch}
                        onChange={(e) => setActionSearch(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Actions List (scrolls seamlessly with the right pane) */}
                  <div className="divide-y divide-[var(--border)] bg-[var(--surface-strong)]">
                    {loadingActionsSlug === selectedToolkit.slug ? (
                      <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--text-muted)]">
                        <Loader2 size={14} className="animate-spin" /> Loading {selectedToolkit.name} actions…
                      </div>
                    ) : activeActions.length === 0 ? (
                      <div className="px-6 py-12 text-center text-xs text-[var(--text-muted)]">
                        {actionSearch
                          ? `No ${selectedToolkit.name} actions match "${actionSearch}".`
                          : `No actions loaded yet for ${selectedToolkit.name}.`}
                      </div>
                    ) : (
                      activeActions.map((act) => {
                        const isAttached = Boolean(attachedActions?.includes(act.slug.toUpperCase()));
                        const paramKeys = Object.keys(act.parameters?.properties || {});
                        const reqSet = new Set(act.parameters?.required || []);
                        const justAdded = addedSlug === act.slug;

                        return (
                          <div
                            key={act.slug}
                            className="flex flex-col gap-3 px-6 py-3.5 transition-colors hover:bg-[var(--surface-sunken)]/60 sm:flex-row sm:items-start sm:justify-between"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="text-[13px] font-semibold text-[var(--text-primary)]">{act.name}</span>
                                <span className="text-[10.5px] text-[var(--text-muted)]">·</span>
                                <span className={`text-[10.5px] font-medium ${act.side_effects ? 'text-amber-600' : 'text-emerald-600'}`}>
                                  {act.side_effects ? 'Write action' : 'Read-only'}
                                </span>
                              </div>
                              <p className="mt-0.5 font-mono text-[10.5px] text-[var(--text-muted)]">{act.slug}</p>
                              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">{act.description}</p>
                              {paramKeys.length > 0 && (
                                <p className="mt-1.5 font-mono text-[10.5px] text-[var(--text-muted)]">
                                  Params:{' '}
                                  {paramKeys.map((k, idx) => (
                                    <span key={k}>
                                      {idx > 0 ? ', ' : ''}
                                      <span className={reqSet.has(k) ? 'font-semibold text-[var(--text-secondary)]' : ''}>
                                        {k}
                                        {reqSet.has(k) ? '*' : ''}
                                      </span>
                                    </span>
                                  ))}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-shrink-0 items-center gap-2 sm:pt-0.5">
                              {onToggleAttachAction && (
                                <button
                                  type="button"
                                  onClick={() => onToggleAttachAction(act.slug)}
                                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                                    isAttached
                                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700'
                                      : 'border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text-secondary)] hover:border-indigo-400/50 hover:text-[var(--text-primary)]'
                                  }`}
                                >
                                  {isAttached ? <Check size={12} /> : <Plus size={12} />}
                                  {isAttached ? 'Attached to Agent' : 'Attach to Agent'}
                                </button>
                              )}
                              {onAddComposioNode && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onAddComposioNode(selectedToolkit, act);
                                    setAddedSlug(act.slug);
                                    setTimeout(() => setAddedSlug((cur) => (cur === act.slug ? null : cur)), 1600);
                                  }}
                                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                                    justAdded
                                      ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-600'
                                      : 'border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text-primary)] hover:border-indigo-400/50'
                                  }`}
                                >
                                  {justAdded ? <Check size={12} /> : <Plus size={12} />}
                                  {justAdded ? 'Added to Canvas' : 'Add Connector'}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
