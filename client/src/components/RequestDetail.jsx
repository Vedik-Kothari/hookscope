import { useState } from 'react';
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

export default function RequestDetail({ request }) {
  const [bodyMode, setBodyMode] = useState('tree');
  const [copiedBody, setCopiedBody] = useState(false);

  if (!request) {
    return (
      <div className="detail-empty">
        <p>Select a captured request to inspect its headers, query parameters, and body.</p>
      </div>
    );
  }

  const hasParsedJson = request.bodyParsed !== undefined;
  const formattedTimestamp = new Date(request.createdAt).toLocaleString();

  const handleCopyBody = async () => {
    try {
      const text = hasParsedJson && bodyMode === 'tree'
        ? JSON.stringify(request.bodyParsed, null, 2)
        : request.body || '';
      await navigator.clipboard.writeText(text);
      setCopiedBody(true);
      setTimeout(() => setCopiedBody(false), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="request-detail">
      <div className="detail-summary">
        <div className="detail-summary-top">
          <MethodBadge method={request.method} />
          <span className="mono detail-path">{request.path}</span>
        </div>
        <div className="detail-meta">
          <span>{formattedTimestamp}</span>
          <span>{request.size} bytes</span>
          <span>{request.contentType || 'no content-type'}</span>
          {request.ip && <span>IP: {request.ip}</span>}
        </div>
      </div>

      <section className="detail-section">
        <h3>Query Parameters</h3>
        <KeyValueTable data={request.query} emptyText="No query parameters" />
      </section>

      <section className="detail-section">
        <h3>Headers</h3>
        <KeyValueTable data={request.headers} emptyText="No headers recorded" />
      </section>

      <section className="detail-section">
        <div className="section-header">
          <h3>Body</h3>
          <div className="section-actions">
            {hasParsedJson && (
              <div className="segmented">
                <button
                  type="button"
                  className={bodyMode === 'tree' ? 'active' : ''}
                  onClick={() => setBodyMode('tree')}
                >
                  JSON Tree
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
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopyBody}>
                {copiedBody ? 'Copied!' : 'Copy Body'}
              </button>
            )}
          </div>
        </div>

        {!request.body ? (
          <p className="muted-text">(empty body)</p>
        ) : hasParsedJson && bodyMode === 'tree' ? (
          <JsonTree data={request.bodyParsed} />
        ) : (
          <pre className="raw-body mono">{request.body}</pre>
        )}
      </section>
    </div>
  );
}
