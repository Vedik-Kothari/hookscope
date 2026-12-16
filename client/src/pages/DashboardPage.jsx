import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createEndpoint, deleteEndpoint, getHookUrl, listEndpoints } from '../api/endpoints';

const ENDPOINT_PRESETS = ['Stripe Billing', 'GitHub Webhooks', 'Shopify Orders', 'Auth Events'];

export default function DashboardPage() {
  const [name, setName] = useState('');
  const [formError, setFormError] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const queryClient = useQueryClient();

  const endpointsQuery = useQuery({
    queryKey: ['endpoints'],
    queryFn: listEndpoints,
  });

  const createMutation = useMutation({
    mutationFn: createEndpoint,
    onSuccess: () => {
      setName('');
      setFormError('');
      queryClient.invalidateQueries({ queryKey: ['endpoints'] });
    },
    onError: (err) => {
      setFormError(err.message || 'Failed to create endpoint');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteEndpoint,
    onSuccess: () => {
      setConfirmDeleteId(null);
      queryClient.invalidateQueries({ queryKey: ['endpoints'] });
    },
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setFormError('Endpoint name is required.');
      return;
    }
    if (trimmed.length > 60) {
      setFormError('Endpoint name must be at most 60 characters.');
      return;
    }
    setFormError('');
    createMutation.mutate(trimmed);
  };

  const handleCopy = async (id, token) => {
    try {
      await navigator.clipboard.writeText(getHookUrl(token));
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  const endpoints = endpointsQuery.data || [];
  const quotaPct = Math.min(100, Math.round((endpoints.length / 20) * 100));

  return (
    <div className="page-container">
      <div className="page-hero">
        <div>
          <h1>Webhook Workspace</h1>
          <p className="muted-text">
            Provision isolated capture URLs, inspect live payloads via SSE, and safely replay requests.
          </p>
        </div>

        <div className="quota-meter">
          <div className="quota-meter-top">
            <span>Endpoint Quota</span>
            <strong className="mono">{endpoints.length} / 20</strong>
          </div>
          <div className="quota-bar-track">
            <div className="quota-bar-fill" style={{ width: `${quotaPct}%` }} />
          </div>
        </div>
      </div>

      <section className="stats-strip">
        <div className="stat-card">
          <div className="stat-body">
            <span className="stat-label">Active Endpoints</span>
            <strong className="stat-value">{endpoints.length}</strong>
            <span className="stat-sub">Scoped to current session</span>
          </div>
          <span className="stat-icon" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </svg>
          </span>
        </div>

        <div className="stat-card">
          <div className="stat-body">
            <span className="stat-label">Live Transport</span>
            <strong className="stat-value">SSE Stream</strong>
            <span className="stat-sub">25s keep-alive heartbeat</span>
          </div>
          <span className="stat-icon green" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
            </svg>
          </span>
        </div>

        <div className="stat-card">
          <div className="stat-body">
            <span className="stat-label">Retention Policy</span>
            <strong className="stat-value">24h TTL</strong>
            <span className="stat-sub">Latest 200 captures / bin</span>
          </div>
          <span className="stat-icon" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
          </span>
        </div>

        <div className="stat-card">
          <div className="stat-body">
            <span className="stat-label">Ingress Protection</span>
            <strong className="stat-value">1 MB · 60/m</strong>
            <span className="stat-sub">Raw capture + SSRF replay</span>
          </div>
          <span className="stat-icon amber" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
          </span>
        </div>
      </section>

      <section className="card create-card">
        <div className="create-header">
          <h2>Create New Webhook Endpoint</h2>
          <span className="subtle-text">Generates a unique 12-character capture token</span>
        </div>

        <form className="create-form" onSubmit={handleSubmit}>
          <div className="input-wrap">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Endpoint name (e.g. Stripe Production Webhooks)"
              maxLength={60}
              aria-label="Endpoint name"
            />
            <span className="input-counter">{name.trim().length}/60</span>
          </div>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={createMutation.isPending}
          >
            {createMutation.isPending ? 'Creating...' : '+ Create Endpoint'}
          </button>
        </form>

        <div className="preset-row">
          <span className="subtle-text">Quick fill:</span>
          {ENDPOINT_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className="preset-chip"
              onClick={() => {
                setName(preset);
                setFormError('');
              }}
            >
              {preset}
            </button>
          ))}
        </div>

        {formError && <p className="error-text">{formError}</p>}
      </section>

      <section className="endpoints-section">
        <div className="section-heading-row">
          <h2>Your Endpoints ({endpoints.length})</h2>
          <span className="subtle-text">Sorted newest first</span>
        </div>

        {endpointsQuery.isLoading ? (
          <div className="state-box">Loading endpoints...</div>
        ) : endpointsQuery.isError ? (
          <div className="state-box state-error">
            <p>{endpointsQuery.error?.message || 'Failed to load endpoints.'}</p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => endpointsQuery.refetch()}
            >
              Retry
            </button>
          </div>
        ) : endpoints.length === 0 ? (
          <div className="state-box">
            <p>No endpoints yet. Pick a preset or enter a name above to generate your first webhook URL.</p>
          </div>
        ) : (
          <div className="endpoint-grid">
            {endpoints.map((ep) => {
              const hookUrl = getHookUrl(ep.token);
              const isConfirming = confirmDeleteId === ep._id;

              return (
                <article key={ep._id} className="card endpoint-card">
                  <div className="endpoint-card-top">
                    <div className="endpoint-title-block">
                      <div className="endpoint-name-row">
                        <span className="endpoint-live-dot" title="Ready to receive webhooks" />
                        <Link to={`/endpoints/${ep._id}`} className="endpoint-name">
                          {ep.name}
                        </Link>
                      </div>
                      <span className="subtle-text">
                        Created {new Date(ep.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <span className="token-chip" title="Endpoint token">
                      {ep.token}
                    </span>
                  </div>

                  <div className="hook-preview-bar">
                    <span className="hook-preview-text mono">{hookUrl}</span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-xs"
                      onClick={() => handleCopy(ep._id, ep.token)}
                    >
                      {copiedId === ep._id ? 'Copied!' : 'Copy'}
                    </button>
                  </div>

                  <div className="endpoint-card-meta">
                    <span>Accepts ALL methods</span>
                    <span>JSON · Form · Text · Binary</span>
                  </div>

                  <div className="endpoint-card-actions">
                    <div className="endpoint-card-actions-left">
                      <Link to={`/endpoints/${ep._id}`} className="btn btn-primary btn-sm">
                        Inspect Stream →
                      </Link>
                    </div>
                    {isConfirming ? (
                      <div className="confirm-group">
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={deleteMutation.isPending}
                          onClick={() => deleteMutation.mutate(ep._id)}
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setConfirmDeleteId(ep._id)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="workflow-strip" aria-label="How HookScope works">
        <div className="workflow-step">
          <span className="step-num">1</span>
          <div>
            <h3>Create a Capture URL</h3>
            <p className="subtle-text">Each endpoint gets an isolated 12-char token stored in MongoDB.</p>
          </div>
        </div>
        <div className="workflow-step">
          <span className="step-num">2</span>
          <div>
            <h3>Stream Live Over SSE</h3>
            <p className="subtle-text">Raw payloads up to 1 MB arrive instantly with zero page refreshes.</p>
          </div>
        </div>
        <div className="workflow-step">
          <span className="step-num">3</span>
          <div>
            <h3>Filter &amp; Replay Safely</h3>
            <p className="subtle-text">Search headers/bodies and forward requests with DNS-pinned SSRF protection.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
