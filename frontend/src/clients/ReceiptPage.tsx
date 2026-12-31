import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { FormMessage } from '../components/Form';
import { SkeletonRows } from '../components/Skeletons';
import { formatPhone, whatsappLink } from '../share/whatsapp';
import { formatDay, METHODS, receiptText, rupees, type Client } from './bookings';

interface Profile { name: string; phone: string; address: string; city: string; pincode: string }

/** A payment receipt to print, save as PDF or send as a WhatsApp message. Not a tax invoice. */
export function ReceiptPage() {
  const { clientId, paymentId } = useParams();
  const { user } = useAuth();
  const [client, setClient] = useState<Client | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    Promise.all([api<Client>(`/bookings/${clientId}`), api<Profile>('/studio/profile')])
      .then(([c, p]) => { setClient(c); setProfile(p); })
      .catch(() => setError('Could not load this receipt. Refresh to try again.'));
  }, [clientId]);

  const payment = client?.payments?.find((p) => p.id === paymentId);
  if (error) return <FormMessage error={error} />;
  if (!client || !profile) return <SkeletonRows label="Loading receipt…" />;
  const back = <p className="crumbs no-print"><Link to={`/clients/${clientId}`}>{client.client_name}</Link></p>;
  if (!payment || !client.money) return <>{back}<FormMessage error="This receipt is not available." /></>;

  const text = receiptText({ clientName: client.client_name, studioName: user?.studio?.name ?? profile.name, payment, balance: client.money.balance });
  return (
    <>
      {back}
      <article className="receipt" aria-labelledby="receipt-title">
        <header>
          <div>
            <strong>{profile.name}</strong>
            {[profile.address, [profile.city, profile.pincode].filter(Boolean).join(' '), profile.phone && formatPhone(profile.phone)]
              .filter(Boolean).map((line) => <p key={line} className="muted">{line}</p>)}
          </div>
          <div>
            <h1 id="receipt-title">Receipt {payment.receipt_no}</h1>
            <p className="muted">{formatDay(payment.received_on)}</p>
          </div>
        </header>
        {payment.cancelled_at && <p className="late">This receipt is cancelled.</p>}
        <p>Received from {client.client_name}</p>
        <p className="big-number">{rupees(payment.amount)}</p>
        <dl>
          <div><dt>Paid by</dt><dd>{METHODS[payment.method]}{payment.note && ` (${payment.note})`}</dd></div>
          {client.package && <div><dt>For</dt><dd>{client.package}</dd></div>}
          <div><dt>Total price</dt><dd>{rupees(client.money.price ?? 0)}</dd></div>
          <div><dt>Received so far</dt><dd>{rupees(client.money.paid)}</dd></div>
          <div><dt>Balance as of today</dt><dd>{rupees(client.money.balance)}</dd></div>
        </dl>
        <p className="muted">This is a payment receipt, not a GST invoice.</p>
      </article>
      <div className="actions no-print receipt-actions">
        {!payment.cancelled_at && (
          <a className="button whatsapp" href={whatsappLink(text, client.phone)} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a>
        )}
        <button className="secondary" onClick={() => window.print()}>Print or save as PDF</button>
      </div>
    </>
  );
}
