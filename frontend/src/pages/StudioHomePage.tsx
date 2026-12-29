/** The first screen after login: every PickSnap service, and what is waiting in each. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { GetStarted, studioSteps, type StudioStart } from '../components/GetStarted';
import '../market/market.css';
import couple800 from '../assets/home/couple-garland-800.webp';
import spread800 from '../assets/home/album-spread-800.webp';
import gear800 from '../assets/home/gear-lineup-800.webp';

type Counts = Partial<Record<string, number>>;
export interface HomeSummary { events: Counts; albums: Counts; products: Counts; enquiries_this_week: number; start?: StudioStart | null }

const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const total = (counts: Counts) => Object.values(counts).reduce<number>((sum, n) => sum + (n ?? 0), 0);

/** Up to two facts for each service, the ones that need the studio first. */
export function newsOf(s: HomeSummary) {
  const pick = (facts: [number | undefined, (n: number) => string][], empty: string) =>
    facts.filter(([n]) => n).slice(0, 2).map(([n, say]) => say(n!)).join(' · ') || empty;
  return {
    events: pick([
      [s.events.submitted, (n) => `${many(n, 'selection')} received`],
      [s.events.shared, (n) => `${n} with clients`],
      [total(s.events), (n) => many(n, 'event')],
    ], 'No events yet'),
    albums: pick([
      [s.albums.changes, (n) => `${many(n, 'client')} asked for changes`],
      [s.albums.approved, (n) => `${n} approved`],
      [s.albums.shared, (n) => `${n} with clients`],
      [s.albums.draft, (n) => `${n} in design`],
    ], 'No albums yet'),
    products: pick([
      [s.enquiries_this_week, (n) => `${many(n, 'enquiry', 'enquiries')} this week`],
      [s.products.rejected, (n) => `${many(n, 'product')} to correct`],
      [s.products.live, (n) => `${n} live`],
      [s.products.pending, (n) => `${n} waiting for approval`],
    ], total(s.products) ? many(total(s.products), 'product') : 'No products yet'),
  };
}

const SERVICES = [
  { key: 'events', to: '/events', photo: couple800, title: 'Photo Selection', text: 'Share a wedding and get the client’s favourites.', go: 'Open events' },
  { key: 'albums', to: '/albums', photo: spread800, title: 'Album Design', text: 'Turn selected photos into a finished album.', go: 'Open albums' },
  { key: 'products', to: '/my-products', photo: gear800, title: 'Studio Products', text: 'Buy, sell or rent studio equipment.', go: 'Open products' },
] as const;

export function StudioHomePage() {
  const { user } = useAuth();
  const [summary, setSummary] = useState<HomeSummary | null>(null);
  // The services open without the numbers too, so a failed request needs no message.
  useEffect(() => { api<HomeSummary>('/studio/home').then(setSummary).catch(() => undefined); }, []);
  const news = summary && newsOf(summary);
  return (
    <>
      <div className="page-header"><h1>Hello, {user?.full_name}</h1></div>
      {user && summary?.start && (
        <GetStarted steps={studioSteps(summary.start, user)} watch="/photo-selection" onHide={() => setSummary({ ...summary, start: null })}>
          Already have the selected photos? <Link to="/albums">Start an album from a folder</Link>
          <br />
          Only selling equipment? <Link to="/my-products/new">Add a product</Link>
          {!summary.start.logo && <><br />Optional: <Link to="/settings/theme">add your logo</Link> so the gallery looks like yours.</>}
        </GetStarted>
      )}
      <ul className="services studio-services" aria-label="Your services">
        {SERVICES.map((s) => (
          <li key={s.key} className="service">
            <img src={s.photo} alt="" style={s.key === 'albums' ? { objectPosition: '92% 50%' } : undefined} />
            <div className="service-copy">
              <h2><Link to={s.to}>{s.title}</Link></h2>
              <p>{s.text}</p>
              <p className="service-news">{news ? news[s.key] : '\u00a0'}</p>
              <span className="service-go" aria-hidden="true">{s.go} →</span>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
