import { Link } from 'react-router-dom';

export default function Layout({ children }) {
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand">
            <span className="brand-mark">{'{}'}</span>
            <span>HookScope</span>
          </Link>
          <span className="brand-tagline">Live Webhook Inspector</span>
        </div>
      </header>
      <main className="main-content">{children}</main>
    </div>
  );
}
