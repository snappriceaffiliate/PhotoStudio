import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router';
import { apiForm } from '../api/client';
import { compressFile } from '../compression/compress';
import { FormMessage } from '../components/Form';
import { Avatar } from './PostCard';
import { problem, type Community, type Post } from './data';

const MAX_PHOTOS = 6;

/** Write a post. Studios can add photos; visitors write words only. */
export function Composer({ community, onSignIn, onPosted }: { community: Community; onSignIn: () => void; onPosted: (post: Post) => void }) {
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<{ url: string; blob: Blob }[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const { me } = community;

  if (!me) {
    return (
      <div className="co-compose signed-out">
        <p><strong>Planning a wedding, or shooting one?</strong> Ask a question or share your work.</p>
        <button type="button" onClick={onSignIn}>Write a post</button>
      </div>
    );
  }
  if (!me.can_post) {
    return (
      <div className="co-compose signed-out">
        <p><strong>Publish your studio page to post here.</strong> People who like your work can then open your page and send an enquiry.</p>
        <Link className="button" to="/settings/page">Go to my page</Link>
      </div>
    );
  }

  async function add(e: ChangeEvent<HTMLInputElement>) {
    const chosen = [...(e.target.files ?? [])];
    e.target.value = '';
    const files = chosen.slice(0, MAX_PHOTOS - photos.length);
    const problems = chosen.length > files.length ? [`A post can have ${MAX_PHOTOS} photos.`] : [];
    setError('');
    for (const [i, file] of files.entries()) {
      setBusy(`Preparing photo ${i + 1} of ${files.length}…`);
      try {
        const { preview } = await compressFile(file, file.name, {}, 'hq');
        const url = URL.createObjectURL(preview.blob);
        urls.current.push(url);
        setPhotos((p) => [...p, { url, blob: preview.blob }]);
      } catch (err) {
        problems.push(`${file.name}: ${problem(err)}`);
      }
    }
    setBusy('');
    setError(problems.join(' '));
  }

  async function post(e: FormEvent) {
    e.preventDefault();
    setBusy('Posting…');
    setError('');
    const form = new FormData();
    form.append('text', text);
    photos.forEach((p, i) => form.append('photos', p.blob, `photo-${i + 1}.webp`));
    try {
      onPosted(await apiForm<Post>('/community/posts', form));
      setText('');
      setPhotos([]);
    } catch (err) {
      setError(problem(err));
    } finally {
      setBusy('');
    }
  }

  const studio = me.kind === 'studio';
  return (
    <form className="co-compose" onSubmit={post}>
      <div className="co-compose-top">
        <Avatar author={me} />
        <textarea aria-label="Write a post" rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)}
          placeholder={studio ? 'Share a wedding you shot, or a tip for couples' : 'Ask studios a question, or share what you are planning'} />
      </div>
      {photos.length > 0 && (
        <ul className="co-picked">
          {photos.map((p, i) => (
            <li key={p.url}>
              <img src={p.url} alt={`Photo ${i + 1} to post`} />
              <button type="button" aria-label={`Remove photo ${i + 1}`} disabled={!!busy} onClick={() => setPhotos(photos.filter((x) => x !== p))}>×</button>
            </li>
          ))}
        </ul>
      )}
      <FormMessage error={error} />
      <div className="co-compose-foot">
        {studio && (
          <>
            <input ref={input} type="file" accept="image/jpeg" multiple hidden aria-label="Choose photos for the post" onChange={add} />
            <button type="button" className="secondary" disabled={!!busy || photos.length >= MAX_PHOTOS} onClick={() => input.current?.click()}>Add photos</button>
          </>
        )}
        <span className="muted">{studio ? 'Use only photos your clients are happy for you to show.' : 'Everyone can see this. Leave out phone numbers.'}</span>
        <button type="submit" disabled={!!busy || !(text.trim() || photos.length)}>{busy || 'Post'}</button>
      </div>
    </form>
  );
}
