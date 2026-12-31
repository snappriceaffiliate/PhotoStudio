import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { api } from '../api/client';
import { FormMessage } from '../components/Form';
import { useCloseOnBack } from '../components/useCloseOnBack';
import { problem, type Community } from './data';

/** Google refuses to open inside the browsers built into these apps. */
const insideAnApp = () => /Instagram|FBAN|FBAV|FB_IAB|Line\//.test(navigator.userAgent);

/** Asks a reader to sign in: visitors with Google, studios with their PickSnap login. */
export function SignIn({ community, onDone, onClose }: { community: Community; onDone: (c: Community) => void; onClose: () => void }) {
  const { pathname } = useLocation();
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  useCloseOnBack(true, onClose);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => before?.focus?.();
  }, []);

  async function testVisitor() {
    try {
      onDone(await api<Community>('/community/test-login', { method: 'POST' }));
    } catch (err) {
      setError(problem(err));
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="dialog co-signin" role="dialog" aria-modal="true" aria-labelledby="signin-title" tabIndex={-1} ref={box}>
        <h2 id="signin-title">Sign in to join in</h2>
        <p className="muted">Reading is open to everyone. To post, comment or like, tell us who you are.</p>
        <FormMessage error={error} />
        {community.google && (insideAnApp()
          ? <p className="co-note">Google sign-in does not open inside this app. Open this page in Chrome or Safari to sign in.</p>
          : <a className="button secondary co-google" href={`/api/v1/community/google/start?next=${encodeURIComponent(pathname)}`}><GoogleMark />Continue with Google</a>)}
        {community.test_login && <button type="button" className="secondary" onClick={testVisitor}>Try as a test visitor</button>}
        {!community.google && !community.test_login && <p className="co-note">Sign-in for visitors is not open yet. Studios can post now.</p>}
        <p className="co-or">Have a studio on PickSnap?</p>
        <Link className="button" to="/login" state={{ from: pathname }}>Log in as a studio</Link>
        {community.google && <p className="field-hint">With Google we receive only your name and email. Your name shows next to what you write; your email never does.</p>}
        <button type="button" className="link" onClick={onClose}>Not now</button>
      </div>
    </div>
  );
}

const GoogleMark = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);
