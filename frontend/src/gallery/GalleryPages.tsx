import { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { motionAllowed, whenMotionAllowed } from '../components/motion';
import { useNavigate, useSearchParams } from 'react-router';
import { useCloseOnBack } from '../components/useCloseOnBack';
import { api, ApiError } from '../api/client';
import { Field, FormMessage, useSubmit } from '../components/Form';
import { BRAND_NAME, HeartIcon } from '../components/Brand';
import { AuthLayout, Loading } from '../components/Layouts';
import { brandStyle, logoClass, type StudioBranding } from '../branding/brand';
import { FamilyPanel, useFamily } from './FamilyPanel';
import { loadHq, useBestImage } from '../components/hq';
import { useZoom } from './useZoom';

interface GalleryInfo {
  client_name: string;
  /** "helper": a relative invited to help choose; only the main client can submit. */
  role?: 'main' | 'helper';
  main_name?: string;
  studio_name: string;
  studio_contact?: StudioContact | null;
  event: { title: string; selection_limit: number | null; expires_at: string | null; submitted_at: string | null };
  photo_count: number;
  selected: number;
  albums: { id: string; name: string }[];
  cover_url: string | null;
  branding: StudioBranding | null;
}

interface GalleryPhoto {
  id: string;
  width: number | null;
  height: number | null;
  thumb_url: string;
  preview_url: string;
  /** A larger copy exists; its link is asked for when the photo is opened. */
  has_hq?: boolean;
  selected: boolean;
  note: string;
  /** Who chose it, when someone in the family did; and whether it was this login. */
  chosen_by?: string | null;
  chosen_by_me?: boolean;
}

/** A heart that is chosen pops; nothing moves when motion is off. */
function popHeart(target: Element | null) {
  if (!target || !motionAllowed()) return;
  gsap.fromTo(target, { scale: 0.6 }, { scale: 1, duration: 0.45, ease: 'back.out(3)', clearProps: 'transform' });
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

interface PhotoPage {
  count: number;
  next_page: number | null;
  results: GalleryPhoto[];
}

export function ClientLoginPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: params.get('u') ?? '', password: '' });
  const { busy, error, fields, onSubmit } = useSubmit(async () => {
    await api('/client/login', { method: 'POST', body: { ...form, username: form.username.trim() } });
    // Replace the sign-in page, so Back from the gallery does not land on it again.
    navigate('/gallery', { replace: true });
  });
  return (
    <AuthLayout title="Open your photo gallery">
      <form onSubmit={onSubmit} noValidate>
        <p className="muted">Use the username and password in the message you were sent.</p>
        <FormMessage error={error} />
        <Field label="Username" name="username" required autoComplete="username" autoCapitalize="none" errors={fields}
          value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
        <Field label="Password" name="password" type="password" required autoComplete="current-password" errors={fields}
          value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <button type="submit" className="wide" disabled={busy}>{busy ? 'Opening…' : 'Open gallery'}</button>
      </form>
    </AuthLayout>
  );
}

/** The studio's logo when it has one (named for screen readers), otherwise its name. A logo
 * that cannot be loaded also falls back to the name, instead of the browser's broken image. */
function StudioMark({ info }: { info: GalleryInfo }) {
  const [broken, setBroken] = useState(false);
  if (info.branding?.logo_url && !broken) {
    return (
      <img className={logoClass(info.branding.logo_tone)} src={info.branding.logo_url} alt={info.studio_name}
        onError={() => setBroken(true)} />
    );
  }
  return <p className="brand">{info.studio_name}</p>;
}

interface StudioContact {
  phone: string | null;
  email: string | null;
  city: string | null;
  website: string | null;
  instagram: string | null;
}

