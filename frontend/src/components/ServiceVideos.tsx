/** The introduction and the how-to video of each service. Nothing is downloaded until play is pressed. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import photoIntro from '../assets/video/photo-intro.mp4';
import photoIntroPoster from '../assets/video/photo-intro.webp';
import photoHowTo from '../assets/video/photo-howto.mp4';
import photoHowToPoster from '../assets/video/photo-howto.webp';
import albumIntro from '../assets/video/album-intro.mp4';
import albumIntroPoster from '../assets/video/album-intro.webp';
import albumHowTo from '../assets/video/album-howto.mp4';
import albumHowToPoster from '../assets/video/album-howto.webp';
import productsIntro from '../assets/video/products-intro.mp4';
import productsIntroPoster from '../assets/video/products-intro.webp';
import productsHowTo from '../assets/video/products-howto.mp4';
import productsHowToPoster from '../assets/video/products-howto.webp';
import './videos.css';

const STOP = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

export type Service = 'photo' | 'album' | 'products';
interface Video { src: string; poster: string; seconds: number }

const VIDEOS: Record<Service, { name: string; intro: Video; howTo: Video }> = {
  photo: {
    name: 'Photo Selection',
    intro: { src: photoIntro, poster: photoIntroPoster, seconds: 32 },
    howTo: { src: photoHowTo, poster: photoHowToPoster, seconds: 49 },
  },
  album: {
    name: 'Album Design',
    intro: { src: albumIntro, poster: albumIntroPoster, seconds: 33 },
    howTo: { src: albumHowTo, poster: albumHowToPoster, seconds: 53 },
  },
  products: {
    name: 'Studio Products',
    intro: { src: productsIntro, poster: productsIntroPoster, seconds: 34 },
    howTo: { src: productsHowTo, poster: productsHowToPoster, seconds: 47 },
  },
};

export function VideoPlayer({ video, title }: { video: Video; title: string }) {
  const player = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);

  function play() {
    setStarted(true);
    // Playing can be refused, for example by a data saver. The normal controls are there by then.
    void player.current?.play()?.catch(() => undefined);
    player.current?.focus();
  }
  // Only one video talks at a time.
  function pauseOthers() {
    setStarted(true);
    document.querySelectorAll('video').forEach((v) => { if (v !== player.current) v.pause(); });
  }

  return (
    <div className="video-player">
      <video ref={player} src={video.src} poster={video.poster} width={1920} height={1080} preload="none" playsInline
        controls={started} tabIndex={started ? 0 : -1} aria-label={title} onPlay={pauseOthers} onError={() => setFailed(true)} />
      {!started && (
        <button type="button" className="video-play" onClick={play} aria-label={`Play ${title}, ${video.seconds} seconds`}>
          <span aria-hidden="true"><svg viewBox="0 0 24 24" width="28" height="28"><path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8a.8.8 0 0 0-1.2.7z" fill="currentColor" /></svg></span>
        </button>
      )}
      {failed && <p className="video-failed" role="alert">The video could not be played. Check your connection and refresh the page.</p>}
    </div>
  );
}

export function IntroVideo({ service }: { service: Service }) {
  const { name, intro } = VIDEOS[service];
  return <VideoPlayer video={intro} title={`${name} introduction`} />;
}

/** The two videos side by side. Links to `#watch` arrive here. */
export function ServiceVideos({ service, children }: { service: Service; children: ReactNode }) {
  const { name, intro, howTo } = VIDEOS[service];
  const { hash } = useLocation();
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (hash !== '#watch') return;
    const go = () => section.current?.scrollIntoView?.({ block: 'start' });
    go();
    // Photos and products above can still arrive and move the videos, so follow them until the visitor scrolls.
    const watcher = new ResizeObserver(go);
    watcher.observe(document.body);
    const stop = () => { watcher.disconnect(); clearTimeout(timer); STOP.forEach((e) => window.removeEventListener(e, stop)); };
    const timer = setTimeout(stop, 4000);
    STOP.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    return stop;
  }, [hash]);
  return (
    <section ref={section} id="watch" className="home-section watch" aria-labelledby="watch-title">
      <div className="home-wrap">
        <h2 id="watch-title" className="section-title">{children}</h2>
        <div className="watch-grid">
          {[
            { video: intro, title: 'What it does', label: `${name} introduction` },
            { video: howTo, title: 'How to use it, in 5 steps', label: `How to use ${name}` },
          ].map(({ video, title, label }) => (
            <div key={label}>
              <VideoPlayer video={video} title={label} />
              <h3>{title}</h3>
              <p className="muted">{video.seconds} seconds, with voice and captions</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
