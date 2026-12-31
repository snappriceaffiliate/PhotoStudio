import { Link } from 'react-router';
import { rupees } from '../clients/bookings';
import type { StudioCardData } from './data';
import './community.css';

/** A studio in "Top studios" and the studios list: its cover photo, opening its page. */
export function StudioCard({ studio }: { studio: StudioCardData }) {
  return (
    <Link className="st-card" to={`/s/${studio.slug}`}>
      <span className="st-photo">
        {studio.cover ? <img src={studio.cover} alt={`Work by ${studio.name}`} width={1200} height={630} loading="lazy" decoding="async" /> : <span aria-hidden="true">{studio.name[0]}</span>}
      </span>
      <strong>{studio.name}</strong>
      {studio.place && <span className="st-place">{studio.place}</span>}
      {studio.starting_price !== null && <span className="st-price">From {rupees(studio.starting_price)}</span>}
    </Link>
  );
}
