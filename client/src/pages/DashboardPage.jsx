import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createEndpoint, deleteEndpoint, getHookUrl, listEndpoints } from '../api/endpoints';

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

  return (
    <div className="page-container">
      <section className="stats-strip">
        <div className="stat-card">
          <span className="stat-label">Active Endpoints</span>
          <strong className="stat-value">{endpoints.length} / 20</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Capture Retention</span>
          <strong className="stat-value">24h TTL &middot; Latest 200</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Payload &amp; Rate Cap</span>
          <strong className="stat-value">1 MB &middot; 60 req/min</strong>
        </div>
      </section>

      <section className="card create-card">
        <div className="create-header">
          <div>
            <h1>Webhook Endpoints</h1>
            <p className="muted-text">
              Create a unique capture URL to inspect, filter, and replay incoming HTTP requests in real time.
            </p>
          </div>
          <span className="quota-pill mono">{name.trim().length} / 60</span>
        </div>

        <form className="create-form" onSubmit={handleSubmit}>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Endpoint name (e.g. Stripe Billing Events)"
            maxLength={60}
            aria-label="Endpoint name"
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={createMutation.isPending}
          >
            {createMutation.isPending ? 'Creating...' : '+ Create Endpoint'}
          </button>
        </form>
        {formError && <p className="error-text">{formError}</p>}
      </section>

      <section className="endpoints-section">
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
            <p>No endpoints yet. Create one above to generate your first webhook capture URL.</p>
          </div>
        ) : (
          <div className="endpoint-grid">
            {endpoints.map((ep) => {
              const hookUrl = getHookUrl(ep.token);
              const isConfirming = confirmDeleteId === ep._id;

              return (
                <article key={ep._id} className="card endpoint-card">
                  <div className="endpoint-card-top">
                    <Link to={`/endpoints/${ep._id}`} className="endpoint-name">
                      {ep.name}
                    </Link>
                    <span className="muted-text">
                      {new Date(ep.createdAt).toLocaleDateString()}
                    </span>
                  </div>

                  <div className="hook-preview mono">{hookUrl}</div>

                  <div className="endpoint-card-actions">
                    <Link to={`/endpoints/${ep._id}`} className="btn btn-primary btn-sm">
                      Inspect Live
                    </Link>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleCopy(ep._id, ep.token)}
                    >
                      {copiedId === ep._id ? 'Copied!' : 'Copy URL'}
                    </button>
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
                        className="btn btn-danger btn-sm"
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
    </div>
  );
}
