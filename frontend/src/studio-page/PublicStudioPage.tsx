import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, ApiError } from '../api/client';
import { brandStyle, logoClass, type StudioBranding } from '../branding/brand';
import { BRAND_NAME } from '../components/Brand';
import { Field, FormMessage, useSubmit } from '../components/Form';
import { Loading } from '../components/Layouts';
import { Mosaic, PhotoViewer } from '../components/Mosaic';
import { StatusScreen } from '../components/StatusScreens';
import { rupees, todayIso } from '../clients/bookings';
import { StudioPosts } from '../community/StudioPosts';
import { formatPhone, whatsappLink } from '../share/whatsapp';
import './studio-page.css';

export interface PagePhoto { id: string; url: string; width: number; height: number }

interface PublicPage {
  live: boolean;
  name: string;
  about: string;
  services: string[];
  areas: string;
  starting_price: number | null;
  photos: PagePhoto[];
  phone: string;
  website: string;
  instagram: string;
  branding: StudioBranding | null;
}

const OCCASIONS = ['Wedding', 'Engagement', 'Reception', 'Pre-wedding shoot', 'Baby shower', 'Birthday', 'Other'];

/** /s/<address>: a studio's own page for couples, with its photos and an enquiry form. */
export default function PublicStudioPage() {
  const { slug } = useParams();
  const [page, setPage] = useState<PublicPage | null>(null);
  const [failed, setFailed] = useState<'' | 'missing' | 'offline'>('');

  useEffect(() => {
    api<PublicPage>(`/public/studios/${encodeURIComponent(slug ?? '')}`).then((p) => {
      setPage(p);
      document.title = p.areas ? `${p.name}: wedding photography in ${p.areas}` : `${p.name}: wedding photography`;
    }).catch((err) => setFailed(err instanceof ApiError && err.status === 404 ? 'missing' : 'offline'));
  }, [slug]);

  if (failed === 'missing') {
    return (
      <StatusScreen code="404" title="This page is not available"
        actions={<Link className="button" to="/">Go to {BRAND_NAME}</Link>}>
        <p>The studio may have changed its address or taken the page down. Ask them for the latest link.</p>
      </StatusScreen>
    );
  }
  if (failed) {
    return (
      <StatusScreen code="Oops" title="Could not open this page"
        actions={<button type="button" onClick={() => window.location.reload()}>Try again</button>}>
        <p>Check your connection and try again.</p>
      </StatusScreen>
    );
  }
  if (!page) return <Loading />;

  return <StudioPage slug={slug!} page={page} />;
}

