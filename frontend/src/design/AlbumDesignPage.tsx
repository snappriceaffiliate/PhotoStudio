/** The public page about Album Design. */
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { ServiceVideos } from '../components/ServiceVideos';
import { usePageTitle } from '../components/usePageTitle';
import { PublicShell } from '../market/parts';
import spread800 from '../assets/home/album-spread-800.webp';
import spread1600 from '../assets/home/album-spread-1600.webp';
import '../market/market.css';
import './design.css';

const STEPS = [
  { title: 'Choose a template', text: 'Start with the photos your client selected here, or a folder on your computer. They fill the pages by themselves. Use a ready template, or add your own PSD pages.' },
  { title: 'Set the light once', text: 'Apply a preset to one photo, a page or the whole album. Save the looks your studio is known for.' },
  { title: 'Finish in the photo editor', text: 'Open any page with its layers, masks and familiar tools, right in the browser.' },
  { title: 'Get approval, then print', text: 'Your client turns the pages on their phone and approves. Then make print files from your originals.' },
];

export default function AlbumDesignPage() {
  const { user } = useAuth();
  usePageTitle('Album Design | PickSnap');
  return (
    <PublicShell>
      <section className="home-section album-intro">
        <div className="home-wrap">
          <h1 className="section-title">From selected photos <span className="accent">to a finished album.</span></h1>
          <p className="section-lead">Lay out, retouch and share wedding albums, whether your clients chose their photos here or somewhere else.</p>
          <Link className="button" to={user ? '/albums' : '/signup'} state={user ? undefined : { from: '/albums' }}>{user ? 'Open your albums' : 'Create account'}</Link>
          <img src={spread800} srcSet={`${spread800} 800w, ${spread1600} 1600w`} sizes="(min-width: 1100px) 1040px, 94vw" width={1600} height={533} alt="An open wedding album page with three photos, laid out by PickSnap" />
          <ol className="steps">
            {STEPS.map((s, i) => (
              <li key={s.title} className="step"><span className="step-number" aria-hidden="true">{i + 1}</span><h2>{s.title}</h2><p>{s.text}</p></li>
            ))}
          </ol>
          <p className="muted">Album Design works in Chrome or Edge on a computer. Clients can view albums on any phone.</p>
        </div>
      </section>
      <ServiceVideos service="album">Watch an album <span className="accent">come together.</span></ServiceVideos>
    </PublicShell>
  );
}
