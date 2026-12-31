import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { CONTACT_EMAIL, Logo } from '../components/Brand';
import './community.css';

/** Header and footer of the public community and studios screens. */
export function PublicFrame({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  return (
    <div className="home co">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="home-nav solid">
        <div className="home-nav-inner">
          <Link to="/" className="home-logo" aria-label="PickSnap home"><Logo size={28} onDark animate={false} /></Link>
          <nav aria-label="Public pages">
            <NavLink to="/studios">Studios</NavLink>
            <NavLink to="/community">Community</NavLink>
          </nav>
          {!loading && (
            <div className="home-nav-actions">
              {user?.studio ? <Link to="/events" className="button light">My studio</Link> : (
                <>
                  <Link to="/login" className="home-login">Studio login</Link>
                  <Link to="/signup" className="button light">Join as a studio</Link>
                </>
              )}
            </div>
          )}
        </div>
      </header>
      <main id="main">{children}</main>
      <footer className="home-footer">
        <div className="home-wrap footer-row">
          <Logo size={24} onDark animate={false} />
          <p>Questions? <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></p>
          <nav aria-label="More"><Link to="/studios">Studios</Link><Link to="/community">Community</Link></nav>
        </div>
      </footer>
    </div>
  );
}