function StudioPage({ slug, page }: { slug: string; page: PublicPage }) {
  const [open, setOpen] = useState<number | null>(null);
  const [formInView, setFormInView] = useState(true);
  const card = useRef<HTMLDivElement>(null);

  // On phones, the bar at the bottom appears once the enquiry card has scrolled away.
  useEffect(() => {
    if (!card.current) return;
    const watch = new IntersectionObserver(([entry]) => setFormInView(entry.isIntersecting));
    watch.observe(card.current);
    return () => watch.disconnect();
  }, []);

  const cover = page.photos[0];
  const hasAbout = Boolean(page.about || page.services.length);
  // With enough photos, the second one stands beside the words about the studio.
  const beside = hasAbout && page.photos.length >= 4 ? page.photos[1] : null;
  const from = beside ? 2 : 1;
  const gallery = page.photos.slice(from);
  const hello = whatsappLink(`Hello ${page.name}, I saw your page and would like to ask about our event.`, page.phone);
  const colours = brandStyle(page.branding?.accent_color);
  return (
    <div className={colours ? 'sp branded' : 'sp'} style={colours}>
      {!page.live && (
        <p className="sp-draft" role="status">Only your studio can see this page. <Link to="/settings/page">Publish it</Link> to share it.</p>
      )}
      <header className={cover ? 'sp-hero' : 'sp-hero no-photo'}>
        {cover && <img className="sp-hero-photo" src={cover.url} alt="" width={cover.width} height={cover.height} fetchPriority="high" />}
        <div className="sp-hero-inner">
          <div className="sp-hero-words">
            {page.branding?.logo_url && <img className={logoClass(page.branding.logo_tone)} src={page.branding.logo_url} alt="" />}
            <h1>{page.name}</h1>
            {page.areas && <p>{page.areas}</p>}
          </div>
          <div className="sp-card" id="enquire" ref={card}>
            <EnquiryForm slug={slug} studio={page.name} live={page.live} />
          </div>
        </div>
      </header>

      <main id="main">
        {hasAbout && (
          <section className={beside ? 'sp-about with-photo' : 'sp-about'} aria-labelledby="about-title">
            {beside && (
              <button type="button" className="sp-about-photo" aria-label={`Open photo 2 by ${page.name}`} onClick={() => setOpen(1)}>
                <img src={beside.url} alt="" width={beside.width} height={beside.height} loading="lazy" />
              </button>
            )}
            <div className="sp-about-words">
              <h2 id="about-title">About {page.name}</h2>
              {page.about && <p className={page.about.length > 220 ? 'sp-story long' : 'sp-story'}>{page.about}</p>}
              {page.services.length > 0 && (
                <>
                  <h3>What we do</h3>
                  <ul className="sp-services">{page.services.map((s) => <li key={s}>{s}</li>)}</ul>
                </>
              )}
            </div>
          </section>
        )}

        <section className="sp-facts" aria-label="Price and contact">
          {page.starting_price !== null && (
            <div className="sp-price">
              <p>Packages from</p>
              <strong>{rupees(page.starting_price)}</strong>
              <p>The final price depends on your date, your venue and what you need.</p>
            </div>
          )}
          <div className="sp-contact">
            <a className="button light big" href="#enquire">Check your date</a>
            {page.phone && <a className="button whatsapp big" href={hello} target="_blank" rel="noopener noreferrer">Chat on WhatsApp</a>}
            <ul>
              {page.phone && <li><a href={`tel:+${page.phone}`}>Call {formatPhone(page.phone)}</a></li>}
              {page.instagram && <li>Instagram <a href={`https://www.instagram.com/${page.instagram}/`} target="_blank" rel="noopener noreferrer">@{page.instagram}</a></li>}
              {page.website && <li>Website <a href={page.website} target="_blank" rel="noopener noreferrer nofollow">{page.website.replace(/^https?:\/\/(www\.)?|\/$/g, '')}</a></li>}
            </ul>
          </div>
        </section>

        {gallery.length > 0 && (
          <section className="sp-work" aria-labelledby="work-title">
            <h2 id="work-title">Our work</h2>
            <Mosaic photos={gallery} by={page.name} first={from + 1} onOpen={(i) => setOpen(i + from)} />
          </section>
        )}

        {page.live && <StudioPosts slug={slug} name={page.name} />}
      </main>

      <footer className="sp-foot"><a href="/">Made with {BRAND_NAME}</a></footer>
      <div className={formInView ? 'sp-bar away' : 'sp-bar'}>
        <a className="button" href="#enquire">Check your date</a>
        {page.phone && <a className="button whatsapp" href={hello} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
      </div>
      {open !== null && <PhotoViewer photos={page.photos} by={page.name} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />}
    </div>
  );
}

const BLANK = { name: '', phone: '', email: '', occasion: 'Wedding', date: '', venue: '', message: '', company: '' };

function EnquiryForm({ slug, studio, live }: { slug: string; studio: string; live: boolean }) {
  const [form, setForm] = useState(BLANK);
  const [sent, setSent] = useState(false);
  const [more, setMore] = useState(false);
  const set = (key: keyof typeof BLANK) =>
    (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const { busy, error, fields, onSubmit } = useSubmit(async () => {
    await api(`/public/studios/${encodeURIComponent(slug)}/enquiries`, { method: 'POST', body: { ...form, date: form.date || null } });
    setSent(true);
  });

  if (sent) {
    return (
      <div className="sp-sent" role="status">
        <h2>Enquiry sent</h2>
        <p>{studio} has your details and will contact you on {form.phone}.</p>
      </div>
    );
  }
  // Open the extra boxes when the server found a mistake in one of them.
  const showMore = more || ['venue', 'email', 'message'].some((name) => fields[name]);
  return (
    <form onSubmit={onSubmit} noValidate>
      <h2>Is your date free?</h2>
      <p className="sp-card-lead">Send your date and {studio} will reply on WhatsApp.</p>
      <FormMessage error={error} />
      <fieldset className="plain-fieldset" disabled={busy || !live}>
        <Field label="Your name" name="name" value={form.name} onChange={set('name')} errors={fields} maxLength={150} autoComplete="name" required />
        <Field label="WhatsApp number" name="phone" type="tel" value={form.phone} onChange={set('phone')} errors={fields} autoComplete="tel" required />
        <div className="row">
          <Field label="Date" name="date" type="date" min={todayIso()} value={form.date} onChange={set('date')} errors={fields} />
          <div className="field">
            <label htmlFor="field-occasion">Occasion</label>
            <select id="field-occasion" name="occasion" value={form.occasion} onChange={set('occasion')}>
              {OCCASIONS.map((o) => <option key={o}>{o}</option>)}
            </select>
          </div>
        </div>
        <details className="sp-more" open={showMore} onToggle={(e) => setMore(e.currentTarget.open)}>
          <summary>Add venue, email or a message</summary>
          <Field label="City or venue" name="venue" value={form.venue} onChange={set('venue')} errors={fields} maxLength={200} />
          <Field label="Email (optional)" name="email" type="email" value={form.email} onChange={set('email')} errors={fields} autoComplete="email" />
          <div className="field">
            <label htmlFor="field-message">Message (optional)</label>
            <textarea id="field-message" name="message" className="text" rows={3} maxLength={1000} value={form.message} onChange={set('message')} />
          </div>
        </details>
        {/* People never see this box; programs that fill every box do, and are ignored. */}
        <div className="sp-hidden" aria-hidden="true">
          <label>Company <input name="company" tabIndex={-1} autoComplete="off" value={form.company} onChange={set('company')} /></label>
        </div>
        <button type="submit" className="wide-button" disabled={busy || !live}>{busy ? 'Sending…' : 'Send enquiry'}</button>
        <p className="field-hint">{live ? `Your details go only to ${studio}. Leave the date empty if it is not fixed.` : 'The form works once you publish the page.'}</p>
      </fieldset>
    </form>
  );
}
