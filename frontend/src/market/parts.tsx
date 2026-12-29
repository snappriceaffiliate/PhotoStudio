/** Pieces shared by the general home page and the Studio Products screens. */
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { afterLogin, homeOf } from '../auth/types';
import type { FieldErrors } from '../api/client';
import { CONTACT_EMAIL, Logo, PhotosIcon } from '../components/Brand';
import { conditionLabel, rupees, type ListingSummary } from './listing';
import './market.css';

/** Header and footer of the public pages that cover all of PickSnap. */
export function PublicShell({ children, overHero = false }: { children: ReactNode; overHero?: boolean }) {
  const { user, loading } = useAuth();
  const next = afterLogin(useLocation().pathname);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const links = (
    <>
      <NavLink to="/photo-selection">Photo Selection</NavLink>
      <NavLink to="/album-design">Album Design</NavLink>
      <NavLink to="/products">Studio Products</NavLink>
    </>
  );
  return (
    <div className="home portal">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className={overHero && !scrolled ? 'home-nav' : 'home-nav solid'}>
        <div className="home-nav-inner">
          <Link to="/" className="home-logo" aria-label="PickSnap home"><Logo size={28} onDark /></Link>
          <nav aria-label="Services">{links}</nav>
          <div className="home-nav-actions">
            {!loading && (user
              ? <Link to={homeOf(user)} className="button light">My account</Link>
              : <>
                  <Link to="/login" state={next} className="home-login">Log in</Link>
                  <Link to="/signup" state={next} className="button light">Create account</Link>
                </>)}
          </div>
        </div>
        <nav className="portal-tabs" aria-label="Services">{links}</nav>
      </header>
      <main id="main" className={overHero ? '' : 'below-nav'}>{children}</main>
      <footer className="home-footer">
        <div className="home-wrap footer-row">
          <Logo size={24} onDark animate={false} />
          <p>Questions? <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></p>
          <nav aria-label="More">
            <Link to="/photo-selection">Photo Selection</Link>
            <Link to="/album-design">Album Design</Link>
            <Link to="/products">Studio Products</Link>
            <Link to="/signup/vendor">Become a vendor</Link>
          </nav>
          <p className="footer-small">© {new Date().getFullYear()} PickSnap. Photos on this page are from Unsplash and Pexels.</p>
        </div>
      </footer>
    </div>
  );
}

export function Prices({ item }: { item: Pick<ListingSummary, 'sale_price' | 'rent_per_day'> }) {
  return (
    <p className="prices">
      {item.sale_price !== null && <span><strong>{rupees(item.sale_price)}</strong></span>}
      {item.rent_per_day !== null && <span><strong>{rupees(item.rent_per_day)}</strong> / day</span>}
    </p>
  );
}

export function ProductCard({ item, heading: Heading = 'h2' }: { item: ListingSummary; heading?: 'h2' | 'h3' }) {
  return (
    <li className="card-item product-card">
      <div className="card-cover">
        {item.cover_url ? <img src={item.cover_url} alt="" loading="lazy" decoding="async" /> : <PhotosIcon />}
        <span className="offer">
          {item.sale_price !== null && <span>For sale</span>}
          {item.rent_per_day !== null && <span>For rent</span>}
        </span>
      </div>
      <div className="card-body">
        <Heading><Link className="card-link" to={`/products/${item.id}`}>{item.title}</Link></Heading>
        <p className="muted">{conditionLabel(item.condition)} · {item.city}</p>
        <Prices item={item} />
      </div>
    </li>
  );
}

export function FieldMessages({ id, messages, hint }: { id: string; messages?: string[]; hint?: ReactNode }) {
  if (messages) return <p className="field-error" id={`${id}-error`}>{messages.join(' ')}</p>;
  return hint ? <p className="field-hint">{hint}</p> : null;
}

export function SelectField({ label, name, value, options, onChange, errors, placeholder }: {
  label: string; name: string; value: string; options: readonly (readonly [string, string])[];
  onChange: (value: string) => void; errors?: FieldErrors; placeholder?: string;
}) {
  const id = `field-${name}`;
  const messages = errors?.[name];
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} name={name} value={value} onChange={(e) => onChange(e.target.value)}
        aria-invalid={messages ? true : undefined} aria-describedby={messages ? `${id}-error` : undefined}>
        {placeholder && <option value="" disabled>{placeholder}</option>}
        {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
      <FieldMessages id={id} messages={messages} />
    </div>
  );
}

export function TextArea({ label, name, value, onChange, errors, rows = 5, maxLength, hint, placeholder }: {
  label: string; name: string; value: string; onChange: (value: string) => void; errors?: FieldErrors;
  rows?: number; maxLength?: number; hint?: string; placeholder?: string;
}) {
  const id = `field-${name}`;
  const messages = errors?.[name];
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} name={name} className="text" rows={rows} maxLength={maxLength} value={value} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={messages ? true : undefined} aria-describedby={messages ? `${id}-error` : undefined} />
      <FieldMessages id={id} messages={messages} hint={hint} />
    </div>
  );
}
