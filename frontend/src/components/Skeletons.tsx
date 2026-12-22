/**
 * Placeholders shaped like the content that is loading, so a screen keeps its layout while
 * data arrives instead of showing a line of grey text. Each one announces what is loading
 * to screen readers once, through a status region.
 */

function Status({ label }: { label: string }) {
  return <span className="sr-only" role="status">{label}</span>;
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Event cards, as on the Events screen. */
export function SkeletonCards({ count = 6, label = 'Loading events…' }: { count?: number; label?: string }) {
  return (
    <>
      <Status label={label} />
      <ul className="cards skeleton-list" aria-hidden="true">
        {range(count).map((i) => (
          <li key={i} className="card-item skeleton-card">
            <div className="card-cover sk" />
            <div className="card-body">
              <span className="sk sk-line" style={{ width: '70%', height: 18 }} />
              <span className="sk sk-line" style={{ width: '45%' }} />
              <span className="sk sk-line" style={{ width: '30%', marginTop: 14 }} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

/** A grid of square photo tiles. */
export function SkeletonPhotos({ count = 12, label = 'Loading photos…' }: { count?: number; label?: string }) {
  return (
    <>
      <Status label={label} />
      <ul className="photo-grid manage-grid skeleton-list" aria-hidden="true">
        {range(count).map((i) => <li key={i} className="sk sk-tile" />)}
      </ul>
    </>
  );
}

/** Rows of panels, as on the Reminders screen. */
export function SkeletonRows({ count = 3, label = 'Loading…' }: { count?: number; label?: string }) {
  return (
    <>
      <Status label={label} />
      <div className="skeleton-list" aria-hidden="true">
        {range(count).map((i) => (
          <div key={i} className="panel skeleton-row">
            <div style={{ flex: 1 }}>
              <span className="sk sk-line" style={{ width: '40%', height: 18 }} />
              <span className="sk sk-line" style={{ width: '65%' }} />
            </div>
            <span className="sk sk-pill" />
          </div>
        ))}
      </div>
    </>
  );
}

/** A whole studio screen: breadcrumb, heading, then a main column and a side column. */
export function SkeletonPage({ label = 'Loading…', side = true }: { label?: string; side?: boolean }) {
  return (
    <>
      <Status label={label} />
      <div className="skeleton-list" aria-hidden="true">
        <span className="sk sk-line" style={{ width: 160, marginBottom: 14 }} />
        <span className="sk sk-line" style={{ width: 'min(420px, 80%)', height: 40, borderRadius: 12, marginBottom: 10 }} />
        <span className="sk sk-line" style={{ width: 200, marginBottom: 28 }} />
        <div className={side ? 'two-col' : undefined}>
          <div>
            <div className="sk sk-block" style={{ height: 96, marginBottom: 20 }} />
            <div className="sk sk-block" style={{ height: 220 }} />
          </div>
          {side && <div className="sk sk-block" style={{ height: 340 }} />}
        </div>
      </div>
    </>
  );
}
