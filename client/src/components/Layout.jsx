import { Link } from 'react-router-dom';
import { getOwnerId } from '../api/ownerId';

export default function Layout({ children }) {
  const ownerId = getOwnerId();
  const shortOwner = ownerId.slice(0, 8);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand">
            <span className="brand-mark">{'{}'}</span>
            <span>HookScope</span>
            <span className="brand-badge">INSPECTOR</span>
          </Link>
          <div className="topbar-right">
            <span className="session-pill mono" title={`Browser-local ownerId: ${ownerId}`}>
              Session: {shortOwner}
            </span>
          </div>
        </div>
      </header>
      <main className="main-content">{children}</main>
    </div>
  );
}
