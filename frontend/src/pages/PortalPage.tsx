/**
 * The general home page at picksnap.in: what PickSnap offers a photo studio. Each service has
 * its own page: Photo Selection (/photo-selection) and Studio Products (/products).
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import { api } from '../api/client';
import { whenMotionAllowed } from '../components/motion';
import type { ListingPage, ListingSummary } from '../market/listing';
import { ProductCard, PublicShell } from '../market/parts';
import { usePageTitle } from '../components/usePageTitle';
import couple800 from '../assets/home/couple-garland-800.webp';
import couple1400 from '../assets/home/couple-garland-1400.webp';
import spread800 from '../assets/home/album-spread-800.webp';
import spread1600 from '../assets/home/album-spread-1600.webp';
import gear800 from '../assets/home/gear-lineup-800.webp';
import gear1600 from '../assets/home/gear-lineup-1600.webp';
import lights800 from '../assets/home/studio-lights-800.webp';
import lights1600 from '../assets/home/studio-lights-1600.webp';

gsap.registerPlugin(useGSAP, ScrollTrigger);

const SELL_STEPS = [
  { title: 'Add your product', text: 'Photos, a price or a day rate, and your city. It takes a few minutes from your phone.' },
  { title: 'We check it', text: 'Every product is approved before buyers see it, so the listings stay genuine.' },
  { title: 'Buyers message you', text: 'You get their name and WhatsApp number, and agree the price and handover directly.' },
];

export function PortalPage() {
  usePageTitle('PickSnap: photo selection and studio products for photo studios');
  const root = useRef<HTMLDivElement>(null);
  const [latest, setLatest] = useState<ListingSummary[]>([]);
  useEffect(() => {
    api<ListingPage>('/products').then((r) => setLatest(r.results.slice(0, 4))).catch(() => undefined);
  }, []);

  useGSAP(() => whenMotionAllowed(() => {
    gsap.timeline({ defaults: { ease: 'power3.out' } })
      .from('.hero-line', { yPercent: 110, duration: 0.9, stagger: 0.12 })
      .from('.hero-sub', { y: 16, opacity: 0, duration: 0.6 }, '-=0.5')
      .from('.service', { y: 48, opacity: 0, duration: 0.8, stagger: 0.12 }, '-=0.4');
    gsap.utils.toArray<HTMLElement>('.reveal').forEach((el) => {
      gsap.from(el.querySelectorAll('.reveal-item'), {
        y: 16, opacity: 0, duration: 0.5, stagger: 0.06, ease: 'power2.out',
        scrollTrigger: { trigger: el, start: 'top 80%', toggleActions: 'play none none none' },
      });
    });
  }), { scope: root });

  return (
    <PublicShell overHero>
      <div ref={root}>
        <section className="hero portal-hero" aria-labelledby="portal-title">
          <div className="home-wrap">
            <h1 id="portal-title" className="hero-title">
              <span className="hero-mask"><span className="hero-line">Everything your</span></span>
              <span className="hero-mask"><span className="hero-line accent">photo studio needs.</span></span>
            </h1>
            <p className="hero-sub">
              Let couples pick their photos online, design their albums, and buy, sell or rent studio equipment. All with one PickSnap account.
            </p>
            <ul className="services" aria-label="Our services">
              <li className="service">
                <img src={couple800} srcSet={`${couple800} 800w, ${couple1400} 1400w`} sizes="(min-width: 860px) 560px, 92vw" alt="" />
                <div className="service-copy">
                  <h2><Link to="/photo-selection">Photo Selection</Link></h2>
                  <p>Share a wedding as a private gallery. The couple and family choose their favourites, and you get the final list.</p>
                  <span className="service-go" aria-hidden="true">See how it works →</span>
                </div>
              </li>
              <li className="service">
                <img src={spread800} srcSet={`${spread800} 800w, ${spread1600} 1600w`} sizes="1200px" alt="" style={{ objectPosition: '92% 50%' }} />
                <div className="service-copy">
                  <h2><Link to="/album-design">Album Design</Link></h2>
                  <p>Turn the selected photos into an album. Templates, light presets, a full photo editor and client approval.</p>
                  <span className="service-go" aria-hidden="true">See album design →</span>
                </div>
              </li>
              <li className="service">
                <img src={gear800} srcSet={`${gear800} 800w, ${gear1600} 1600w`} sizes="(min-width: 860px) 560px, 92vw" alt="" />
                <div className="service-copy">
                  <h2><Link to="/products">Studio Products</Link></h2>
                  <p>Find cameras, lenses, lights and more from studios and vendors, to buy or to rent by the day.</p>
                  <span className="service-go" aria-hidden="true">Browse products →</span>
                </div>
              </li>
            </ul>
          </div>
        </section>

        {latest.length > 0 && (
          <section className="home-section latest" aria-labelledby="latest-title">
            <div className="home-wrap">
              <div className="latest-head">
                <h2 id="latest-title" className="section-title">New in <span className="accent">Studio Products.</span></h2>
                <Link to="/products" className="button secondary">See all products</Link>
              </div>
              <ul className="cards product-cards">{latest.map((item) => <ProductCard key={item.id} item={item} heading="h3" />)}</ul>
            </div>
          </section>
        )}

        <section className="home-section reveal" aria-labelledby="sell-title">
          <div className="home-wrap">
            <h2 id="sell-title" className="section-title reveal-item">
              Your spare lens <span className="accent">could be earning.</span>
            </h2>
            <p className="section-lead reveal-item">
              Studios can list equipment to sell or rent from their PickSnap account. Shops and suppliers can join as vendors.
            </p>
            <ol className="steps">
              {SELL_STEPS.map((s, i) => (
                <li key={s.title} className="step reveal-item">
                  <span className="step-number" aria-hidden="true">{i + 1}</span>
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="closing portal-closing" aria-labelledby="join-title">
          <img src={lights800} srcSet={`${lights800} 800w, ${lights1600} 1600w`} sizes="100vw" alt="" className="closing-photo" loading="lazy" />
          <div className="closing-inner">
            <h2 id="join-title" className="section-title on-dark">Join as a studio <span className="accent">or a vendor.</span></h2>
            <div className="hero-ctas">
              <Link to="/signup" className="button light big">Create a studio account</Link>
              <Link to="/signup/vendor" className="button ghost big">Become a vendor</Link>
            </div>
          </div>
        </section>
      </div>
    </PublicShell>
  );
}

export default PortalPage;
