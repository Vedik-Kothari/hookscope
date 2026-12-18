import { protect, download, curl } from '../inspect';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { replayRequest } from '../api/endpoints';
import MethodBadge from './MethodBadge';
import JsonTree from './JsonTree';

function KeyValueTable({ data, emptyText }) {
  const entries = Object.entries(data || {}).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) {
    return <p className="muted-text">{emptyText}</p>;
  }

  return (
    <div className="table-wrap">
      <table className="kv-table">
        <thead>
          <tr>
            <th>Key</th>
            <th>Value</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([key, value]) => (
            <tr key={key}>
              <td className="mono kv-key">{key}</td>
              <td className="mono kv-val">
                {typeof value === 'string' ? value : JSON.stringify(value)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function getStatusClass(status) {
  if (status >= 200 && status < 300) return 'status-2xx';
  if (status >= 300 && status < 400) return 'status-3xx';
  return 'status-err';
}

const REPLAY_PRESETS = [
  { label: 'httpbin.org/post', url: 'https://httpbin.org/post' },
  { label: 'Test SSRF (127.0.0.1)', url: 'http://127.0.0.1:4000/hook/test' },
  { label: 'Test Metadata SSRF (169.254.169.254)', url: 'http://169.254.169.254/latest/meta-data' },
];

export default function RequestDetail({ request: original, onSelect }) {
  const cache = useQueryClient();
  const [reveal, setReveal] = useState(false);
  const safe = original && protect(original);
  const request = reveal || !original ? original : { ...original, ...safe, path: original.path };
  const [activeTab, setActiveTab] = useState('all');
  const [bodyMode, setBodyMode] = useState('tree');
  const [copiedTarget, setCopiedTarget] = useState(null);
  const [targetUrl, setTargetUrl] = useState('');
  const [replayResult, setReplayResult] = useState(null);
  const [replayError, setReplayError] = useState('');

  useEffect(() => {
    setReplayResult(null);
    setReplayError('');
  }, [request?._id]);

  const replayMutation = useMutation({
    mutationFn: ({ id, url }) => replayRequest(id, url),
    onSettled: () => {
      cache.invalidateQueries({ queryKey: ['captures', original.endpointId] });
      cache.invalidateQueries({ queryKey: ['analytics', original.endpointId] });
    },
    onSuccess: (data) => {
      setReplayError('');
      setReplayResult(data);
    },
    onError: (err) => {
      setReplayResult(null);
      setReplayError(err.message || 'Replay failed');
    },
  });

  if (!request) {
    return (
      <div className="detail-empty">
        <p>Select a captured request to inspect its headers, query parameters, body, and replay options.</p>
      </div>
    );
  }

  const handleReplay = (e) => {
    e.preventDefault();
    const trimmed = targetUrl.trim();
    if (!trimmed) {
      setReplayError('Enter a target http/https URL.');
      return;
    }
    setReplayError('');
    if (!window.confirm('Send the original body to ' + trimmed + '? Check for private data first. Display masking does not change the original.')) return;
    replayMutation.mutate({ id: request._id, url: trimmed });
  };

  const hasParsedJson = request.bodyParsed !== undefined;
  const formattedTimestamp = new Date(request.createdAt).toLocaleString();
  const queryCount = Object.keys(request.query || {}).length;
  const headerCount = Object.keys(request.headers || {}).length;

  const copyText = async (target, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      setTimeout(() => setCopiedTarget((prev) => (prev === target ? null : prev)), 1500);
    } catch {
      setCopiedTarget('failed');
    }
  };

  const bodyTextForCopy = hasParsedJson && bodyMode !== 'raw'
    ? JSON.stringify(safe.bodyParsed, null, 2)
    : safe.body || '';

  const showBody = activeTab === 'all' || activeTab === 'body';
  const showQuery = activeTab === 'all' || activeTab === 'query';
  const showHeaders = activeTab === 'all' || activeTab === 'headers';
  const showReplay = activeTab === 'all' || activeTab === 'replay';

  return (
    <div className="request-detail">
      <div className="detail-summary">
        <div className="detail-summary-top">
          <div className="detail-summary-left">
            <MethodBadge method={request.method} />
            <span className="mono detail-path">{request.path}</span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-xs mono"
            onClick={() => copyText('reqId', request._id)}
            title="Copy capture ID"
          >
            {copiedTarget === 'reqId' ? 'Copied ID!' : `ID: ${request._id.slice(-8)}`}
          </button>
        </div>

        <div className="detail-meta-grid">
          <span className="meta-chip">{formattedTimestamp}</span>
          <span className="meta-chip">{request.size} bytes</span>
          <span className="meta-chip">{request.contentType || 'no content-type'}</span>
          {request.ip && <span className="meta-chip">IP: {request.ip}</span>}
        </div>
      </div>

      <div className="fields utilities">
        <span>{request.signature || 'Not configured'} · HTTP {request.responseStatus || 200} · {request.delayMs || 0} ms configured</span>
        {request.duplicateOf && <button className="btn btn-secondary btn-xs" onClick={() => onSelect(request.duplicateOf)}>Potential duplicate of {request.duplicateOf.slice(-8)}</button>}
        <button className="btn btn-secondary btn-xs" onClick={() => setReveal(!reveal)}>{reveal ? 'Mask values' : 'Reveal values'}</button>
        <button className="btn btn-secondary btn-xs" onClick={() => copyText('curl', curl(original))}>{copiedTarget === 'curl' ? 'Copied' : 'Copy safe cURL'}</button>
        <button className="btn btn-secondary btn-xs" onClick={() => download([original])}>Export JSON</button>
        <small>Common secrets masked on copy and export. Originals stored. Check free text before sharing.</small>
        {copiedTarget === 'failed' && <span role="alert">Clipboard unavailable</span>}
      </div>
      <div className="inspector-tabs" role="group" aria-label="Request inspector sections">
        <button
          type="button"
          aria-pressed={activeTab === 'all'}
          className={`inspector-tab ${activeTab === 'all' ? 'active' : ''}`}
          onClick={() => setActiveTab('all')}
        >
          All Sections
        </button>
        <button
          type="button"
          aria-pressed={activeTab === 'body'}
          className={`inspector-tab ${activeTab === 'body' ? 'active' : ''}`}
          onClick={() => setActiveTab('body')}
        >
          Body
        </button>
        <button
          type="button"
          aria-pressed={activeTab === 'headers'}
          className={`inspector-tab ${activeTab === 'headers' ? 'active' : ''}`}
          onClick={() => setActiveTab('headers')}
        >
          Headers ({headerCount})
        </button>
        <button
          type="button"
          aria-pressed={activeTab === 'query'}
          className={`inspector-tab ${activeTab === 'query' ? 'active' : ''}`}
          onClick={() => setActiveTab('query')}
        >
          Query ({queryCount})
        </button>
        <button
          type="button"
          aria-pressed={activeTab === 'replay'}
          className={`inspector-tab ${activeTab === 'replay' ? 'active' : ''}`}
          onClick={() => setActiveTab('replay')}
        >
          Replay
        </button>
      </div>

      {showBody && (
        <section className="detail-section">
          <div className="section-header">
            <h3>Payload Body</h3>
            <div className="section-actions">
              {hasParsedJson && (
                <div className="segmented">
                  <button
                    type="button"
                    className={bodyMode === 'tree' ? 'active' : ''}
                    onClick={() => setBodyMode('tree')}
                  >
                    Tree
                  </button>
                  <button
                    type="button"
                    className={bodyMode === 'pretty' ? 'active' : ''}
                    onClick={() => setBodyMode('pretty')}
                  >
                    Pretty
                  </button>
                  <button
                    type="button"
                    className={bodyMode === 'raw' ? 'active' : ''}
                    onClick={() => setBodyMode('raw')}
                  >
                    Raw
                  </button>
                </div>
              )}
              {request.body && (
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => copyText('body', bodyTextForCopy)}
                >
                  {copiedTarget === 'body' ? 'Copied!' : 'Copy Body'}
                </button>
              )}
            </div>
          </div>

          {!request.body ? (
            <p className="muted-text">(empty body)</p>
          ) : hasParsedJson && bodyMode === 'tree' ? (
            <JsonTree data={request.bodyParsed} />
          ) : hasParsedJson && bodyMode === 'pretty' ? (
            <pre className="raw-body mono">{JSON.stringify(request.bodyParsed, null, 2)}</pre>
          ) : (
            <pre className="raw-body mono">{request.body}</pre>
          )}
        </section>
      )}

      {showQuery && (
        <section className="detail-section">
          <h3>Query Parameters ({queryCount})</h3>
          <KeyValueTable data={request.query} emptyText="No query parameters" />
        </section>
      )}

      {showHeaders && (
        <section className="detail-section">
          <h3>Headers ({headerCount})</h3>
          <KeyValueTable data={request.headers} emptyText="No headers recorded" />
        </section>
      )}

      {showReplay && (
        <section className="detail-section replay-card">
          <div className="section-header">
            <h3>Replay Request</h3>
            <span className="subtle-text">SSRF-protected · DNS pinned · No redirects · 5s timeout</span>
          </div>
          <p className="subtle-text">Public HTTP(S) on default ports only. No query, credentials or redirects. Review the original body before sending.</p>
          <form className="replay-form" onSubmit={handleReplay}>
            <input
              type="text"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder="https://httpbin.org/post"
              aria-label="Replay target URL"
            />
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={replayMutation.isPending}
            >
              {replayMutation.isPending ? 'Replaying...' : 'Replay →'}
            </button>
          </form>

          <div className="replay-presets">
            <span className="subtle-text">Try:</span>
            {REPLAY_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                className="preset-chip"
                onClick={() => {
                  setTargetUrl(preset.url);
                  setReplayError('');
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {request.replays?.length > 0 && <div className="history">
            <h3>Recent attempts</h3>
            {[...request.replays].reverse().map((item, i) => <details key={i}>
              <summary>{new Date(item.at).toLocaleString()} · {item.method} {item.target} · {item.status || item.error} · {item.outcome} · {item.durationMs} ms</summary>
              <pre className="raw-body">{item.preview || 'No preview'}</pre>
            </details>)}
          </div>}
          {replayError && <p className="error-text">{replayError}</p>}
          {replayResult && (
            <div className="replay-result">
              <div className="replay-result-meta">
                <span className={`status-pill mono ${getStatusClass(replayResult.status)}`}>
                  {replayResult.status} {replayResult.statusText}
                </span>
                <span className="muted-text mono">{replayResult.targetUrl}</span>
                <span className="muted-text mono">{replayResult.durationMs} ms</span>
              </div>
              {replayResult.body && (
                <pre className="raw-body mono">{replayResult.body}</pre>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
