import { useState, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { homeOf, isVendor } from '../auth/types';
import { CONTACT_EMAIL, Logo } from './Brand';
import { usePageEnter } from './motion';
import showcasePhoto from '../assets/home/studio-lights-800.webp';
import showcasePhotoLarge from '../assets/home/studio-lights-1600.webp';

/** "Contact us" with PickSnap's email, on sign-in pages and under every studio screen. */
export function ContactUs({ lead = 'Need help?' }: { lead?: string }) {
  return (
    <p className="contact-us">
      {lead} Contact us at <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
    </p>
  );
}

/**
 * Centered card for sign-in, sign-up and password screens. Studio screens pass `showcase` to
 * put a photo beside the form on wide screens; client gallery screens leave it off.
 */
export function AuthLayout({ title, children, footer, showcase = false }:
  { title: string; children: ReactNode; footer?: ReactNode; showcase?: boolean }) {
  const card = usePageEnter<HTMLDivElement>();
  const form = (
    <div className="auth-page">
      <div className="auth-brand"><Link to="/" aria-label="PickSnap home"><Logo size={36} /></Link></div>
      <div className="auth-card" ref={card}>
        <h1>{title}</h1>
        {children}
      </div>
      {footer && <div className="auth-footer">{footer}</div>}
      <ContactUs />
    </div>
  );
  if (!showcase) return form;
  return (
    <div className="auth-split">
      <aside className="auth-showcase" aria-hidden="true">
        <img src={showcasePhoto} srcSet={`${showcasePhoto} 800w, ${showcasePhotoLarge} 1600w`} sizes="45vw" alt="" />
        <p className="auth-quote">One account.<br /><em>Your whole studio.</em><small>Photo Selection, Album Design and Studio Products</small></p>
      </aside>
      {form}
    </div>
  );
}

/**
 * Full-page loader: the viewfinder brackets breathe around the dot while the screen loads.
 * It fades in after a short pause, so fast loads never flash it.
 */
export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="loading" role="status" aria-busy="true">
      <svg className="loading-mark" width="56" height="56" viewBox="6 6 68 68" aria-hidden="true" focusable="false">
        <g fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
          <path className="lc lc-0" d="M10 28V16a6 6 0 0 1 6-6h12" />
          <path className="lc lc-1" d="M52 10h12a6 6 0 0 1 6 6v12" />
          <path className="lc lc-2" d="M70 52v12a6 6 0 0 1-6 6H52" />
          <path className="lc lc-3" d="M28 70H16a6 6 0 0 1-6-6V52" />
        </g>
        <circle className="loading-dot" cx="40" cy="40" r="11" />
      </svg>
      <span className="loading-label">{label}…</span>
    </div>
  );
}

const initialsOf = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';

const NAV_ICONS = {
  events: <><rect x="4" y="5" width="16" height="14" rx="3" /><circle cx="9.5" cy="10" r="1.6" /><path d="m5 17.5 4.5-4.5 3 3 2-2 4.5 4.5" /></>,
  albums: <><path d="M12 7v12.5M12 7C10 5.5 7 5 3.5 5.2v12.6C7 17.6 10 18 12 19.5c2-1.5 5-1.9 8.5-1.7V5.2C17 5 14 5.5 12 7Z" /></>,
  staff: <><circle cx="9" cy="9" r="3" /><circle cx="16.5" cy="10" r="2.5" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0" /><path d="M14.5 15.2A4.5 4.5 0 0 1 21 19" /></>,
  products: <><path d="M4.5 8.5h15l-1 11h-13z" /><path d="M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11" /></>,
  billing: <><rect x="3.5" y="6" width="17" height="12" rx="2.5" /><path d="M3.5 10h17M7 14.5h3" /></>,
  settings: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
};

/** Menu icon: shown only in the phone tab bar at the bottom of the screen. */
function NavIcon({ name }: { name: keyof typeof NAV_ICONS }) {
  return (
    <svg className="nav-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{NAV_ICONS[name]}</svg>
  );
}

