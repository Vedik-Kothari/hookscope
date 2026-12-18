import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createEndpoint, deleteEndpoint, getHookUrl, listEndpoints } from '../api/endpoints';

const ENDPOINT_PRESETS = ['Stripe Billing', 'GitHub Webhooks', 'Shopify Orders', 'Auth Events'];

export default function DashboardPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [formError, setFormError] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const queryClient = useQueryClient();

  const endpointsQuery = useQuery({
    queryKey: ['endpoints'],
    queryFn: listEndpoints,
    refetchInterval: 30000,
  });

  const createMutation = useMutation({
    mutationFn: createEndpoint,
    onSuccess: endpoint => {
      navigate('/endpoints/' + endpoint._id);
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
  const visible = endpoints.filter(ep => ep.name.toLowerCase().includes(search.trim().toLowerCase()));
  const quotaPct = Math.min(100, Math.round((endpoints.length / 20) * 100));

  return (
    <div className="page-container">
      <div className="page-hero">
        <div>
          <h1>Webhook Workspace</h1>
          <p className="muted-text">
            Capture webhooks in real time, compare retries and test how senders handle failures.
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

      <div className="overview">
        <span>{endpoints.reduce((sum, ep) => sum + (ep.activity?.count || 0), 0)} retained deliveries</span>
        <span>24 hours · 200 per endpoint</span><span>1 MB per delivery</span>
      </div>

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
          <span className="subtle-text">Newest first</span>
        </div>

        <input type="search" aria-label="Search endpoints" placeholder="Find an endpoint…" value={search} onChange={e => setSearch(e.target.value)} />
        {deleteMutation.error && <p role="alert">{deleteMutation.error.message}</p>}
        {endpointsQuery.isLoading ? (
          <div className="state-box skeleton">Loading endpoints...</div>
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
            {!visible.length && <p>No endpoints match your search.</p>}
            {visible.map((ep) => {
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
                    <span>{ep.activity?.count || 0} retained</span>
                    <span>{ep.activity?.last ? 'Last ' + new Date(ep.activity.last).toLocaleString() : 'Awaiting first delivery'}</span>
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
            <p className="subtle-text">Send an example from Playground and watch it arrive in the feed.</p>
          </div>
        </div>
        <div className="workflow-step">
          <span className="step-num">3</span>
          <div>
            <h3>Filter &amp; Replay Safely</h3>
            <p className="subtle-text">Select two deliveries to compare changes or replay a synthetic payload.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
