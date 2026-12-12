import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { clearCaptures, deleteEndpoint, getHookUrl, listCaptures } from '../api/endpoints';
import { useCaptureStream } from '../hooks/useCaptureStream';
import MethodBadge from '../components/MethodBadge';
import RequestDetail from '../components/RequestDetail';

const METHOD_OPTIONS = ['', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'];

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

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(searchInput.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setLiveCaptures([]);
    setSelectedId(null);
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
          <span className={`sse-pill ${streamStatus === 'live' ? 'sse-live' : 'sse-reconnecting'}`}>
            <span className="sse-dot" />
            {streamStatus === 'live' ? 'Live' : 'Reconnecting'}
          </span>
        </div>

        <div className="detail-header-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={clearMutation.isPending || requests.length === 0}
            onClick={() => clearMutation.mutate()}
          >
            {clearMutation.isPending ? 'Clearing...' : 'Clear'}
          </button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={deleteMutation.isPending}
            onClick={() => deleteMutation.mutate()}
          >
            {deleteMutation.isPending ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </div>

      <section className="card hook-info-card">
        <div className="hook-row">
          <span className="hook-label">Hook URL</span>
          <code className="hook-code mono">{hookUrl}</code>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => copyText('url', hookUrl)}
          >
            {copiedTarget === 'url' ? 'Copied!' : 'Copy URL'}
          </button>
        </div>
        <div className="hook-row">
          <span className="hook-label">curl Example</span>
          <code className="hook-code mono">{curlExample}</code>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => copyText('curl', curlExample)}
          >
            {copiedTarget === 'curl' ? 'Copied!' : 'Copy curl'}
          </button>
        </div>
      </section>

      <section className="filter-bar">
        <select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          aria-label="Filter by HTTP method"
        >
          {METHOD_OPTIONS.map((m) => (
            <option key={m || 'ALL'} value={m}>
              {m || 'All Methods'}
            </option>
          ))}
        </select>

        <input
          type="search"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Search path, body, or content-type..."
          aria-label="Search captured requests"
        />

        <span className="muted-text filter-count">
          {requests.length} {requests.length === 1 ? 'request' : 'requests'}
        </span>
      </section>

      {requests.length === 0 ? (
        <div className="state-box">
          {methodFilter || debouncedQ ? (
            <p>No requests match the current filter.</p>
          ) : (
            <p>Waiting for requests... Send any HTTP request to the Hook URL above to see it live.</p>
          )}
        </div>
      ) : (
        <div className="inspector-grid">
          <div className="card request-list-panel">
            <ul className="request-list">
              {requests.map((reqItem) => {
                const isSelected = selectedRequest?._id === reqItem._id;
                return (
                  <li key={reqItem._id}>
                    <button
                      type="button"
                      className={`request-row ${isSelected ? 'selected' : ''}`}
                      onClick={() => setSelectedId(reqItem._id)}
                    >
                      <div className="request-row-top">
                        <MethodBadge method={reqItem.method} />
                        <span className="mono request-row-time">
                          {new Date(reqItem.createdAt).toLocaleTimeString()}
                        </span>
                      </div>
                      <div className="mono request-row-path">{reqItem.path}</div>
                      <div className="request-row-meta">
                        <span>{reqItem.size} B</span>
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
