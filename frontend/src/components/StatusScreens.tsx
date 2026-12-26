import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { homeOf, isVendor } from '../auth/types';
import { CONTACT_EMAIL, Logo, PhotosIcon } from './Brand';
import { Loading } from './Layouts';

const CORNERS = [
  'M10 28V16a6 6 0 0 1 6-6h12',
  'M52 10h12a6 6 0 0 1 6 6v12',
  'M70 52v12a6 6 0 0 1-6 6H52',
  'M28 70H16a6 6 0 0 1-6-6V52',
];

/**
 * Full-page screen for "page not found" and "something went wrong": the logo, the code
 * framed by the viewfinder brackets, a heading, a line of help and the ways out. It uses
 * plain links for the logo so it also works outside the router (the crash screen).
 */
export function StatusScreen({ code, title, children, actions }:
  { code: string; title: string; children: ReactNode; actions: ReactNode }) {
  return (
    <div className="status-screen">
      <header className="status-top">
        <a href="/" aria-label="PickSnap home"><Logo size={28} animate={false} /></a>
      </header>
      <main className="status-main" id="main">
        <div className="status-frame" aria-hidden="true">
          <svg viewBox="6 6 68 68" focusable="false">
            <g fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              {CORNERS.map((d, i) => <path key={d} d={d} className={`corner corner-${i}`} />)}
            </g>
          </svg>
          <span className="status-code">{code}</span>
        </div>
        <h1>{title}</h1>
        <div className="status-text">{children}</div>
        <div className="status-actions">{actions}</div>
      </main>
      <footer className="status-foot">
        Need help? <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
      </footer>
    </div>
  );
}

/** Any address the app does not know. Points studios, clients and visitors somewhere useful. */
export function NotFoundPage() {
  const { pathname } = useLocation();
  const { user, loading } = useAuth();
  const inGallery = pathname.startsWith('/gallery');
  // Wait for the sign-in check, so the main button does not change under the visitor.
  if (loading) return <Loading />;
  const home = inGallery
    ? { to: '/gallery', label: 'Back to the gallery' }
    : user
      ? { to: homeOf(user), label: isVendor(user) ? 'Go to your products' : 'Go to your events' }
      : { to: '/', label: 'Go to the home page' };
  return (
    <StatusScreen
      code="404"
      title="Page not found"
      actions={
        <>
          <Link className="button" to={home.to}>{home.label}</Link>
          {window.history.length > 1 && (
            <button type="button" className="secondary" onClick={() => window.history.back()}>Go back</button>
          )}
        </>
      }
    >
      <p>Nothing in the frame here. The page may have moved, or the link is missing a part.</p>
      {inGallery && <p>If your studio sent you this link, open it again from their message.</p>}
    </StatusScreen>
  );
}

/**
 * Catches a screen that crashes while rendering, so people see a way out instead of a
 * blank page. Saved work is on the server, so reloading is always safe.
 */
export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Screen crashed', error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <StatusScreen
        code="Oops"
        title="Something went wrong"
        actions={
          <>
            <button type="button" onClick={() => window.location.reload()}>Reload the page</button>
            <a className="button secondary" href="/">Go to the home page</a>
          </>
        }
      >
        <p>This screen ran into a problem. Reload to try again; anything you already saved is safe.</p>
      </StatusScreen>
    );
  }
}

/** In-page "not found" for something inside the studio, such as a deleted event. */
export function NotFoundPanel({ title, message, to, label }: { title: string; message: string; to: string; label: string }) {
  return (
    <div className="empty not-found-panel">
      <PhotosIcon />
      <h2>{title}</h2>
      <p role="alert">{message}</p>
      <Link className="button" to={to}>{label}</Link>
    </div>
  );
}
