/** Clients, bookings and payments: the shapes the API returns and how they read on screen. */
import { bold } from '../share/whatsapp';

export const STAGES = [
  { key: 'enquiry', label: 'Enquiry' },
  { key: 'booked', label: 'Booked' },
  { key: 'shot', label: 'Shot' },
  { key: 'shared', label: 'Photos shared' },
  { key: 'selected', label: 'Selection received' },
  { key: 'album', label: 'Album' },
  { key: 'delivered', label: 'Delivered' },
] as const;

export type Stage = (typeof STAGES)[number]['key'] | 'cancelled';

export const stageLabel = (stage: Stage) =>
  stage === 'cancelled' ? 'Cancelled' : STAGES.find((s) => s.key === stage)!.label;

export interface WeddingFunction {
  id?: string;
  name: string;
  date: string | null;
  venue: string;
}

export interface PlanItem {
  id: string;
  label: string;
  amount: number;
  due_on: string;
  remaining: number;
  state: 'paid' | 'due' | 'overdue';
}

export interface Money {
  price: number | null;
  paid: number;
  balance: number;
  overdue: number;
  due_soon: number;
  next_due: { label: string; amount: number; due_on: string } | null;
  plan: PlanItem[];
  unplanned: number;
}

export interface Payment {
  id: string;
  receipt_no: number;
  amount: number;
  received_on: string;
  method: keyof typeof METHODS;
  note: string;
  cancelled_at: string | null;
}

/** A row on the Clients page. `money` is null for staff who may not see payments. */
export interface ClientRow {
  id: string;
  /** "page": the client filled in the form on the studio's public page. */
  source?: 'studio' | 'page';
  client_name: string;
  phone: string;
  package: string;
  stage: Stage;
  gallery_stage: Stage | null;
  functions: WeddingFunction[];
  event: { id: string; title: string; status: string } | null;
  money: Money | null;
  created_at: string;
}

export interface Client extends ClientRow {
  other_phone: string;
  email: string;
  notes: string;
  payments: Payment[] | null;
  reminders: ReminderState | null;
}

/** What to ask a client for about now: everything overdue or due within 3 days. */
export interface Ask {
  amount: number;
  overdue: number;
  lines: { due_on: string; amount: number; overdue: boolean }[];
}

export interface ReminderState {
  paused: boolean;
  ask: Ask | null;
  sent: { id: string; channel: 'email' | 'whatsapp' | 'skipped'; at: string }[];
}

export interface Overview {
  week: { booking: string; client_name: string; name: string; date: string; venue: string }[];
  waiting_for_selection: number;
  money: { to_collect: number; overdue: number; overdue_clients: number; due_soon: number; due_soon_days: number; reminders_due?: number } | null;
}

export const METHODS = { upi: 'UPI', cash: 'Cash', bank: 'Bank transfer', card: 'Card', cheque: 'Cheque' };

export const rupees = (amount: number) => `₹${amount.toLocaleString('en-IN')}`;

/** Dates come as YYYY-MM-DD; read them as local days, never as UTC midnight. */
export const asDay = (iso: string) => new Date(`${iso}T00:00:00`);
export const formatDay = (iso: string) =>
  asDay(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export function todayIso(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The next function still to come, or the last one when all are over. */
export function keyFunction(functions: WeddingFunction[], today = todayIso()): WeddingFunction | null {
  const dated = functions.filter((f) => f.date);
  return dated.find((f) => f.date! >= today) ?? dated[dated.length - 1] ?? null;
}

export function receiptText(r: { clientName: string; studioName: string; payment: Payment; balance: number }): string {
  return [
    `Hello ${r.clientName}, we have received your payment. Thank you.`,
    '',
    `*Receipt no.* ${r.payment.receipt_no}`,
    `*Amount:* ${rupees(r.payment.amount)}`,
    `*Date:* ${formatDay(r.payment.received_on)}`,
    `*Paid by:* ${METHODS[r.payment.method]}`,
    `*Balance now:* ${r.balance ? rupees(r.balance) : 'Nil, paid in full'}`,
    '',
    `— ${bold(r.studioName)}`,
  ].join('\n');
}

/** Polite, with the amounts and dates, where to pay, and a way out if it is already paid. */
export function reminderMessage(r: { clientName: string; studioName: string; ask: Ask; upiId: string }): string {
  const [first, ...rest] = r.ask.lines;
  const when = (line: Ask['lines'][number]) => `${line.overdue ? 'was' : 'is'} due on ${formatDay(line.due_on)}`;
  return [
    `Hello ${r.clientName}, a gentle reminder about your booking with us.`,
    '',
    ...(rest.length
      ? [...r.ask.lines.map((l) => `• ${rupees(l.amount)} ${when(l)}`), `*Total:* ${rupees(r.ask.amount)}`]
      : [`*${rupees(first.amount)}* ${when(first)}.`]),
    ...(r.upiId ? ['', '*UPI ID*', r.upiId] : []),
    '',
    '> If you have already paid, please send us the payment details and ignore this message.',
    '',
    `— ${bold(r.studioName)}`,
  ].join('\n');
}
