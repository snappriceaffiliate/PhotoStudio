/** Studio Products: the shapes the API sends, and how prices and labels are written. */

export const CATEGORIES = [
  ['cameras', 'Cameras'],
  ['lenses', 'Lenses'],
  ['lighting', 'Lighting'],
  ['support', 'Tripods and gimbals'],
  ['drones', 'Drones'],
  ['audio', 'Audio'],
  ['backdrops', 'Backdrops and props'],
  ['albums', 'Albums and frames'],
  ['printing', 'Printers and paper'],
  ['computers', 'Computers and storage'],
  ['other', 'Other'],
] as const;

export const CONDITIONS = [
  ['new', 'New'],
  ['like_new', 'Like new'],
  ['good', 'Good'],
  ['fair', 'Fair'],
] as const;

const labelIn = (list: readonly (readonly [string, string])[], key: string) => list.find(([k]) => k === key)?.[1] ?? key;
export const categoryLabel = (key: string) => labelIn(CATEGORIES, key);
export const conditionLabel = (key: string) => labelIn(CONDITIONS, key);

export interface ListingSummary {
  id: string;
  title: string;
  category: string;
  condition: string;
  city: string;
  sale_price: number | null;
  rent_per_day: number | null;
  deposit: number | null;
  cover_url: string | null;
  seller: { name: string; kind: 'studio' | 'vendor' };
}

export interface ListingPhoto {
  id: string;
  url: string;
  thumb_url: string;
}

export interface ListingDetail extends ListingSummary {
  description: string;
  photos: ListingPhoto[];
}

export type ListingStatus = 'draft' | 'pending' | 'live' | 'rejected' | 'paused' | 'sold';

export interface MyListing extends ListingDetail {
  status: ListingStatus;
  review_note: string;
  enquiry_count: number;
}

export interface ListingPage {
  count: number;
  next_page: number | null;
  cities: string[];
  results: ListingSummary[];
}

export interface Enquiry {
  id: string;
  listing_id: string;
  listing_title: string;
  kind: 'buy' | 'rent';
  name: string;
  phone: string;
  message: string;
  from_date: string | null;
  to_date: string | null;
  created_at: string;
}

export const STATUS_LABELS: Record<ListingStatus, string> = {
  draft: 'Draft',
  pending: 'Waiting for approval',
  live: 'Live',
  rejected: 'Changes needed',
  paused: 'Paused',
  sold: 'Sold',
};

export const MAX_PHOTOS = 6;

export const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/** A date from the API ("2027-01-24") as "24 Jan 2027", without shifting the day by timezone. */
export function dayLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** What the buyer's WhatsApp message to the seller says. */
export function enquiryText(listing: { title: string; id: string }, e: { kind: 'buy' | 'rent'; name: string; message: string; from_date: string; to_date: string }, origin: string): string {
  const want = e.kind === 'rent' ? `rent *${listing.title}* from ${dayLabel(e.from_date)} to ${dayLabel(e.to_date)}` : `buy *${listing.title}*`;
  return [`Hello, I am ${e.name.trim()}. I would like to ${want}.`, e.message.trim(), `${origin}/products/${listing.id}`]
    .filter(Boolean)
    .join('\n\n');
}
