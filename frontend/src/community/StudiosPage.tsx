import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { StudioCardData } from './data';
import { PublicFrame } from './PublicFrame';
import { StudioCard } from './StudioCard';

/** /studios: every studio with a live page. Anyone can look. */
export default function StudiosPage() {
  const [words, setWords] = useState('');
  const [found, setFound] = useState<{ q: string; total: number; results: StudioCardData[] } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => { document.title = 'Wedding photography studios on PickSnap'; }, []);
  useEffect(() => {
    let current = true;
    const q = words.trim();
    const wait = setTimeout(() => {
      api<{ total: number; results: StudioCardData[] }>(`/community/studios${q ? `?q=${encodeURIComponent(q)}` : ''}`)
        .then((r) => { if (current) { setFound({ q, ...r }); setFailed(false); } })
        .catch(() => { if (current) setFailed(true); });
    }, q ? 250 : 0);
    return () => { current = false; clearTimeout(wait); };
  }, [words]);

  return (
    <PublicFrame>
      <div className="home-wrap co-page">
        <h1 className="co-title">Find your wedding studio</h1>
        <p className="co-lead">See their work, then send your date straight to the studio.</p>
        <div className="st-search">
          <label htmlFor="studio-search">City or studio name</label>
          <input id="studio-search" type="search" value={words} maxLength={100} placeholder="For example, Coimbatore" onChange={(e) => setWords(e.target.value)} />
        </div>
        {failed && <p className="form-error" role="alert">Could not load the studios. Check your connection and reload the page.</p>}
        {found && !failed && (found.results.length > 0
          ? (
            <>
              <p className="muted" role="status">{found.total === 1 ? '1 studio' : `${found.total} studios`}{found.total > found.results.length && `, showing the first ${found.results.length}`}</p>
              <ul className="st-grid">{found.results.map((s) => <li key={s.slug}><StudioCard studio={s} /></li>)}</ul>
            </>
          )
          : <p className="co-empty" role="status">{found.q ? `No studio matches “${found.q}” yet. Try a city near you.` : 'No studios have published their page yet.'}</p>)}
      </div>
    </PublicFrame>
  );
}