/** Studio screens: requires a logged-in studio member. */
export function StudioLayout() {
  const { user, loading, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [resent, setResent] = useState(false);
  const page = usePageEnter<HTMLElement>();

  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!user.studio) {
    return (
      <AuthLayout title="No studio on this account">
        <p>This account is a platform admin account. Use the Django admin site instead.</p>
        <p className="muted">To use PickSnap as a studio, log out and create a studio account with a different email.</p>
        <div className="actions">
          <a className="button" href="/admin/">Open admin</a>
          <button type="button" className="secondary" onClick={async () => { await logout(); navigate('/login'); }}>Log out</button>
        </div>
      </AuthLayout>
    );
  }

  const vendor = isVendor(user);
  // Vendors have products and a profile only; other studio screens lead back there.
  if (vendor && !/^\/(my-products|settings\/profile|settings\/?$)/.test(location.pathname)) return <Navigate to="/my-products" replace />;

  async function resend() {
    await api('/auth/resend-verification', { method: 'POST' }).catch(() => undefined);
    setResent(true);
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <Link to={homeOf(user)} className="logo" aria-label={vendor ? 'Products' : 'Home'}><Logo size={30} withName={false} /></Link>
          <Link to={homeOf(user)} className="studio-name" title={user.studio.name}>
            <span className="studio-kicker" aria-hidden="true">{vendor ? 'Vendor' : 'Studio'}</span>
            <span className="studio-title">{user.studio.name}</span>
          </Link>
          <nav aria-label="Main">
            {!vendor && <NavLink to="/home" className="nav-home">Home</NavLink>}
            {!vendor && <NavLink to="/events"><NavIcon name="events" />Events</NavLink>}
            {!vendor && <NavLink to="/albums"><NavIcon name="albums" />Albums</NavLink>}
            <NavLink to="/my-products"><NavIcon name="products" />Products</NavLink>
            {!vendor && user.role === 'owner' && <NavLink to="/staff"><NavIcon name="staff" />Staff</NavLink>}
            {!vendor && <NavLink to="/billing"><NavIcon name="billing" />Billing</NavLink>}
            <NavLink to="/settings"><NavIcon name="settings" />Settings</NavLink>
          </nav>
          <div className="account">
            <span className="avatar small" aria-hidden="true">{initialsOf(user.full_name)}</span>
            <span className="account-name">{user.full_name}</span>
            <button
              className="logout-button"
              onClick={async () => {
                await logout();
                navigate('/login');
              }}
            >
              Log out
            </button>
          </div>
        </div>
      </header>
      {!user.email_verified && user.sharing?.confirm_email_first !== false && (
        <div className="banner" role="status">
          Confirm your email address using the link we sent to <strong>{user.email}</strong>.{' '}
          {resent ? 'A new link is on its way.' : <button className="link" onClick={resend}>Send a new link</button>}
        </div>
      )}
      <BillingBanner />
      <main className="page" ref={page}>
        <Outlet />
      </main>
      <footer className="site-footer">
        <ContactUs lead="Questions or feedback?" />
      </footer>
    </div>
  );
}

/** Sign-in screens: sends logged-in users on to their studio. */
export function GuestOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (user) return <Navigate to={(location.state as { from?: string } | null)?.from ?? homeOf(user)} replace />;
  return <>{children}</>;
}

/** Trial ending, payment problems and lapsed accounts, shown on every studio screen. */
function BillingBanner() {
  const { user } = useAuth();
  const billing = user?.billing;
  if (!billing) return null;
  const until = billing.until ? new Date(billing.until) : null;
  const daysLeft = until ? Math.ceil((until.getTime() - Date.now()) / 86400000) : null;
  let text = '';
  if (billing.state === 'trial' && daysLeft !== null && daysLeft <= 7) {
    text = `Your free trial ends in ${daysLeft} day${daysLeft === 1 ? '' : 's'}.`;
  } else if (billing.state === 'payment_due' || billing.state === 'ending' || billing.state === 'lapsed') {
    text = billing.message;
  }
  if (!text) return null;
  return (
    <div className={`banner ${billing.state === 'lapsed' ? 'bad' : ''}`} role="status">
      {text} <Link to="/billing">{user?.role === 'owner' ? 'Choose a plan' : 'See billing'}</Link>
    </div>
  );
}
