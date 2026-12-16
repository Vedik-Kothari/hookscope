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
  const [liveCaptures, setLiveCaptures] = useState([]);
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
    setLiveCaptures([]);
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
    getNextPageParam: (lastPage) => lastPage.nextCursor || undefined,
  });

  const handleSseCapture = useCallback((capture) => {
    setLiveCaptures((prev) => {
      if (prev.some((item) => item._id === capture._id)) {
        return prev;
      }
      return [capture, ...prev].slice(0, 200);
    });
  }, []);

  const handleSseReconnect = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['captures', id] });
  }, [id, queryClient]);

  const streamStatus = useCaptureStream({
    endpointId: id,
    enabled: !capturesQuery.isError,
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
      setLiveCaptures([]);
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

    for (const item of liveCaptures) {
      if (!seen.has(item._id) && matchesFilters(item, methodFilter, debouncedQ)) {
        seen.add(item._id);
        merged.push(item);
      }
    }

    const pages = capturesQuery.data?.pages || [];
    for (const page of pages) {
      for (const item of page.requests || []) {
        if (!seen.has(item._id)) {
          seen.add(item._id);
          merged.push(item);
        }
      }
    }

    return merged;
  }, [liveCaptures, capturesQuery.data, methodFilter, debouncedQ]);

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
        <div className="state-box">Loading endpoint captures...</div>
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
            onClick={() => clearMutation.mutate()}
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

      <section className="telemetry-bar" aria-label="Capture telemetry">
        <div className="telemetry-item">
          <span>Visible Captures</span>
          <strong>{telemetry.count}</strong>
        </div>
        <div className="telemetry-item">
          <span>Total Payload</span>
          <strong>{telemetry.totalBytes}</strong>
        </div>
        <div className="telemetry-item">
          <span>Methods Seen</span>
          <strong>{telemetry.uniqueMethods}</strong>
        </div>
        <div className="telemetry-item">
          <span>Latest Event</span>
          <strong>{telemetry.latest}</strong>
        </div>
      </section>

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
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Search path, JSON payload, or content-type..."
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
              <p>Listening for incoming webhooks... Send any HTTP request to the capture URL above.</p>
              {endpoint && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={testMutation.isPending}
                  onClick={() => testMutation.mutate({ token: endpoint.token, preset: presetKey })}
                >
                  {testMutation.isPending ? 'Sending...' : 'Send Sample Payload Now'}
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
                  <li key={reqItem._id}>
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
                        <div className="mono request-row-snippet">{reqItem.body}</div>
                      )}
                      <div className="request-row-meta">
                        <span>{formatBytes(reqItem.size || 0)}</span>
                        <span>{reqItem.contentType || 'no content-type'}</span>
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
            <RequestDetail request={selectedRequest} />
          </div>
        </div>
      )}
    </div>
  );
}
