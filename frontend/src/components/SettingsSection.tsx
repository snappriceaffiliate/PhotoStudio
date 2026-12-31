/**
 * One settings card: a taupe icon tile, a title and a short description, then the form.
 * On wide screens a `split` section puts the title beside the form, like a settings sheet.
 */
import type { ReactNode } from 'react';

const ICONS = {
  studio: <><path d="M4 10.5 5.5 5h13L20 10.5" /><path d="M4 10.5h16v1a2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0" /><path d="M5.5 13.5V19h13v-5.5" /><path d="M10 19v-3.5h4V19" /></>,
  person: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 19.5a7 7 0 0 1 14 0" /></>,
  lock: <><rect x="5" y="10.5" width="14" height="9.5" rx="2.5" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /><path d="M12 14.5v2" /></>,
  image: <><rect x="4" y="5" width="16" height="14" rx="3" /><circle cx="9.5" cy="10" r="1.6" /><path d="m5 17.5 4.5-4.5 3 3 2-2 4.5 4.5" /></>,
  palette: <><path d="M12 4a8 8 0 1 0 0 16c1.2 0 1.8-.8 1.8-1.7 0-1.2-1-1.5-1-2.6 0-.9.7-1.6 1.6-1.6H17a3 3 0 0 0 3-3C20 7.3 16.4 4 12 4Z" /><circle cx="8" cy="11" r="1" /><circle cx="10.5" cy="7.8" r="1" /><circle cx="14.5" cy="7.8" r="1" /></>,
  invite: <><circle cx="10" cy="8.5" r="3.5" /><path d="M3.5 19.5a6.5 6.5 0 0 1 11.6-4" /><path d="M18 14v6M15 17h6" /></>,
  team: <><circle cx="9" cy="9" r="3" /><circle cx="16.5" cy="10" r="2.5" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0" /><path d="M14.5 15.2A4.5 4.5 0 0 1 21 19" /></>,
  wallet: <><rect x="3.5" y="6" width="17" height="13" rx="3" /><path d="M3.5 10h17M15 14.5h2" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></>,
};

export type SettingsIcon = keyof typeof ICONS;

export function SettingsSection({ icon, title, description, split = false, id, children }: {
  icon: SettingsIcon;
  title: string;
  description?: ReactNode;
  split?: boolean;
  id?: string;
  children: ReactNode;
}) {
  const headingId = id ?? `settings-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  return (
    <section className={split ? 'panel settings-section split' : 'panel settings-section'} aria-labelledby={headingId}>
      <div className="settings-section-head">
        <span className="icon-tile" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
            strokeLinecap="round" strokeLinejoin="round">{ICONS[icon]}</svg>
        </span>
        <div>
          <h2 id={headingId}>{title}</h2>
          {description && <p className="muted">{description}</p>}
        </div>
      </div>
      <div className="settings-section-body">{children}</div>
    </section>
  );
}
