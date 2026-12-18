import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from '../api/endpoints';
import { getOwnerId } from '../api/ownerId';

export default function Layout({ children }) {
  const location = useLocation();
  const [copiedSession, setCopiedSession] = useState(false);
  const ownerId = getOwnerId();
  const shortOwner = ownerId.slice(0, 8);

  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    refetchInterval: 30000,
    retry: 0,
  });

  const isHealthy = !healthQuery.error && healthQuery.data?.ok && healthQuery.data?.db === 'connected';

  const handleCopySession = async () => {
    try {
      if (window.confirm('This ID grants workspace access. Copy to clipboard?')) await navigator.clipboard.writeText(ownerId);
      else return;
      setCopiedSession(true);
      setTimeout(() => setCopiedSession(false), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="topbar-left">
            <Link to="/" className="brand">
              <span className="brand-mark" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" />
                  <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5" />
                  <circle cx="12" cy="12" r="2" fill="currentColor" />
                  <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5" />
                  <path d="M19.1 4.9C23 8.8 23 15.2 19.1 19.1" />
                </svg>
              </span>
              <span>HookScope</span>
              <span className="brand-badge">INSPECTOR</span>
            </Link>

            <nav className="nav-links" aria-label="Primary navigation">
              <Link to="/" className={`nav-link ${location.pathname === '/' ? 'active' : ''}`}>
                Endpoints
              </Link>
            </nav>
          </div>

          <div className="topbar-right">
            <span
              className={`health-pill ${!isHealthy && !healthQuery.isLoading ? 'degraded' : ''}`}
              title={isHealthy ? 'Express API & MongoDB connected' : 'Checking backend status'}
            >
              <span className="health-dot" />
              {healthQuery.isLoading ? 'Checking API' : isHealthy ? 'MongoDB Connected' : 'API Offline'}
            </span>

            <button
              type="button"
              className="session-pill mono"
              onClick={handleCopySession}
              title="Copy private workspace ID. Anyone with it can access your data."
            >
              <span>{copiedSession ? 'Copied UUID' : `Session: ${shortOwner}`}</span>
            </button>
          </div>
        </div>
      </header>
      <main className="main-content">{children}</main>
    </div>
  );
}
