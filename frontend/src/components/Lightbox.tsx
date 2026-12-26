import { useBestImage } from './hq';

/** The studio's full-screen view of one photo, with its HQ copy when there is one. */
export function Lightbox({ photoId, small, hasHq, name, caption, onClose }: {
  photoId: string;
  small: string;
  hasHq: boolean;
  name: string;
  caption: string;
  onClose: () => void;
}) {
  const { src } = useBestImage(small, hasHq ? `/photos/${photoId}/hq` : null);
  return (
    <div className="lightbox" onClick={onClose}>
      <img src={src} alt={name} className={hasHq ? 'fill' : undefined} />
      <p>{caption} · click to close</p>
    </div>
  );
}
