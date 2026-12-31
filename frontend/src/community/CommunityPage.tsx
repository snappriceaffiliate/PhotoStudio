import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useConfirm } from '../components/ConfirmDialog';
import { Composer } from './Composer';
import { problem, useCommunity, type Community, type Feed, type Post, type StudioCardData } from './data';
import { PostCard } from './PostCard';
import { PublicFrame } from './PublicFrame';
import { SignIn } from './SignIn';

const FILTERS = [['', 'Everyone'], ['studios', 'Studios'], ['people', 'Visitors']] as const;
const LOGIN_PROBLEM: Record<string, string> = {
  failed: 'Google sign-in did not finish. Try again.',
  blocked: 'This account cannot take part in the community. Write to contact@picksnap.in if you think that is a mistake.',
};

/** /community: posts by studios and visitors, open to read. /community/<id> is one post. */
export default function CommunityPage() {
  const { postId } = useParams();
  const [params, setParams] = useSearchParams();
  const { community, setCommunity, reload } = useCommunity();
  const [signIn, setSignIn] = useState(false);
  const loginProblem = LOGIN_PROBLEM[params.get('login') ?? ''];
  const by = FILTERS.some(([key]) => key === params.get('by')) ? params.get('by')! : '';
  const who = community?.me ? `${community.me.kind}:${community.me.name}` : '';

  useEffect(() => { document.title = 'PickSnap community: wedding studios and couples'; }, []);

  return (
    <PublicFrame>
      <div className="home-wrap co-page">
        {!postId && (
          <>
            <h1 className="co-title">Community</h1>
            <p className="co-lead">Fresh work from wedding studios, and answers for couples planning their day.</p>
          </>
        )}
        <div className="co-columns">
          <div className="co-main">
            {loginProblem && <p className="form-error" role="alert">{loginProblem}</p>}
            {postId ? <OnePost key={postId + who} id={postId} community={community} onSignIn={() => setSignIn(true)} /> : (
              <PostFeed key={by + who} by={by} community={community} onSignIn={() => setSignIn(true)}
                filter={(
                  <div className="co-filter" role="group" aria-label="Show posts from">
                    {FILTERS.map(([key, label]) => (
                      <button key={key} type="button" aria-pressed={by === key} onClick={() => setParams(key ? { by: key } : {}, { replace: true })}>{label}</button>
                    ))}
                  </div>
                )} />
            )}
          </div>
          <Side community={community} onSignIn={() => setSignIn(true)} onLeft={reload} />
        </div>
      </div>
      {signIn && community && <SignIn community={community} onClose={() => setSignIn(false)} onDone={(c) => { setCommunity(c); setSignIn(false); }} />}
    </PublicFrame>
  );
}

function PostFeed({ by, community, onSignIn, filter }: { by: string; community: Community | null; onSignIn: () => void; filter: React.ReactNode }) {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const query = by ? `?by=${by}` : '';

  useEffect(() => {
    let current = true;
    api<Feed>(`/community/posts${query}`).then((f) => {
      if (!current) return;
      setPosts(f.results);
      setNext(f.next);
    }).catch((err) => { if (current) setError(problem(err)); });
    return () => { current = false; };
  }, [query]);

  async function more() {
    setBusy(true);
    setError('');
    try {
      const f = await api<Feed>(`/community/posts?${by ? `by=${by}&` : ''}before=${encodeURIComponent(next!)}`);
      setPosts((p) => [...(p ?? []), ...f.results]);
      setNext(f.next);
    } catch (err) {
      setError(problem(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {community && <Composer community={community} onSignIn={onSignIn} onPosted={(p) => setPosts((all) => [p, ...(all ?? [])])} />}
      {filter}
      <div className="co-feed" aria-busy={!posts && !error}>
        {posts?.map((p) => (
          <PostCard key={p.id} post={p} community={community} onSignIn={onSignIn}
            onChange={(n) => setPosts((all) => (all ?? []).map((x) => (x.id === n.id ? n : x)))}
            onGone={(id) => setPosts((all) => (all ?? []).filter((x) => x.id !== id))} />
        ))}
        {posts?.length === 0 && <p className="co-empty">{by === 'people' ? 'No visitor has posted yet. Ask the first question.' : 'No posts yet. Be the first to share something.'}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {next && <button type="button" className="secondary co-more" disabled={busy} onClick={more}>{busy ? 'Loading…' : 'Show older posts'}</button>}
      </div>
    </>
  );
}

function OnePost({ id, community, onSignIn }: { id: string; community: Community | null; onSignIn: () => void }) {
  const [post, setPost] = useState<Post | null>(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  useEffect(() => {
    api<Post>(`/community/posts/${encodeURIComponent(id)}`).then(setPost)
      .catch((err) => setError(err instanceof ApiError && err.status === 404 ? 'This post is no longer here.' : problem(err)));
  }, [id]);
  return (
    <>
      <p className="co-back"><Link to="/community">All posts</Link></p>
      {error && <p className="co-empty" role="alert">{error}</p>}
      {post && <PostCard post={post} community={community} open onSignIn={onSignIn} onChange={setPost} onGone={() => navigate('/community', { replace: true })} />}
    </>
  );
}

function Side({ community, onSignIn, onLeft }: { community: Community | null; onSignIn: () => void; onLeft: () => void }) {
  const confirm = useConfirm();
  const { user } = useAuth();
  const [studios, setStudios] = useState<StudioCardData[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    api<{ results: StudioCardData[] }>('/community/studios?top=5').then((r) => setStudios(r.results)).catch(() => undefined);
  }, []);
  const me = community?.me;

  async function leave(path: string, method: string) {
    setError('');
    try {
      await api(path, { method });
      onLeft();
    } catch (err) {
      setError(problem(err));
    }
  }
  async function deleteAccount() {
    if (await confirm({
      title: 'Delete your community account?', message: 'Your name, email, posts, comments and likes are deleted for good.',
      confirmLabel: 'Delete my account', danger: true,
    })) await leave('/community/me', 'DELETE');
  }

  return (
    <aside className="co-side">
      {studios.length > 0 && (
        <section aria-labelledby="side-studios">
          <h2 id="side-studios">Top studios</h2>
          <ul>
            {studios.map((s) => (
              <li key={s.slug}>
                <Link to={`/s/${s.slug}`}>
                  {s.cover ? <img src={s.cover} alt="" width={64} height={64} loading="lazy" /> : <span className="co-avatar is-studio" aria-hidden="true">{s.name[0]}</span>}
                  <span><strong>{s.name}</strong>{s.place}</span>
                </Link>
              </li>
            ))}
          </ul>
          <Link to="/studios">See all studios</Link>
        </section>
      )}
      {community && (
        <section aria-label="Your account">
          {me ? (
            <>
              <p>You are signed in as <strong>{me.name}</strong>.</p>
              {me.kind === 'person' && !user && (
                <p className="co-account">
                  <button type="button" className="link" onClick={() => leave('/community/logout', 'POST')}>Sign out</button>
                  <button type="button" className="link" onClick={deleteAccount}>Delete my account</button>
                </p>
              )}
            </>
          ) : <button type="button" className="link" onClick={onSignIn}>Sign in</button>}
          {error && <p className="field-error" role="alert">{error}</p>}
        </section>
      )}
    </aside>
  );
}
