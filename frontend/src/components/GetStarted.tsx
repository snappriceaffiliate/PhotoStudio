/** The first steps of a new studio or vendor. They tick themselves; only the next one has a button. */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import type { User } from '../auth/types';

export interface Step { title: string; text: string; done: boolean; to?: string; go?: string }
export interface StudioStart { done: { event: boolean; photos: boolean; shared: boolean; chosen: boolean }; next_id: string | null; logo: boolean }
export interface VendorStart { done: { profile: boolean; product: boolean; sent: boolean; live: boolean }; next_id: string | null }

export function studioSteps({ done, next_id }: StudioStart, user: User): Step[] {
  const event = next_id ? `/events/${next_id}` : '/events';
  return [
    // The banner at the top of the page sends the link again.
    ...(user.sharing?.confirm_email_first === false ? [] : [{ title: 'Confirm your email', text: `Open the link we sent to ${user.email}.`, done: user.email_verified }]),
    { title: 'Create your first event', text: 'One for each wedding or shoot.', done: done.event, to: '/events?new=1', go: 'Create event' },
    { title: 'Upload the photos', text: 'Choose the folder on your computer. Your originals stay there.', done: done.photos, to: event, go: 'Upload photos' },
    { title: 'Send the gallery to your client', text: 'They get a private link on WhatsApp.', done: done.shared, to: event, go: 'Share gallery' },
    { title: 'See what they picked', text: 'Their favourites appear in the event once they submit.', done: done.chosen, to: event, go: 'Open event' },
  ];
}

export function vendorSteps({ done, next_id }: VendorStart): Step[] {
  return [
    { title: 'Complete your business profile', text: 'Add your city, so buyers know where you are.', done: done.profile, to: '/settings/profile', go: 'Complete profile' },
    { title: 'Add your first product', text: 'Photos, and a price or a day rate.', done: done.product, to: '/my-products/new', go: 'Add product' },
    { title: 'Send it for approval', text: 'We check every product before buyers see it.', done: done.sent, to: next_id ? `/my-products/${next_id}` : undefined, go: 'Finish product' },
    { title: 'Your product goes live', text: 'We email you when it is approved. Buyers then contact you on WhatsApp.', done: done.live },
  ];
}

export function GetStarted({ steps, watch, onHide, children }: { steps: Step[]; watch: string; onHide: () => void; children?: ReactNode }) {
  const [error, setError] = useState('');
  // Steps without a button (such as the email) do not hold up the ones after them.
  const next = steps.find((s) => !s.done && s.to);
  async function hide() {
    try {
      await api('/studio/home', { method: 'POST' });
      onHide();
    } catch {
      setError('Could not hide the list. Try again.');
    }
  }
  return (
    <section className="panel get-started" aria-labelledby="start-title">
      <div className="head">
        <h2 id="start-title">Get started</h2>
        <span className="muted">{steps.filter((s) => s.done).length} of {steps.length} done</span>
      </div>
      <ol>
        {steps.map((s, i) => (
          <li key={s.title} className={s.done ? 'done' : s === next ? 'next' : undefined}>
            <span className="mark" aria-hidden="true">{s.done ? '✓' : i + 1}</span>
            <div>
              <strong>{s.title}</strong>{s.done && <span className="sr-only"> (done)</span>}
              {!s.done && <p>{s.text}</p>}
            </div>
            {s === next && <Link className="button" to={s.to!}>{s.go}</Link>}
          </li>
        ))}
      </ol>
      {children && <p className="other">{children}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <p className="foot">
        <Link to={`${watch}#watch`} target="_blank">Watch how it works</Link>
        <button type="button" className="link" onClick={() => void hide()}>Hide this list</button>
      </p>
    </section>
  );
}
