import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import { HeartIcon } from '../components/Brand';
import { useConfirm } from '../components/ConfirmDialog';
import { Mosaic, PhotoViewer } from '../components/Mosaic';
import { ago, problem, type Author, type Comment, type Community, type Post } from './data';

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';

export function Avatar({ author }: { author: Pick<Author, 'kind' | 'name'> }) {
  return <span className={`co-avatar is-${author.kind}`} aria-hidden="true">{initials(author.name)}</span>;
}

function Name({ author }: { author: Author }) {
  return author.slug ? <Link to={`/s/${author.slug}`}>{author.name}</Link> : <span>{author.name}</span>;
}

/** One post: its words and photos, likes and comments. */
export function PostCard({ post, community, open = false, onSignIn, onChange, onGone }: {
  post: Post;
  community: Community | null;
  open?: boolean;
  onSignIn: () => void;
  onChange: (post: Post) => void;
  onGone: (id: string) => void;
}) {
  const confirm = useConfirm();
  const [viewing, setViewing] = useState<number | null>(null);
  const [talking, setTalking] = useState(open);
  const [note, setNote] = useState('');
  const me = community?.me ?? null;

  async function like() {
    if (!me) return onSignIn();
    const liked = !post.liked;
    onChange({ ...post, liked, likes: post.likes + (liked ? 1 : -1) });
    try {
      onChange({ ...post, ...(await api<{ liked: boolean; likes: number }>(`/community/posts/${post.id}/like`, { method: 'PUT', body: { liked } })) });
    } catch (err) {
      onChange(post);
      setNote(problem(err));
    }
  }
  async function share() {
    const url = `${window.location.origin}/community/${post.id}`;
    try {
      if (navigator.share) await navigator.share({ url, title: `${post.author.name} on PickSnap` });
      else {
        await navigator.clipboard.writeText(url);
        setNote('Link copied.');
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') setNote(`Copy this link: ${url}`);
    }
  }
  async function remove() {
    if (!(await confirm({ title: 'Delete this post?', message: 'Its photos, likes and comments go too. This cannot be undone.', confirmLabel: 'Delete post', danger: true }))) return;
    try {
      await api(`/community/posts/${post.id}`, { method: 'DELETE' });
      onGone(post.id);
    } catch (err) {
      setNote(problem(err));
    }
  }
  const report = useReport(me !== null, onSignIn, setNote);

  return (
    <article className="co-post" aria-label={`Post by ${post.author.name}`}>
      <header>
        <Avatar author={post.author} />
        <div>
          <h3><Name author={post.author} /></h3>
          <p>{post.author.place && <span>{post.author.place}</span>}<Link to={`/community/${post.id}`}><time dateTime={post.created_at}>{ago(post.created_at)}</time></Link></p>
        </div>
        {post.author.slug && <Link className="co-visit" to={`/s/${post.author.slug}`}>See studio</Link>}
      </header>
      {post.text && <p className="co-text">{post.text}</p>}
      {post.photos.length > 0 && <Mosaic photos={post.photos} by={post.author.name} onOpen={setViewing} />}
      <div className="co-actions">
        <button type="button" className={post.liked ? 'co-act liked' : 'co-act'} aria-pressed={post.liked}
          aria-label={`Like, ${post.likes} so far`} onClick={like}><HeartIcon filled={post.liked} size={21} />{post.likes || 'Like'}</button>
        <button type="button" className="co-act" aria-expanded={talking} onClick={() => setTalking(!talking)}>
          <TalkIcon />{post.comments ? `${post.comments} comment${post.comments === 1 ? '' : 's'}` : 'Comment'}
        </button>
        <button type="button" className="co-act" onClick={share}>Share</button>
        {post.mine
          ? <button type="button" className="co-act end" onClick={remove}>Delete</button>
          : <button type="button" className="co-act end" onClick={() => report({ post: post.id })}>Report</button>}
      </div>
      {note && <p className="co-note" role="status">{note}</p>}
      {talking && <Comments post={post} community={community} onSignIn={onSignIn} onCount={(comments) => onChange({ ...post, comments })} report={report} />}
      {viewing !== null && <PhotoViewer photos={post.photos} by={post.author.name} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} />}
    </article>
  );
}

function useReport(signedIn: boolean, onSignIn: () => void, say: (text: string) => void) {
  const confirm = useConfirm();
  return async (what: { post: string } | { comment: string }) => {
    if (!signedIn) return onSignIn();
    const ok = await confirm({
      title: `Report this ${'post' in what ? 'post' : 'comment'}?`,
      message: 'Tell PickSnap if it is spam, rude, or shows photos without permission. The writer is not told who reported it.',
      confirmLabel: 'Report',
    });
    if (!ok) return;
    try {
      await api('/community/reports', { method: 'POST', body: what });
      say('Reported. PickSnap will check it.');
    } catch (err) {
      say(problem(err));
    }
  };
}

function Comments({ post, community, onSignIn, onCount, report }: {
  post: Post; community: Community | null; onSignIn: () => void; onCount: (n: number) => void; report: (what: { comment: string }) => void;
}) {
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const signedIn = Boolean(community?.me);
  // Asked again after signing in, so "Delete" appears on the reader's own comments.
  useEffect(() => {
    api<{ results: Comment[] }>(`/community/posts/${post.id}/comments`).then((r) => setComments(r.results))
      .catch(() => setError('Could not load the comments.'));
  }, [post.id, signedIn]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError('');
    try {
      const added = await api<Comment>(`/community/posts/${post.id}/comments`, { method: 'POST', body: { text } });
      setComments((c) => [...(c ?? []), added]);
      onCount(post.comments + 1);
      setText('');
    } catch (err) {
      setError(problem(err));
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    setError('');
    try {
      await api(`/community/comments/${id}`, { method: 'DELETE' });
      setComments((c) => (c ?? []).filter((x) => x.id !== id));
      onCount(Math.max(0, post.comments - 1));
    } catch (err) {
      setError(problem(err));
    }
  }

  return (
    <div className="co-comments">
      {comments && comments.length > 0 && (
        <ul>
          {comments.map((c) => (
            <li key={c.id}>
              <Avatar author={c.author} />
              <div>
                <p className="co-said"><strong><Name author={c.author} /></strong>{c.text}</p>
                <p className="co-meta">
                  <time dateTime={c.created_at}>{ago(c.created_at)}</time>
                  {c.can_delete && <button type="button" className="link" aria-label={`Delete comment by ${c.author.name}`} onClick={() => remove(c.id)}>Delete</button>}
                  {!c.mine && <button type="button" className="link" aria-label={`Report comment by ${c.author.name}`} onClick={() => report({ comment: c.id })}>Report</button>}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
      {signedIn ? (
        <form onSubmit={send}>
          <input aria-label="Write a comment" placeholder="Write a comment" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} />
          <button type="submit" disabled={busy || !text.trim()}>{busy ? 'Sending…' : 'Comment'}</button>
        </form>
      ) : <button type="button" className="secondary" onClick={onSignIn}>Sign in to comment</button>}
    </div>
  );
}

const TalkIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4 19.5l1.4-4.6A7.5 7.5 0 1 1 20 11.5Z" />
  </svg>
);
