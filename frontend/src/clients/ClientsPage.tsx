import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api/client';
import { FormMessage } from '../components/Form';
import { SkeletonRows } from '../components/Skeletons';
import { asDay, formatDay, keyFunction, rupees, stageLabel, todayIso, type ClientRow, type Overview } from './bookings';
import { BookingForm } from './BookingForm';

const FILTERS: { key: string; label: string; test: (c: ClientRow) => boolean }[] = [
  { key: 'open', label: 'Current', test: (c) => !['enquiry', 'delivered', 'cancelled'].includes(c.stage) },
  { key: 'enquiry', label: 'Enquiries', test: (c) => c.stage === 'enquiry' },
  { key: 'overdue', label: 'Overdue', test: (c) => !!c.money?.overdue && !['enquiry', 'cancelled'].includes(c.stage) },
  { key: 'delivered', label: 'Delivered', test: (c) => c.stage === 'delivered' },
  { key: 'cancelled', label: 'Cancelled', test: (c) => c.stage === 'cancelled' },
  { key: 'all', label: 'All', test: () => true },
];

/** Next function first; then clients whose functions are over, latest first; then no date. */
export function byDate(a: ClientRow, b: ClientRow): number {
  const today = todayIso();
  const [x, y] = [a, b].map((c) => keyFunction(c.functions, today)?.date ?? '');
  const rank = (d: string) => (!d ? 2 : d >= today ? 0 : 1);
  return rank(x) - rank(y) || (rank(x) === 1 ? y.localeCompare(x) : x.localeCompare(y));
}

export function ClientsPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<{ overview: Overview; results: ClientRow[] } | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState('open');
  const [search, setSearch] = useState('');
  const load = useCallback(() => {
    api<{ overview: Overview; results: ClientRow[] }>('/bookings').then(setData)
      .catch(() => setError('Could not load your clients. Refresh to try again.'));
  }, []);
  useEffect(load, [load]);

  const rows = data?.results ?? [];
  const fromPage = rows.filter((c) => c.stage === 'enquiry' && c.source === 'page').length;
  const current = FILTERS.find((f) => f.key === filter)!;
  const words = search.trim().toLowerCase();
  const digits = words.replace(/\D/g, '');
  // A search looks through every client, whichever tab is open.
  const shown = rows
    .filter((c) => (words
      ? [c.client_name, c.package, ...c.functions.map((f) => f.venue)].some((t) => t.toLowerCase().includes(words))
        || (digits.length >= 4 && c.phone.includes(digits))
      : current.test(c)))
    .sort(byDate);

  return (
    <>
      <div className="page-header">
        <h1>Clients</h1>
        {!adding && <button onClick={() => setAdding(true)}>New client</button>}
      </div>
      {adding && <BookingForm onSaved={(c) => navigate(`/clients/${c.id}`)} onCancel={() => setAdding(false)} />}
      <FormMessage error={error} />
      {data === null && !error && <SkeletonRows label="Loading clients…" />}
      {data && rows.length === 0 && !adding && (
        <div className="empty">
          <h2>No clients yet</h2>
          <p>Add each wedding with its dates, price and advance. The status, balance and photos then stay in one place.</p>
        </div>
      )}
      {data && rows.length > 0 && (
        <>
          <Ahead overview={data.overview} onOverdue={() => { setSearch(''); setFilter('overdue'); }} />
          {fromPage > 0 && filter !== 'enquiry' && (
            <p className="page-enquiries" role="status">
              {fromPage} {fromPage === 1 ? 'enquiry' : 'enquiries'} from your public page.{' '}
              <button type="button" className="link" onClick={() => { setSearch(''); setFilter('enquiry'); }}>See {fromPage === 1 ? 'it' : 'them'}</button>
            </p>
          )}
          <div className="client-tools">
            <div className="tabs filter-tabs" role="tablist" aria-label="Show clients">
              {FILTERS.map((f) => ({ ...f, count: rows.filter(f.test).length }))
                .filter((f) => f.count > 0 || f.key === filter || f.key === 'open')
                .map((f) => (
                  <button key={f.key} role="tab" aria-selected={!words && filter === f.key}
                    className={!words && filter === f.key ? 'tab active' : 'tab'}
                    onClick={() => { setSearch(''); setFilter(f.key); }}>
                    {f.label} <span className="count">{f.count}</span>
                  </button>
                ))}
            </div>
            <input className="text" type="search" aria-label="Search clients" placeholder="Search name, phone or venue"
              value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {shown.length === 0 && (
            <p className="muted">{words ? `No client matches “${search.trim()}”.` : `No ${current.label.toLowerCase()} clients.`}</p>
          )}
          <ul className="client-list">
            {shown.map((c) => <Row key={c.id} client={c} />)}
          </ul>
        </>
      )}
    </>
  );
}

