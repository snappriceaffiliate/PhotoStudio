/** WhatsApp "click to chat" links: open WhatsApp with the gallery invitation typed in. */

/*
 * The messages use WhatsApp's own formatting: *bold* for names and labels, ```monospace``` for
 * the login so it is easy to read and copy exactly, a numbered list for the steps and a
 * "> " quote for the side note. Links stay on a line of their own, never inside formatting,
 * so WhatsApp keeps them tappable.
 */

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** *bold*, unless the text has its own asterisks (WhatsApp would pair them up wrongly). */
export function bold(text: string): string {
  const t = text.trim();
  return t && !t.includes('*') ? `*${t}*` : t;
}

/** Monospace, so a username or password reads and copies exactly. */
const code = (text: string) => (text && !text.includes('`') ? `\`\`\`${text}\`\`\`` : text);

const signOff = (studioName: string) => (studioName.trim() ? `— ${bold(studioName)}` : '');

export interface Invitation {
  clientName: string;
  studioName: string;
  eventTitle: string;
  galleryUrl: string;
  username: string;
  password: string;
  selectionLimit?: number | null;
}

export function invitationText(i: Invitation): string {
  const limit = i.selectionLimit ? `You can choose up to ${i.selectionLimit} photos. ` : '';
  return [
    `Hello ${firstName(i.clientName)}, your photos from ${bold(i.eventTitle)} are ready to choose.`,
    '',
    '1. Open the gallery',
    '2. Tap ♡ on the photos you want printed',
    '3. Press *Submit* when you are done',
    '',
    `${limit}Your choices save as you go.`,
    '',
    '*Gallery*',
    i.galleryUrl,
    '',
    `*Username:* ${code(i.username)}`,
    `*Password:* ${code(i.password)}`,
    '',
    '> Want family to help choose? Tap “Invite family” in the gallery instead of forwarding this message.',
    '',
    signOff(i.studioName),
  ].join('\n').trimEnd();
}

export interface FamilyInvitation {
  helperName: string;
  mainName: string;
  eventTitle: string;
  galleryUrl: string;
  username: string;
  password: string;
  studioName: string;
}

/** Sent by the main client to a relative they invite to help choose. */
export function familyInvitationText(i: FamilyInvitation): string {
  const main = firstName(i.mainName);
  return [
    `Hello ${firstName(i.helperName)}, ${main} would like your help choosing photos from ${bold(i.eventTitle)}.`,
    '',
    `Open the gallery and tap ♡ on the photos you like. ${main} will see your picks and send the final selection.`,
    '',
    '*Gallery*',
    i.galleryUrl,
    '',
    `*Username:* ${code(i.username)}`,
    `*Password:* ${code(i.password)}`,
    '',
    signOff(i.studioName),
  ].join('\n').trimEnd();
}

export interface Reminder {
  clientName: string;
  studioName: string;
  eventTitle: string;
  galleryUrl: string;
  username: string;
  selected: number;
  selectionLimit?: number | null;
  /** The gallery closes after this date (YYYY-MM-DD), when the reminder is because of it. */
  closesOn?: string | null;
}

/** A reminder for a client who has not submitted. The password was in the first message and
 * the server keeps only a hash of it, so the reminder points back to that message. */
export function reminderText(r: Reminder): string {
  const chosen = r.selected
    ? `You have chosen ${r.selected}${r.selectionLimit ? ` of ${r.selectionLimit}` : ''} so far; your choices are saved.`
    : '';
  const closes = r.closesOn
    ? `*The gallery closes after ${new Date(`${r.closesOn}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}*, so please submit by then.`
    : '';
  return [
    `Hello ${firstName(r.clientName)}, a gentle reminder to choose your photos from ${bold(r.eventTitle)}.`,
    ...(chosen || closes ? ['', [chosen, closes].filter(Boolean).join(' ')] : []),
    '',
    'Open the gallery, tap ♡ on the photos you want printed, and press *Submit* when you are done.',
    '',
    '*Gallery*',
    r.galleryUrl,
    '',
    `*Username:* ${code(r.username)}`,
    '',
    '> Use the password from our earlier message. If you cannot find it, reply here and we will send a new one.',
    '',
    signOff(r.studioName),
  ].join('\n').trimEnd();
}

/**
 * wa.me link. With a number (country code + digits, as the server stores it) WhatsApp opens
 * that chat; without one, the studio picks the contact inside WhatsApp.
 */
export function whatsappLink(text: string, phone?: string | null): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function formatPhone(digits: string): string {
  if (digits.startsWith('91') && digits.length === 12) return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  return `+${digits}`;
}