/** How to reach the studio, from its profile; nothing when the studio added no details. */
function StudioContactLinks({ name, contact }: { name: string; contact?: StudioContact | null }) {
  if (!contact) return null;
  return (
    <ul className="gallery-contact" aria-label={`Contact ${name}`}>
      {contact.phone && <li><a href={`https://wa.me/${contact.phone}`} target="_blank" rel="noopener noreferrer">WhatsApp</a></li>}
      {contact.email && <li><a href={`mailto:${contact.email}`}>{contact.email}</a></li>}
      {contact.instagram && (
        <li><a href={`https://instagram.com/${contact.instagram}`} target="_blank" rel="noopener noreferrer">@{contact.instagram}</a></li>
      )}
      {contact.website && <li><a href={contact.website} target="_blank" rel="noopener noreferrer">{contact.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a></li>}
      {contact.city && <li className="muted">{contact.city}</li>}
    </ul>
  );
}

export function GalleryPage() {
  const navigate = useNavigate();
  const [info, setInfo] = useState<GalleryInfo | null>(null);
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [count, setCount] = useState(0);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [onlySelected, setOnlySelected] = useState(false);
  const [album, setAlbum] = useState('');
  const [viewer, setViewer] = useState<number | null>(null);
  useCloseOnBack(viewer !== null, () => setViewer(null));
  const [notice, setNotice] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [familyOpen, setFamilyOpen] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const loadingMore = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const shownPhotos = useRef(0);

  const submitted = Boolean(info?.event.submitted_at);
  const isHelper = info?.role === 'helper';
  const mainName = firstName(info?.main_name ?? info?.client_name ?? '');
  const { family, reload: reloadFamily } = useFamily(Boolean(info) && !isHelper);
  const limit = info?.event.selection_limit ?? null;

  // The cover arrives once: the photo settles, then the title rises into place.
  useGSAP(() => {
    if (!info) return;
    return whenMotionAllowed(() => {
      gsap.timeline({ defaults: { ease: 'power3.out' } })
        .from('.gallery-cover > img', { scale: 1.08, duration: 1.6, ease: 'power2.out' }, 0)
        .from('.gallery-title-line', { yPercent: 110, duration: 0.9 }, 0.15)
        .from('.gallery-cover-text > :not(h1), .gallery-header-text > :not(h1)', { y: 14, opacity: 0, duration: 0.6, stagger: 0.08 }, 0.35);
    });
  }, { scope: root, dependencies: [Boolean(info)] });

  // New photos fade in one after another (only the first screenful of each page, so it stays quick).
  useGSAP(() => {
    const items = gsap.utils.toArray<HTMLElement>('.gallery-grid > li', root.current);
    const fresh = items.slice(Math.min(shownPhotos.current, items.length)).slice(0, 18);
    shownPhotos.current = items.length;
    if (!fresh.length) return;
    return whenMotionAllowed(() => {
      gsap.fromTo(fresh, { opacity: 0, scale: 0.96 }, {
        opacity: 1, scale: 1, duration: 0.45, stagger: 0.03, ease: 'power2.out', clearProps: 'opacity,transform',
      });
    });
  }, { scope: root, dependencies: [photos] });

  // The chosen count gives a small nudge when it changes.
  useGSAP(() => {
    if (!info) return;
    return whenMotionAllowed(() => {
      gsap.fromTo('.submit-count strong', { scale: 1.25 }, { scale: 1, duration: 0.35, ease: 'back.out(3)' });
    });
  }, { scope: root, dependencies: [info?.selected] });

  const query = useCallback(
    (page: number) => `/client/photos?page=${page}&page_size=60${onlySelected ? '&selected=1' : ''}${album ? `&album=${album}` : ''}`,
    [onlySelected, album],
  );

  const refreshInfo = useCallback(async () => {
    try {
      setInfo(await api<GalleryInfo>('/client/me'));
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) navigate('/gallery/login', { replace: true });
    }
  }, [navigate]);

  useEffect(() => {
    void refreshInfo();
  }, [refreshInfo]);

  useEffect(() => {
    let current = true;
    api<PhotoPage>(query(1))
      .then((data) => {
        if (!current) return;
        shownPhotos.current = 0;
        setPhotos(data.results);
        setCount(data.count);
        setNextPage(data.next_page);
      })
      .catch(() => navigate('/gallery/login', { replace: true }));
    return () => {
      current = false;
    };
  }, [query, navigate]);

  const loadMore = useCallback(async () => {
    if (!nextPage || loadingMore.current) return;
    loadingMore.current = true;
    try {
      const data = await api<PhotoPage>(query(nextPage));
      setPhotos((p) => [...p, ...data.results]);
      setNextPage(data.next_page);
    } finally {
      loadingMore.current = false;
    }
  }, [nextPage, query]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const observer = new IntersectionObserver((entries) => entries[0].isIntersecting && void loadMore(), { rootMargin: '600px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [loadMore]);

  function showNotice(text: string) {
    setNotice(text);
    window.setTimeout(() => setNotice(''), 4000);
  }

  async function toggle(photo: GalleryPhoto, note?: string) {
    if (submitted) return showNotice('Your selection is submitted. Contact the studio to change it.');
    const select = note !== undefined || !photo.selected;
    // Update straight away; undo if the server refuses.
    setPhotos((list) =>
      list.map((p) =>
        p.id === photo.id
          ? {
              ...p,
              selected: select,
              note: note ?? (select ? p.note : ''),
              // A newly chosen photo is this person's; a note change keeps who chose it.
              chosen_by: !select ? null : p.selected ? p.chosen_by : info?.client_name,
              chosen_by_me: !select ? false : p.selected ? p.chosen_by_me : true,
            }
          : p,
      ),
    );
    try {
      const result = await api<{ selected_count: number }>(`/client/selections/${photo.id}`, {
        method: select ? 'PUT' : 'DELETE',
        body: select ? { note: note ?? photo.note } : undefined,
      });
      setInfo((i) => (i ? { ...i, selected: result.selected_count } : i));
    } catch (error) {
      setPhotos((list) => list.map((p) => (p.id === photo.id ? photo : p)));
      showNotice(error instanceof ApiError ? error.message : 'Could not save. Check your connection.');
    }
  }

  async function submit() {
    try {
      await api('/client/submit', { method: 'POST' });
      setConfirming(false);
      await refreshInfo();
      window.scrollTo({ top: 0 });
    } catch (error) {
      setConfirming(false);
      showNotice(error instanceof ApiError ? error.message : 'Could not submit. Try again.');
    }
  }

  async function logout() {
    await api('/client/logout', { method: 'POST' });
    navigate('/gallery/login');
  }

  if (!info) return <Loading label="Opening your gallery" />;
  const atLimit = limit !== null && info.selected >= limit;

  return (
    <div ref={root} className={info.branding?.accent_color ? 'gallery branded' : 'gallery'} style={brandStyle(info.branding?.accent_color)}>
      {info.cover_url ? (
        <header className="gallery-cover">
          <img src={info.cover_url} alt="" />
          <button className="link logout" onClick={logout}>Log out</button>
          <div className="gallery-cover-text">
            <StudioMark info={info} />
            <h1><span className="gallery-title-mask"><span className="gallery-title-line">{info.event.title}</span></span></h1>
            <p>
              {info.photo_count} photos
              {limit ? ` · choose up to ${limit}` : ''}
              {info.event.expires_at ? ` · open until ${new Date(info.event.expires_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })}` : ''}
            </p>
            <button className="big" onClick={() => document.getElementById('photos')?.scrollIntoView({ behavior: 'smooth' })}>
              {submitted ? 'See your selection' : info.selected ? 'Continue choosing' : 'Start choosing'}
            </button>
          </div>
        </header>
      ) : (
        <header className="gallery-header">
          <div className="gallery-header-text">
            <StudioMark info={info} />
            <h1><span className="gallery-title-mask"><span className="gallery-title-line">{info.event.title}</span></span></h1>
            <p>{info.photo_count} photos{limit ? ` · choose up to ${limit}` : ''}</p>
          </div>
          <button className="link logout" onClick={logout}>Log out</button>
        </header>
      )}

      <div id="photos" />
      {submitted ? (
        <div className="banner good" role="status" style={{ marginTop: 16 }}>
          You submitted {info.selected} photos. {info.studio_name} has been told. Thank you!
        </div>
      ) : isHelper ? (
        <p className="gallery-help">
          You are helping {mainName} choose. Tap the heart on the photos you like; {mainName} will see your picks and send
          the final selection.
        </p>
      ) : (
        <p className="gallery-help">
          Tap the heart to choose a photo, or tap the photo to see it large.
          {limit ? ` You can choose up to ${limit}.` : ''} Your choices save as you go.
        </p>
      )}

      <div className="gallery-bar">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={!onlySelected} className={!onlySelected ? 'tab active' : 'tab'} onClick={() => setOnlySelected(false)}>
            All {info.photo_count}
          </button>
          <button role="tab" aria-selected={onlySelected} className={onlySelected ? 'tab active' : 'tab'} onClick={() => setOnlySelected(true)}>
            Selected {info.selected}
          </button>
        </div>
        {!isHelper && !submitted && (
          <button type="button" className="secondary family-button" onClick={() => setFamilyOpen(true)}>
            Invite family
          </button>
        )}
        {info.albums.length > 0 && (
          <select aria-label="Album" value={album} onChange={(e) => setAlbum(e.target.value)}>
            <option value="">All albums</option>
            {info.albums.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        )}
      </div>

      {count === 0 && (
        <div className="empty" style={{ margin: '12px' }}>
          <HeartIcon size={36} />
          {onlySelected ? (
            <>
              <h2>Nothing chosen yet</h2>
              <p>Tap the heart on the photos you love. They will collect here.</p>
              <button className="secondary" onClick={() => setOnlySelected(false)}>See all photos</button>
            </>
          ) : (
            <h2>No photos here</h2>
          )}
        </div>
      )}

      <ul className="gallery-grid">
        {photos.map((p, index) => (
          <li key={p.id} className={p.selected ? 'picked' : ''}>
            <button className="gallery-thumb" onClick={() => setViewer(index)} aria-label="View photo large">
              <img src={p.thumb_url} alt="" loading="lazy" />
            </button>
            <button
              className="heart"
              aria-pressed={p.selected}
              aria-label={
                p.selected && isHelper && !p.chosen_by_me
                  ? `Chosen by ${p.chosen_by}`
                  : p.selected ? 'Remove from selection' : 'Add to selection'
              }
              onClick={(e) => {
                if (!p.selected) popHeart(e.currentTarget);
                void toggle(p);
              }}
              disabled={submitted || (isHelper && p.selected && !p.chosen_by_me)}
            >
              <HeartIcon filled={p.selected} />
            </button>
            {p.selected && p.chosen_by && !p.chosen_by_me && <span className="chosen-by">{firstName(p.chosen_by)}</span>}
            {p.note && <span className="note-dot" title={p.note}>✎</span>}
          </li>
        ))}
      </ul>
      <div ref={sentinel} />
      <StudioContactLinks name={info.studio_name} contact={info.studio_contact} />
      <p className="gallery-foot">
        Gallery by {info.studio_name} · made with <a href="/" rel="noopener">{BRAND_NAME}</a>
      </p>

      {!submitted && (
        <div className="submit-bar">
          <div className="submit-count" aria-live="polite">
            <strong>{info.selected}</strong>{limit ? ` of ${limit}` : ''} chosen
            {limit ? (
              <span className="muted">{atLimit ? ' · limit reached' : ` · ${limit - info.selected} left`}</span>
            ) : null}
            {limit ? (
              <div className="meter" aria-hidden="true">
                <span style={{ width: `${Math.min(100, (info.selected / limit) * 100)}%` }} />
              </div>
            ) : null}
          </div>
          {isHelper ? (
            <span className="muted helper-note">{mainName} will send the final selection</span>
          ) : (
            <button onClick={() => { void reloadFamily(); setConfirming(true); }} disabled={info.selected === 0}>Send selection</button>
          )}
        </div>
      )}

      {notice && <div className="toast" role="alert">{notice}</div>}

      {confirming && (
        <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
          <div className="dialog">
            <h2 id="confirm-title">Send {info.selected} photos to {info.studio_name}?</h2>
            {family && family.helpers.some((h) => h.chosen > 0) && (
              <p className="family-summary">
                You chose {family.you.chosen}
                {family.helpers.filter((h) => h.chosen > 0).map((h) => ` · ${firstName(h.client_name)} chose ${h.chosen}`).join('')}.
                You can remove any of them before sending.
              </p>
            )}
            <p>
              The studio will prepare these photos for printing. After you send, the selection is locked; to change it,
              ask the studio to reopen it.
            </p>
            <div className="actions">
              <button onClick={submit}>Send selection</button>
              <button className="secondary" onClick={() => setConfirming(false)} autoFocus>Keep choosing</button>
            </div>
          </div>
        </div>
      )}

      {familyOpen && (
        <FamilyPanel
          eventTitle={info.event.title}
          studioName={info.studio_name}
          onClose={() => {
            setFamilyOpen(false);
            void reloadFamily();
          }}
        />
      )}

      {viewer !== null && photos[viewer] && (
        <Viewer
          photos={photos}
          index={viewer}
          onIndex={(i) => {
            setViewer(i);
            if (i >= photos.length - 5) void loadMore();
          }}
          onClose={() => setViewer(null)}
          onToggle={toggle}
          readOnly={submitted}
        />
      )}
    </div>
  );
}

const hqPath = (p: GalleryPhoto) => (p.has_hq ? `/client/photos/${p.id}/hq` : null);

function Viewer({ photos, index, onIndex, onClose, onToggle, readOnly }: {
  photos: GalleryPhoto[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  onToggle: (p: GalleryPhoto, note?: string) => void;
  readOnly: boolean;
}) {
  const photo = photos[index];
  const [note, setNote] = useState(photo.note);
  const stage = useRef<HTMLDivElement>(null);
  const lastIndex = useRef(index);

  // The viewer fades up when it opens; each new photo slides in from the side it came from.
  useGSAP(() => whenMotionAllowed(() => {
    const step = Math.sign(index - lastIndex.current);
    lastIndex.current = index;
    gsap.fromTo('.viewer-stage img', { opacity: 0, x: step * 28 }, { opacity: 1, x: 0, duration: 0.3, ease: 'power2.out' });
  }), { scope: stage, dependencies: [index] });
  const closeButton = useRef<HTMLButtonElement>(null);

  // Keyboard and screen-reader users land in the viewer, and return to the grid after.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    return () => opener?.focus();
  }, []);

  useEffect(() => setNote(photo.note), [photo.id, photo.note]);

  const go = useCallback(
    (step: number) => {
      const next = index + step;
      if (next >= 0 && next < photos.length) onIndex(next);
    },
    [index, photos.length, onIndex],
  );

  const zoom = useZoom(stage, photo.id, go);
  const toggleZoom = zoom.toggle;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'z') toggleZoom();
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, onClose, toggleZoom]);

  // Preload neighbours so swiping feels instant.
  useEffect(() => {
    [photos[index + 1], photos[index - 1]].forEach((p) => p && (new Image().src = p.preview_url));
  }, [index, photos]);

  // The HQ copy replaces the small image once loaded; then the next photo's is fetched ahead.
  const { src, isHq } = useBestImage(photo.preview_url, hqPath(photo));
  const next = photos[index + 1];
  useEffect(() => {
    const path = next && hqPath(next);
    if (isHq && path) void loadHq(path);
  }, [isHq, next]);

  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label="Photo viewer">
      <div className="viewer-top">
        <span>{index + 1} / {photos.length}</span>
        <span className="viewer-actions">
          <button className="viewer-close" onClick={() => toggleZoom()} aria-label={zoom.zoomed ? 'Zoom out' : 'Zoom in'}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" /><path d={zoom.zoomed ? 'M20 20l-4-4M8 11h6' : 'M20 20l-4-4M8 11h6M11 8v6'} />
            </svg>
          </button>
          <button ref={closeButton} className="viewer-close" onClick={onClose} aria-label="Close">✕</button>
        </span>
      </div>
      <div className={zoom.zoomed ? 'viewer-stage zoomed' : 'viewer-stage'} ref={stage} {...zoom.handlers}>
        <button className="viewer-nav prev" onClick={() => go(-1)} disabled={index === 0} aria-label="Previous photo">‹</button>
        <div className="viewer-zoom" style={zoom.style}>
          <img src={src} alt="" className={photo.has_hq ? 'fill' : undefined} draggable={false} />
        </div>
        <button className="viewer-nav next" onClick={() => go(1)} disabled={index === photos.length - 1} aria-label="Next photo">›</button>
      </div>
      <div className="viewer-bottom">
        <button className={photo.selected ? 'pick picked' : 'pick'} onClick={(e) => { if (!photo.selected) popHeart(e.currentTarget.querySelector('svg')); onToggle(photo); }} disabled={readOnly} aria-pressed={photo.selected}>
          <HeartIcon filled={photo.selected} size={20} />
          {photo.selected ? 'Chosen' : 'Choose this photo'}
        </button>
        {photo.selected && !readOnly && (
          <form className="note-form" onSubmit={(e) => { e.preventDefault(); onToggle(photo, note); }}>
            <input aria-label="Note for the studio" placeholder="Note for the studio, e.g. album cover" maxLength={500}
              value={note} onChange={(e) => setNote(e.target.value)} />
            <button type="submit" className="secondary" disabled={note === photo.note}>Save note</button>
          </form>
        )}
        {readOnly && photo.note && <p className="muted">Note: {photo.note}</p>}
      </div>
    </div>
  );
}