function DateBlock({ iso }: { iso: string | null | undefined }) {
  if (!iso) return <span className="date-block none">No date</span>;
  const d = asDay(iso);
  return (
    <time className="date-block" dateTime={iso}>
      <strong>{d.getDate()}</strong>
      {d.toLocaleDateString('en-IN', { month: 'short' })}
    </time>
  );
}

/** What needs attention: functions in the next 7 days beside the money to collect. */
function Ahead({ overview, onOverdue }: { overview: Overview; onOverdue: () => void }) {
  const { week, money, waiting_for_selection: waiting } = overview;
  const today = todayIso();
  return (
    <section className={money ? 'ahead' : 'ahead no-money'} aria-label="What needs attention">
      <div className="ahead-week">
        <h2>Next 7 days</h2>
        {week.length === 0 && <p className="muted">No functions this week.</p>}
        <ul>
          {week.map((f, i) => (
            <li key={i}>
              <DateBlock iso={f.date} />
              <span>
                <Link to={`/clients/${f.booking}`}>{f.client_name}</Link>
                <span className="muted">
                  {f.date === today ? 'Today, ' : ''}{f.name}{f.venue ? ` at ${f.venue}` : ''}
                </span>
              </span>
            </li>
          ))}
        </ul>
        {waiting > 0 && (
          <p className="ahead-note">
            {waiting} {waiting === 1 ? 'client is' : 'clients are'} still choosing photos. <Link to="/reminders">See reminders</Link>
          </p>
        )}
      </div>
      {money && (
        <div className="ahead-money">
          <h2>To collect</h2>
          <p className="ahead-total">{rupees(money.to_collect)}</p>
          <dl>
            <div className={money.overdue ? 'late' : undefined}>
              <dt>Overdue</dt>
              <dd>
                {rupees(money.overdue)}
                {money.overdue_clients > 0 && (
                  <button type="button" className="link" onClick={onOverdue}>
                    {money.overdue_clients} {money.overdue_clients === 1 ? 'client' : 'clients'}
                  </button>
                )}
              </dd>
            </div>
            {!!money.reminders_due && (
              <div>
                <dt>Reminders to send</dt>
                <dd><Link to="/reminders">{money.reminders_due} {money.reminders_due === 1 ? 'client' : 'clients'}</Link></dd>
              </div>
            )}
            <div><dt>Due in {money.due_soon_days} days</dt><dd>{rupees(money.due_soon)}</dd></div>
          </dl>
        </div>
      )}
    </section>
  );
}

export function StageChip({ stage }: { stage: ClientRow['stage'] }) {
  return <span className={`status stage-${stage}`}>{stageLabel(stage)}</span>;
}

function Row({ client: c }: { client: ClientRow }) {
  const f = keyFunction(c.functions);
  const more = c.functions.length - 1;
  const m = c.money;
  return (
    <li className="client-row">
      <DateBlock iso={f?.date} />
      <div className="client-who">
        <h3><Link className="card-link" to={`/clients/${c.id}`}>{c.client_name}</Link></h3>
        <p className="muted">
          {f ? `${f.name}${f.venue ? ` at ${f.venue}` : ''}${more > 0 ? `, and ${more} more` : ''}` : c.package || 'No functions added'}
          {c.source === 'page' && c.stage === 'enquiry' && <span className="from-page">From your page</span>}
        </p>
      </div>
      <StageChip stage={c.stage} />
      {m && (
        <div className="client-money">
          {m.price === null ? <span className="muted">No price yet</span> : (
            <>
              <strong>{m.balance ? `${rupees(m.balance)} left` : 'Paid in full'}</strong>
              <span className={m.overdue ? 'late' : 'muted'}>
                {m.overdue ? `${rupees(m.overdue)} overdue` : m.next_due ? `Next due ${formatDay(m.next_due.due_on)}` : `of ${rupees(m.price)}`}
              </span>
            </>
          )}
        </div>
      )}
    </li>
  );
}
