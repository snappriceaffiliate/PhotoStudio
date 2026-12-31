import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import { ago, type Feed, type Post, type StudioCardData } from './data';
import { StudioCard } from './StudioCard';

/** Landing page: up to eight studios, chosen by PickSnap first and then by likes. */
export function TopStudios() {
  const [studios, setStudios] = useState<StudioCardData[]>([]);
  useEffect(() => {
    api<{ results: StudioCardData[] }>('/community/studios?top=8').then((r) => setStudios(r.results)).catch(() => undefined);
  }, []);
  if (!studios.length) return null;
  return (
    <section className="home-section st-section" id="studios" aria-labelledby="studios-title">
      <div className="home-wrap">
        <div className="st-head">
          <h2 id="studios-title" className="section-title">Our top studios</h2>
          <Link to="/studios" className="button secondary">See all studios</Link>
        </div>
        <ul className="st-grid">{studios.map((s) => <li key={s.slug}><StudioCard studio={s} /></li>)}</ul>
      </div>
    </section>
  );
}

/** Landing page: the three newest community posts. */
export function CommunityPreview() {
  const [posts, setPosts] = useState<Post[]>([]);
  useEffect(() => {
    api<Feed>('/community/posts').then((f) => setPosts(f.results.slice(0, 3))).catch(() => undefined);
  }, []);
  if (!posts.length) return null;
  return (
    <section className="home-section cp-section" id="community" aria-labelledby="community-title">
      <div className="home-wrap">
        <div className="st-head">
          <h2 id="community-title" className="section-title">New in the community</h2>
          <Link to="/community" className="button secondary">Open the community</Link>
        </div>
        <ul className="cp-list">
          {posts.map((p) => (
            <li key={p.id}>
              <Link to={`/community/${p.id}`}>
                {p.photos[0] && <img src={p.photos[0].small_url ?? p.photos[0].url} alt={`Photo by ${p.author.name}`} width={p.photos[0].width} height={p.photos[0].height} loading="lazy" />}
                {p.text && <span className={p.photos[0] ? 'cp-text' : 'cp-text only'}>{p.text}</span>}
                <span className="cp-by"><strong>{p.author.name}</strong>{ago(p.created_at)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
