import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  clearCaptures,
  deleteEndpoint,
  getHookUrl,
  listCaptures,
  sendTestWebhook,
  TEST_WEBHOOK_PRESETS,
} from '../api/endpoints';
import { useCaptureStream } from '../hooks/useCaptureStream';
import MethodBadge from '../components/MethodBadge';
import RequestDetail from '../components/RequestDetail';

import Analytics from '../components/Analytics';
import Settings from '../components/Settings';
import Playground from '../components/Playground';
import Comparison from '../components/Comparison';
import { download, protect } from '../inspect';

const METHOD_PILLS = ['', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

function matchesFilters(reqItem, method, q) {
  if (method && reqItem.method?.toUpperCase() !== method.toUpperCase()) {
    return false;
  }
  const needle = q.trim().toLowerCase();
  if (!needle) {
    return true;
  }
  return (
    (reqItem.path || '').toLowerCase().includes(needle) ||
    (reqItem.body || '').toLowerCase().includes(needle) ||
    (reqItem.contentType || '').toLowerCase().includes(needle) ||
    (reqItem.method || '').toLowerCase().includes(needle)
  );
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatRelativeTime(iso) {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 5) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(iso).toLocaleDateString();
}

export default function EndpointDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [methodFilter, setMethodFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  useEffect(() => {
    function shortcut(e) {
      if (e.key === '/' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.target.matches('input, textarea, select')) {
        e.preventDefault();
        document.getElementById('capture-search')?.focus();
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  const [panel, setPanel] = useState('Feed');
  const [checked, setChecked] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [copiedTarget, setCopiedTarget] = useState(null);
  const [presetKey, setPresetKey] = useState('invoice');
  const [testError, setTestError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(searchInput.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setPanel('Feed');
    setChecked([]);
    setSelectedId(null);
    setConfirmDelete(false);
    setTestError('');
  }, [id]);

  const capturesQuery = useInfiniteQuery({
    queryKey: ['captures', id, { method: methodFilter, q: debouncedQ }],
    queryFn: ({ pageParam }) =>
      listCaptures({
        id,
        limit: 50,
        before: pageParam,
        method: methodFilter || undefined,
        q: debouncedQ || undefined,
      }),
    initialPageParam: undefined,
    refetchInterval: 60000,
    gcTime: 30000,
    getNextPageParam: (lastPage) => lastPage.nextCursor || undefined,
  });

  const [loadedEndpoint, setLoadedEndpoint] = useState(null);
  useEffect(() => {
    if (capturesQuery.isSuccess) setLoadedEndpoint(id);
  }, [id, capturesQuery.isSuccess]);

  const handleSseCapture = useCallback((capture) => {
    // Keep a single source of truth so refetches can evict expired or cleared rows.
    if (matchesFilters(capture, methodFilter, debouncedQ)) {
      const queryKey = ['captures', id, { method: methodFilter, q: debouncedQ }];
      // A GET started before this event could otherwise replace it with an older snapshot.
      if (queryClient.isFetching({ queryKey })) {
        queryClient.cancelQueries({ queryKey });
        queryClient.invalidateQueries({ queryKey });
      }
      queryClient.setQueryData(queryKey, old => {
        if (!old || old.pages.some(page => page.requests.some(row => row._id === capture._id))) return old;
        const [first, ...rest] = old.pages;
        return { ...old, pages: [{ ...first, requests: [capture, ...first.requests].slice(0, 200) }, ...rest] };
      });
    }
    queryClient.invalidateQueries({ queryKey: ['analytics', id] });
  }, [queryClient, id, methodFilter, debouncedQ]);

  const handleSseReconnect = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['analytics', id] });
    queryClient.invalidateQueries({ queryKey: ['captures', id] });
    queryClient.invalidateQueries({ queryKey: ['endpoints'] });
  }, [id, queryClient]);

  const streamStatus = useCaptureStream({
    endpointId: id,
    enabled: loadedEndpoint === id && !capturesQuery.isError,
    onCapture: handleSseCapture,
    onReconnect: handleSseReconnect,
  });

  const testMutation = useMutation({
    mutationFn: ({ token, preset }) => sendTestWebhook(token, preset),
    onSuccess: () => setTestError(''),
    onError: (err) => setTestError(err.message || 'Could not send test webhook'),
  });

  const clearMutation = useMutation({
    mutationFn: () => clearCaptures(id),
    onSuccess: () => {
      setChecked([]);
      setPanel('Feed');
      queryClient.invalidateQueries({ queryKey: ['analytics', id] });
      setSelectedId(null);
      queryClient.invalidateQueries({ queryKey: ['captures', id] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteEndpoint(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['endpoints'] });
      navigate('/');
    },
  });

  const endpoint = capturesQuery.data?.pages?.[0]?.endpoint;

  const requests = useMemo(() => {
    const seen = new Set();
    const merged = [];

    const pages = capturesQuery.data?.pages || [];
    for (const page of pages) {
      for (const item of page.requests || []) {
        if (!seen.has(item._id)) {
          seen.add(item._id);
          merged.push(item);
        }
      }
    }

    return merged.sort((a,b) => b.createdAt.localeCompare(a.createdAt) || b._id.localeCompare(a._id)).slice(0, 200);
  }, [capturesQuery.data]);

  const selected = checked.map(key => requests.find(row => row._id === key)).filter(Boolean);
  function toggle(key) {
    setChecked(checked.includes(key) ? checked.filter(item => item !== key) : [...checked, key]);
  }
  function selectPrevious(key) {
    if (requests.some(row => row._id === key)) setSelectedId(key);
    else window.alert('Load older deliveries or clear filters. This match may have expired.');
  }

  const telemetry = useMemo(() => {
    const totalBytes = requests.reduce((sum, r) => sum + (r.size || 0), 0);
    const methods = new Set(requests.map((r) => r.method));
    const latest = requests[0]?.createdAt ? formatRelativeTime(requests[0].createdAt) : '—';
    return {
      count: requests.length,
      totalBytes: formatBytes(totalBytes),
      uniqueMethods: methods.size,
      latest,
    };
  }, [requests]);

  const selectedRequest = useMemo(() => {
    if (requests.length === 0) return null;
    if (selectedId) {
      const found = requests.find((r) => r._id === selectedId);
      if (found) return found;
    }
    return requests[0];
  }, [requests, selectedId]);

  const hookUrl = endpoint ? getHookUrl(endpoint.token) : '';
  const curlExample = hookUrl
    ? `curl -X POST "${hookUrl}" -H "Content-Type: application/json" -d '{"event":"webhook.test","ok":true}'`
    : '';

  const copyText = async (target, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      setTimeout(() => setCopiedTarget((prev) => (prev === target ? null : prev)), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  if (capturesQuery.isLoading) {
    return (
      <div className="page-container">
        <div className="state-box skeleton">Loading endpoint captures...</div>
      </div>
    );
  }

  if (capturesQuery.isError) {
    return (
      <div className="page-container">
        <div className="state-box state-error">
          <p>{capturesQuery.error?.message || 'Failed to load endpoint.'}</p>
          <div className="error-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => capturesQuery.refetch()}
            >
              Retry
            </button>
            <Link to="/" className="btn btn-primary">
              Back to Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      <div className="detail-header-bar">
        <div className="detail-title-group">
          <Link to="/" className="back-link">
            ← Endpoints
          </Link>
          <h1>{endpoint?.name || 'Endpoint'}</h1>
          {endpoint && <span className="token-chip">{endpoint.token}</span>}
          <span className={`sse-pill ${streamStatus === 'live' ? 'sse-live' : 'sse-reconnecting'}`}>
            <span className="sse-dot" />
            {streamStatus === 'live' ? 'Live SSE' : 'Reconnecting'}
          </span>
        </div>

        <div className="detail-header-actions">
          {endpoint && (
            <div className="playground-group">
              <select
                className="playground-select"
                value={presetKey}
                onChange={(e) => setPresetKey(e.target.value)}
                aria-label="Test webhook payload preset"
              >
                {Object.entries(TEST_WEBHOOK_PRESETS).map(([key, cfg]) => (
                  <option key={key} value={key}>
                    {cfg.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={testMutation.isPending}
                onClick={() => testMutation.mutate({ token: endpoint.token, preset: presetKey })}
              >
                {testMutation.isPending ? 'Sending...' : 'Send Test'}
              </button>
            </div>
          )}

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={clearMutation.isPending || requests.length === 0}
            onClick={() => window.confirm('Clear every capture, including filtered results and replay history?') && clearMutation.mutate()}
          >
            {clearMutation.isPending ? 'Clearing...' : 'Clear'}
          </button>

          {confirmDelete ? (
            <div className="confirm-group">
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate()}
              >
                {deleteMutation.isPending ? 'Deleting...' : 'Confirm Delete'}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setConfirmDelete(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => setConfirmDelete(true)}
            >
              Delete
            </button>
          )}
        </div>
      </div>

      {testError && <p className="error-text">{testError}</p>}

      {(clearMutation.error || deleteMutation.error) && <p role="alert">{(clearMutation.error || deleteMutation.error).message}</p>}
      {testMutation.data && <span role="status">Last quick test · HTTP {testMutation.data.status} · {testMutation.data.ms} ms</span>}
      <section className="hook-info-grid">
        <div className="hook-box">
          <div className="hook-box-head">
            <span className="hook-label">Webhook Capture URL</span>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => copyText('url', hookUrl)}
            >
              {copiedTarget === 'url' ? 'Copied!' : 'Copy URL'}
            </button>
          </div>
          <code className="hook-code mono">{hookUrl}</code>
        </div>

        <div className="hook-box">
          <div className="hook-box-head">
            <span className="hook-label">cURL Quick Test</span>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => copyText('curl', curlExample)}
            >
              {copiedTarget === 'curl' ? 'Copied!' : 'Copy cURL'}
            </button>
          </div>
          <code className="hook-code mono">{curlExample}</code>
        </div>
      </section>

      <div className="fields tools" aria-label="Endpoint tools">
        {['Feed', 'Playground', 'Response', 'Analytics', 'Compare'].map(name =>
          <button key={name} aria-pressed={panel === name} className={'inspector-tab ' + (panel === name ? 'active' : '')}
            onClick={() => setPanel(name)}>{name}</button>)}
        <span className="subtle-text">HTTP {endpoint.response?.status || 200} · {endpoint.response?.delayMs || 0} ms</span>
      </div>
      <div hidden={panel !== 'Playground'}><Playground key={id} token={endpoint.token} /></div>
      {panel === 'Response' && <Settings endpoint={endpoint} />}
      {panel === 'Analytics' && <Analytics id={id} />}
      {panel === 'Compare' && (selected.length === 2 ? <Comparison selected={selected} /> :
        <p className="tool">Check two rows below to compare them in selection order.</p>)}
      <div className="fields selection">
        <small>{telemetry.count} visible · {telemetry.totalBytes} · {telemetry.uniqueMethods} methods · Latest {telemetry.latest}</small>
        {checked.length > 0 && <>
          <button className="btn btn-secondary btn-xs" disabled={selected.length !== 2} onClick={() => setPanel('Compare')}>Compare two</button>
          <button className="btn btn-secondary btn-xs" disabled={!selected.length} onClick={() => download(selected)}>Export selected ({selected.length})</button>
          <button className="btn btn-ghost btn-xs" onClick={() => setChecked([])}>Deselect</button>
        </>}
      </div>

      <section className="filter-bar">
        <div className="method-pills" role="group" aria-label="Filter by HTTP method">
          {METHOD_PILLS.map((m) => (
            <button
              key={m || 'ALL'}
              type="button"
              className={`method-pill-btn ${methodFilter === m ? 'active' : ''}`}
              onClick={() => setMethodFilter(m)}
            >
              {m || 'ALL'}
            </button>
          ))}
        </div>

        <input
          type="search"
          id="capture-search"
          maxLength={200}
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Search path, body or type (/)"
          aria-label="Search captured requests"
        />

        {(methodFilter || searchInput) && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setMethodFilter('');
              setSearchInput('');
            }}
          >
            Reset Filters
          </button>
        )}
      </section>

      {requests.length === 0 ? (
        <div className="state-box">
          {methodFilter || debouncedQ ? (
            <p>No requests match the current filter.</p>
          ) : (
            <>
              <p>Send a sample below or open Playground to edit a payment, compare retries and simulate HTTP 500.</p>
              {endpoint && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={testMutation.isPending}
                  onClick={() => testMutation.mutate({ token: endpoint.token, preset: presetKey })}
                >
                  {testMutation.isPending ? 'Sending...' : 'Send sample now'}
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="inspector-grid">
          <div className="card request-list-panel">
            <div className="list-panel-header">
              <span>Live Feed</span>
              <span>{requests.length} captured</span>
            </div>
            <ul className="request-list">
              {requests.map((reqItem) => {
                const isSelected = selectedRequest?._id === reqItem._id;
                const queryKeys = Object.keys(reqItem.query || {});
                return (
                  <li key={reqItem._id} className="delivery">
                    <input type="checkbox" aria-label={'Select ' + reqItem._id.slice(-8)} checked={checked.includes(reqItem._id)} onChange={() => toggle(reqItem._id)} />
                    <button
                      type="button"
                      className={`request-row ${isSelected ? 'selected' : ''}`}
                      onClick={() => setSelectedId(reqItem._id)}
                    >
                      <div className="request-row-top">
                        <MethodBadge method={reqItem.method} />
                        <span
                          className="mono request-row-time"
                          title={new Date(reqItem.createdAt).toLocaleString()}
                        >
                          {formatRelativeTime(reqItem.createdAt)}
                        </span>
                      </div>
                      <div className="mono request-row-path">
                        <span>{reqItem.path}</span>
                        {queryKeys.length > 0 && (
                          <span className="query-count-chip">+{queryKeys.length} query</span>
                        )}
                      </div>
                      {reqItem.body && (
                        <div className="mono request-row-snippet">{protect(reqItem).body.slice(0, 130)}</div>
                      )}
                      <div className="request-row-meta">
                        <span>{formatBytes(reqItem.size || 0)}</span>
                        <span>HTTP {reqItem.responseStatus || 200}</span>
                        {reqItem.duplicateOf && <span className="duplicate">Potential duplicate</span>}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>

            {capturesQuery.hasNextPage && (
              <div className="load-more-wrap">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={capturesQuery.isFetchingNextPage}
                  onClick={() => capturesQuery.fetchNextPage()}
                >
                  {capturesQuery.isFetchingNextPage ? 'Loading...' : 'Load older'}
                </button>
              </div>
            )}
          </div>

          <div className="card request-detail-panel">
            <RequestDetail key={selectedRequest?._id} request={selectedRequest} onSelect={selectPrevious} />
          </div>
        </div>
      )}
    </div>
  );
}
