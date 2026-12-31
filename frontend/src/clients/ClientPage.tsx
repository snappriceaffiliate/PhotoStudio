import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useConfirm } from '../components/ConfirmDialog';
import { FormMessage } from '../components/Form';
import { SkeletonRows } from '../components/Skeletons';
import { formatPhone, whatsappLink } from '../share/whatsapp';
import { asDay, stageLabel, STAGES, type Client, type Stage } from './bookings';
import { BookingForm } from './BookingForm';
import { MoneyPanel } from './MoneyPanel';
import { ReminderPanel } from './ReminderPanel';

export function ClientPage() {
  const { clientId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [client, setClient] = useState<Client | null>(null);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(false);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    api<Client>(`/bookings/${clientId}`).then(setClient).catch((err) => {
      if (err instanceof ApiError && err.status === 404) setMissing(true);
      else setError('Could not load this client. Refresh to try again.');
    });
  }, [clientId]);

  // On a phone the steps scroll sideways: keep the current one in view.
  const steps = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const step = steps.current?.querySelector<HTMLElement>('[aria-current]');
    if (steps.current && step) steps.current.scrollLeft = step.offsetLeft - (steps.current.clientWidth - step.offsetWidth) / 2;
  }, [client?.stage]);

  if (missing) {
    return (
      <div className="empty">
        <h2>Client not found</h2>
        <p>They may have been deleted. <Link to="/clients">Back to clients</Link></p>
      </div>
    );
  }
  if (!client) return error ? <FormMessage error={error} /> : <SkeletonRows label="Loading client…" />;

  async function run(call: () => Promise<Client>) {
    setError('');
    try {
      setClient(await call());
    } catch (err) {
      setError(err instanceof ApiError ? Object.values(err.fields).flat().join(' ') || err.message : 'Could not save that. Try again.');
    }
  }
  const setStage = (stage: Stage) =>
    run(() => api<Client>(`/bookings/${clientId}`, { method: 'PATCH', body: { stage } }));

  async function changeStage(stage: Stage) {
    if (stage === 'cancelled' && !(await confirm({
      title: 'Cancel this booking?',
      message: 'It moves to Cancelled and its balance no longer counts. You can change the status back later.',
      confirmLabel: 'Cancel booking', cancelLabel: 'Keep it', danger: true,
    }))) return;
    await setStage(stage);
  }

  async function remove() {
    const paid = client!.payments?.length;
    if (!(await confirm({
      title: `Delete ${client!.client_name}?`,
      message: `This deletes the booking${paid ? `, ${paid} payment ${paid === 1 ? 'record' : 'records'}` : ''} and the notes for good. The photo event stays.`,
      confirmLabel: 'Delete client', danger: true, typeToConfirm: client!.client_name,
    }))) return;
    try {
      await api(`/bookings/${clientId}`, { method: 'DELETE' });
      navigate('/clients');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete this client.');
    }
  }

  const at = STAGES.findIndex((s) => s.key === client.stage);
  const floor = STAGES.findIndex((s) => s.key === client.gallery_stage);
  const next = STAGES[at + 1];

  return (
    <>
      <p className="crumbs"><Link to="/clients">Clients</Link> <span aria-hidden="true">/</span> {client.client_name}</p>
      <div className="page-header">
        <div>
          <h1>{client.client_name}</h1>
          {client.package && <p className="muted">{client.package}</p>}
        </div>
        <div className="actions">
          {client.phone && (
            <a className="button whatsapp" href={whatsappLink('', client.phone)} target="_blank" rel="noopener noreferrer">WhatsApp</a>
          )}
          {!editing && <button className="secondary" onClick={() => setEditing(true)}>Edit</button>}
        </div>
      </div>
      <FormMessage error={error} />
      {editing && (
        <BookingForm client={client} onCancel={() => setEditing(false)}
          onSaved={(saved) => { setClient(saved); setEditing(false); }} />
      )}

      <section aria-label="Status">
        {client.stage === 'cancelled' ? <p className="warning">This booking is cancelled.</p> : (
          <ol className="stepper client-stepper" ref={steps}>
            {STAGES.map((s, i) => (
              <li key={s.key} className={i < at || client.stage === 'delivered' ? 'done' : i === at ? 'current' : ''}
                aria-current={i === at ? 'step' : undefined}>{s.label}</li>
            ))}
          </ol>
        )}
        <div className="stage-tools">
          {next && at >= 0 && (
            <button onClick={() => setStage(next.key)}>Mark as “{next.label}”</button>
          )}
          <label>
            <span>Change status</span>
            <select value={client.stage} onChange={(e) => changeStage(e.target.value as Stage)}>
              {STAGES.map((s, i) => <option key={s.key} value={s.key} disabled={i < floor}>{s.label}</option>)}
              <option value="cancelled">Cancelled</option>
            </select>
          </label>
          {floor >= 0 && <p className="muted">“{stageLabel(client.gallery_stage!)}” was set by the photo gallery.</p>}
        </div>
      </section>

      <div className="two-col">
        <div>
          {client.money && client.payments && (
            <MoneyPanel key={client.id} client={client} money={client.money} payments={client.payments} onChange={setClient} />
          )}
          {!client.money && <p className="muted">Payments are hidden. The studio owner can allow you to see them on the Staff page.</p>}
        </div>
        <div>
          <section className="panel" aria-labelledby="functions-title">
            <h2 id="functions-title">Functions</h2>
            {client.functions.length === 0 && <p className="muted">None added. Use Edit to add the dates and venues.</p>}
            <ul className="plain-list">
              {client.functions.map((f) => (
                <li key={f.id}>
                  <strong>{f.name}</strong><br />
                  <span className="muted">
                    {f.date ? asDay(f.date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }) : 'Date not set'}
                    {f.venue && <><br />{f.venue}</>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          {client.reminders && !!client.money?.balance && !['enquiry', 'cancelled'].includes(client.stage) && (
            <ReminderPanel client={client} reminders={client.reminders} onChange={setClient} />
          )}
          <EventPanel client={client} run={run} />
          <section className="panel" aria-labelledby="contact-title">
            <h2 id="contact-title">Contact and notes</h2>
            {client.source === 'page' && <p className="muted">Sent an enquiry from your public page.</p>}
            <ul className="plain-list">
              {[client.phone, client.other_phone].filter(Boolean).map((p) => <li key={p}><a href={`tel:+${p}`}>{formatPhone(p)}</a></li>)}
              {client.email && <li><a href={`mailto:${client.email}`}>{client.email}</a></li>}
            </ul>
            {client.notes ? <p className="client-notes">{client.notes}</p> : <p className="muted">No notes.</p>}
          </section>
          {user?.role === 'owner' && <button type="button" className="link danger" onClick={remove}>Delete client</button>}
        </div>
      </div>
    </>
  );
}

/** The photo event this client chooses from: create it, or link one made earlier. */
function EventPanel({ client, run }: { client: Client; run: (call: () => Promise<Client>) => Promise<void> }) {
  const [events, setEvents] = useState<{ id: string; title: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const path = `/bookings/${client.id}/event`;
  const act = async (call: () => Promise<Client>) => {
    setBusy(true);
    await run(call);
    setBusy(false);
    setEvents(null);
  };
  return (
    <section className="panel" aria-labelledby="event-title">
      <h2 id="event-title">Photos</h2>
      {client.event ? (
        <>
          <p><Link to={`/events/${client.event.id}`}>{client.event.title}</Link></p>
          <button type="button" className="link" disabled={busy} onClick={() => act(() => api<Client>(path, { method: 'DELETE' }))}>
            Unlink this event
          </button>
        </>
      ) : (
        <>
          <p className="muted">Link the photo event and the status updates by itself when you share it and when the client submits.</p>
          <div className="actions">
            <button type="button" className="secondary" disabled={busy}
              onClick={() => act(() => api<Client>(path, { method: 'POST', body: {} }))}>Create event</button>
            {!events && (
              <button type="button" className="link" onClick={() =>
                run(async () => { setEvents(await api<{ id: string; title: string }[]>('/events')); return client; })}>
                Link one I already have
              </button>
            )}
          </div>
          {events && (
            <label className="field link-event">
              <span>Event</span>
              <select defaultValue="" disabled={busy}
                onChange={(e) => act(() => api<Client>(path, { method: 'POST', body: { event: e.target.value } }))}>
                <option value="" disabled>{events.length ? 'Choose an event' : 'No events yet'}</option>
                {events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
              </select>
            </label>
          )}
        </>
      )}
    </section>
  );
}
