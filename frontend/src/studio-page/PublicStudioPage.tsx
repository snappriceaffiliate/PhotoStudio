import { useEffect, useState, type CSSProperties } from 'react';
import { Link, useParams } from 'react-router';
import { api, ApiError } from '../api/client';
import { brandStyle, logoClass, type StudioBranding } from '../branding/brand';
import { BRAND_NAME } from '../components/Brand';
import { Field, FormMessage, useSubmit } from '../components/Form';
import { Loading } from '../components/Layouts';
import { StatusScreen } from '../components/StatusScreens';
import { rupees, todayIso } from '../clients/bookings';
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

  const [cover, ...rest] = page.photos;
  const hello = whatsappLink(`Hello ${page.name}, I saw your page and would like to ask about our event.`, page.phone);
  const colours = brandStyle(page.branding?.accent_color);
  return (
    <div className={colours ? 'sp branded' : 'sp'} style={colours}>
      {!page.live && (
        <p className="sp-draft" role="status">Only your studio can see this page. <Link to="/settings/page">Publish it</Link> to share it.</p>
      )}
      <header className={cover ? 'sp-cover' : 'sp-cover empty-cover'}>
        {cover && <img src={cover.url} alt="" width={cover.width} height={cover.height} fetchPriority="high" />}
        <div className="sp-cover-words">
          {page.branding?.logo_url && <img className={logoClass(page.branding.logo_tone)} src={page.branding.logo_url} alt="" />}
          <h1>{page.name}</h1>
          {page.areas && <p>{page.areas}</p>}
          <a className="button light" href="#enquire">Check your date</a>
        </div>
      </header>

      <main id="main">
        <section className="sp-intro" aria-label="About the studio">
          {page.about && <p className="sp-about">{page.about}</p>}
          <dl>
            {page.services.length > 0 && <div><dt>What we do</dt><dd>{page.services.join(', ')}</dd></div>}
            {page.starting_price !== null && <div><dt>Packages from</dt><dd className="sp-price">{rupees(page.starting_price)}</dd></div>}
            {page.instagram && (
              <div><dt>Instagram</dt><dd><a href={`https://www.instagram.com/${page.instagram}/`} target="_blank" rel="noopener noreferrer">@{page.instagram}</a></dd></div>
            )}
            {page.website && (
              <div><dt>Website</dt><dd><a href={page.website} target="_blank" rel="noopener noreferrer nofollow">{page.website.replace(/^https?:\/\/(www\.)?|\/$/g, '')}</a></dd></div>
            )}
          </dl>
        </section>

        {rest.length > 0 && (
          <ul className="sp-photos" aria-label={`Photos by ${page.name}`}>
            {rest.map((p, i) => (
              <li key={p.id} style={{ '--ratio': p.width / p.height } as CSSProperties}>
                <img src={p.url} alt={`Photo ${i + 2} by ${page.name}`} width={p.width} height={p.height} loading="lazy" />
              </li>
            ))}
          </ul>
        )}

        <section className="sp-enquire" id="enquire" aria-labelledby="enquire-title">
          <div>
            <h2 id="enquire-title">Is your date free?</h2>
            <p>Send your date and {page.name} will reply on WhatsApp.</p>
            {page.phone && (
              <p>
                <a className="button whatsapp" href={hello} target="_blank" rel="noopener noreferrer">Chat on WhatsApp</a>
                <a className="sp-phone" href={`tel:+${page.phone}`}>Call {formatPhone(page.phone)}</a>
              </p>
            )}
          </div>
          <EnquiryForm slug={slug!} studio={page.name} live={page.live} />
        </section>
      </main>

      <footer className="sp-foot"><a href="/">Made with {BRAND_NAME}</a></footer>
      <div className="sp-bar">
        <a className="button" href="#enquire">Check your date</a>
        {page.phone && <a className="button whatsapp" href={hello} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
      </div>
    </div>
  );
}

const BLANK = { name: '', phone: '', email: '', occasion: 'Wedding', date: '', venue: '', message: '', company: '' };

function EnquiryForm({ slug, studio, live }: { slug: string; studio: string; live: boolean }) {
  const [form, setForm] = useState(BLANK);
  const [sent, setSent] = useState(false);
  const set = (key: keyof typeof BLANK) =>
    (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const { busy, error, fields, onSubmit } = useSubmit(async () => {
    await api(`/public/studios/${encodeURIComponent(slug)}/enquiries`, { method: 'POST', body: { ...form, date: form.date || null } });
    setSent(true);
  });

  if (sent) {
    return (
      <div className="sp-sent" role="status">
        <h3>Enquiry sent</h3>
        <p>{studio} has your details and will contact you on {form.phone}.</p>
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit} noValidate>
      <FormMessage error={error} />
      <fieldset className="plain-fieldset" disabled={busy || !live}>
        <div className="row">
          <Field label="Your name" name="name" value={form.name} onChange={set('name')} errors={fields} maxLength={150} autoComplete="name" required />
          <Field label="WhatsApp number" name="phone" type="tel" value={form.phone} onChange={set('phone')} errors={fields} autoComplete="tel" required />
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="field-occasion">Occasion</label>
            <select id="field-occasion" name="occasion" value={form.occasion} onChange={set('occasion')}>
              {OCCASIONS.map((o) => <option key={o}>{o}</option>)}
            </select>
          </div>
          <Field label="Date (if you know it)" name="date" type="date" min={todayIso()} value={form.date} onChange={set('date')} errors={fields} />
        </div>
        <div className="row">
          <Field label="City or venue" name="venue" value={form.venue} onChange={set('venue')} errors={fields} maxLength={200} />
          <Field label="Email (optional)" name="email" type="email" value={form.email} onChange={set('email')} errors={fields} autoComplete="email" />
        </div>
        <div className="field">
          <label htmlFor="field-message">Message (optional)</label>
          <textarea id="field-message" name="message" className="text" rows={3} maxLength={1000} value={form.message} onChange={set('message')} />
        </div>
        {/* People never see this box; programs that fill every box do, and are ignored. */}
        <div className="sp-hidden" aria-hidden="true">
          <label>Company <input name="company" tabIndex={-1} autoComplete="off" value={form.company} onChange={set('company')} /></label>
        </div>
        <button type="submit" disabled={busy || !live}>{busy ? 'Sending…' : 'Send enquiry'}</button>
        <p className="field-hint">{live ? `Your details go only to ${studio}.` : 'The form works once you publish the page.'}</p>
      </fieldset>
    </form>
  );
}
