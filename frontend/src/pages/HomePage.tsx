/**
 * The Photo Selection page at picksnap.in/photo-selection: what it does for wedding studios, how it works,
 * plans and questions. One orchestrated entrance (the hero) and a few scroll reveals, all GSAP,
 * and nothing moves for people who turn motion off.
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import { api } from '../api/client';
import { CONTACT_EMAIL, HeartIcon, Logo } from '../components/Brand';
import { whenMotionAllowed } from '../components/motion';
import { ServiceVideos } from '../components/ServiceVideos';
import { usePageTitle } from '../components/usePageTitle';
import brideRed800 from '../assets/home/bride-red-800.webp';
import brideRed1400 from '../assets/home/bride-red-1400.webp';
import coupleDark800 from '../assets/home/couple-dark-800.webp';
import coupleDark1400 from '../assets/home/couple-dark-1400.webp';
import coupleGarland800 from '../assets/home/couple-garland-800.webp';
import coupleGarland1400 from '../assets/home/couple-garland-1400.webp';
import coupleLights800 from '../assets/home/couple-lights-800.webp';
import coupleLights1400 from '../assets/home/couple-lights-1400.webp';
import coupleMandap1000 from '../assets/home/couple-mandap-1000.webp';
import coupleMandap2000 from '../assets/home/couple-mandap-2000.webp';
import haldi800 from '../assets/home/haldi-800.webp';
import haldi1400 from '../assets/home/haldi-1400.webp';
import mehendi1000 from '../assets/home/mehendi-hands-1000.webp';
import mehendi2000 from '../assets/home/mehendi-hands-2000.webp';

gsap.registerPlugin(useGSAP, ScrollTrigger);

interface PublicPlan {
  code: string;
  name: string;
  price_inr: number;
  max_active_events: number | null;
  max_photos_per_event: number;
  max_staff: number;
  custom_theme: boolean;
}

interface PublicPlans {
  trial: { days: number };
  plans: PublicPlan[];
}

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const set = (small: string, large: string, smallW: number, largeW: number) => `${small} ${smallW}w, ${large} ${largeW}w`;

function Photo({ small, large, sw = 800, lw = 1400, sizes, alt, className, eager = false }: {
  small: string; large: string; sw?: number; lw?: number; sizes: string; alt: string; className?: string; eager?: boolean;
}) {
  return (
    <img className={className} src={small} srcSet={set(small, large, sw, lw)} sizes={sizes} alt={alt}
      loading={eager ? 'eager' : 'lazy'} decoding="async" />
  );
}

const STEPS = [
  {
    title: 'Upload the wedding',
    text: 'Drop in the whole folder, JPEG or RAW. PickSnap makes light previews in your browser, so thousands of photos upload in minutes.',
  },
  {
    title: 'Share it on WhatsApp',
    text: 'Send the couple their own login in one tap. They can invite family to help choose, each with a login of their own.',
  },
  {
    title: 'Get the final picks',
    text: 'You see who chose what as it happens. When the couple sends their selection, copy the file names straight into your editing software.',
  },
];

const FAQ = [
  {
    q: 'Do my clients need to install an app?',
    a: 'No. The gallery opens in any phone or computer browser from the link you send, and works well on slow mobile data.',
  },
  {
    q: 'Can the family help choose?',
    a: 'Yes. The couple can invite up to 10 relatives, each with their own login. Everyone sees who picked what, and only the couple sends the final selection.',
  },
  {
    q: 'Which files can I upload?',
    a: 'JPEG and the RAW files of most cameras, including Canon, Nikon, Sony, Fujifilm, Olympus, Panasonic, Pentax and Samsung. Your originals never leave your computer; only compressed copies are uploaded.',
  },
  {
    q: 'What happens when the free trial ends?',
    a: 'Choose a plan to keep sharing. Your events and your clients’ selections stay available to you either way.',
  },
  {
    q: 'Can I change or cancel my plan?',
    a: 'Any time, from the Billing page. An upgrade starts at once and you pay only the difference for the days left; a smaller plan starts at your next renewal.',
  },
];

function usePlans() {
  const [data, setData] = useState<PublicPlans | null>(null);
  useEffect(() => {
    api<PublicPlans>('/plans').then(setData).catch(() => setData(null));
  }, []);
  return data;
}

/** Logging in from this page opens Photo Selection. */
const EVENTS_NEXT = { from: '/events' };

export function HomePage() {
  usePageTitle('PickSnap: client photo selection for wedding studios');
  const root = useRef<HTMLDivElement>(null);
  const plans = usePlans();
  const [scrolled, setScrolled] = useState(false);
  const trialDays = plans?.trial.days ?? 30;

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useGSAP(() => whenMotionAllowed(() => {
      // The one orchestrated moment: the hero arrives.
      gsap.timeline({ defaults: { ease: 'power3.out' } })
        .from('.hero-line', { yPercent: 110, duration: 0.9, stagger: 0.12 })
        .from('.hero-sub, .hero-ctas, .hero-note', { y: 16, opacity: 0, duration: 0.6, stagger: 0.08 }, '-=0.5')
        .from('.hero-main', { clipPath: 'inset(100% 0% 0% 0%)', duration: 1.1, ease: 'expo.inOut' }, 0.1)
        .from('.hero-side', { y: 40, opacity: 0, duration: 0.8 }, '-=0.5')
        .from('.hero-pick', { scale: 0, duration: 0.5, ease: 'back.out(2.6)' }, '-=0.2');

      // Light reveals as sections come into view, once each.
      gsap.utils.toArray<HTMLElement>('.reveal').forEach((el) => {
        gsap.from(el.querySelectorAll('.reveal-item'), {
          y: 16, opacity: 0, duration: 0.5, stagger: 0.06, ease: 'power2.out',
          scrollTrigger: { trigger: el, start: 'top 80%', toggleActions: 'play none none none' },
        });
      });
      // The photo strip drifts gently against the scroll.
      gsap.utils.toArray<HTMLElement>('.strip-photo img').forEach((img, i) => {
        gsap.fromTo(img, { yPercent: -6 }, {
          yPercent: 6, ease: 'none',
          scrollTrigger: { trigger: img, start: 'top bottom', end: 'bottom top', scrub: 0.6 + i * 0.1 },
        });
      });
  }), { scope: root });

  // Plan cards arrive after the plans load.
  useGSAP(() => {
    if (!plans) return;
    return whenMotionAllowed(() => {
      gsap.fromTo('.plan-tile', { y: 24, opacity: 0 }, {
        y: 0, opacity: 1, duration: 0.6, stagger: 0.08, ease: 'power2.out',
        scrollTrigger: { trigger: '.plan-grid', start: 'top 85%', toggleActions: 'play none none none' },
      });
    });
  }, { scope: root, dependencies: [Boolean(plans)], revertOnUpdate: true });

  const best = plans?.plans.length === 3 ? plans.plans[1].code : null;

  return (
    <div className="home" ref={root}>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className={scrolled ? 'home-nav solid' : 'home-nav'}>
        <div className="home-nav-inner">
          <Link to="/" className="home-logo" aria-label="PickSnap home"><Logo size={28} onDark /></Link>
          <nav aria-label="Home page">
            <a href="#how">How it works</a>
            <a href="#watch">Videos</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">Questions</a>
          </nav>
          <div className="home-nav-actions">
            <Link to="/login" state={EVENTS_NEXT} className="home-login">Log in</Link>
            <Link to="/signup" state={EVENTS_NEXT} className="button light">Start free trial</Link>
          </div>
        </div>
      </header>

      <main id="main">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-inner">
            <div className="hero-copy">
              <p className="eyebrow on-dark">For Indian wedding studios</p>
              <h1 id="hero-title" className="hero-title">
                <span className="hero-mask"><span className="hero-line">Share every wedding.</span></span>
                <span className="hero-mask"><span className="hero-line accent">Let them pick</span></span>
                <span className="hero-mask"><span className="hero-line accent">the favourites.</span></span>
              </h1>
              <p className="hero-sub">
                PickSnap turns a 3,000-photo wedding into a private gallery your couple opens on WhatsApp.
                They and their family heart the photos they love; you get the final list, ready to edit.
              </p>
              <div className="hero-ctas">
                <Link to="/signup" state={EVENTS_NEXT} className="button light big">Start your {trialDays}-day free trial</Link>
                <a href="#how" className="button ghost big">See how it works</a>
              </div>
              <p className="hero-note">No card needed for the trial.</p>
            </div>
            <div className="hero-art" aria-hidden="true">
              <div className="hero-main">
                <Photo small={coupleLights800} large={coupleLights1400} sizes="(min-width: 960px) 34vw, 80vw" alt="" eager />
              </div>
              <figure className="hero-side">
                <Photo small={coupleGarland800} large={coupleGarland1400} sizes="(min-width: 960px) 16vw, 40vw" alt="" eager />
                <span className="hero-pick"><HeartIcon filled size={18} /> Picked</span>
              </figure>
            </div>
          </div>
        </section>

        <section id="how" className="home-section reveal" aria-labelledby="how-title">
          <div className="home-wrap">
            <p className="eyebrow reveal-item">How it works</p>
            <h2 id="how-title" className="section-title reveal-item">
              From the last pheras <span className="accent">to the final album list.</span>
            </h2>
            <ol className="steps">
              {STEPS.map((s, i) => (
                <li key={s.title} className="step reveal-item">
                  <span className="step-number" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <ServiceVideos service="photo">See it <span className="accent">in under a minute.</span></ServiceVideos>

        <section className="strip" aria-label="Moments couples pick from">
          <figure className="strip-photo tall">
            <Photo small={brideRed800} large={brideRed1400} sizes="(min-width: 960px) 25vw, 50vw" alt="A bride in a red lehenga and gold jewellery, smiling down" />
          </figure>
          <figure className="strip-photo">
            <Photo small={haldi800} large={haldi1400} sizes="(min-width: 960px) 25vw, 50vw" alt="A laughing bride at her haldi as friends pour turmeric water over her" />
          </figure>
          <figure className="strip-photo tall">
            <Photo small={coupleDark800} large={coupleDark1400} sizes="(min-width: 960px) 25vw, 50vw" alt="A groom in a red turban kissing his bride’s forehead" />
          </figure>
          <figure className="strip-photo">
            <Photo small={coupleGarland800} large={coupleGarland1400} sizes="(min-width: 960px) 25vw, 50vw" alt="A bride and groom laughing together, the groom wearing a rose garland" />
          </figure>
        </section>

        <section className="feature-band reveal" aria-labelledby="features-title">
          <div className="feature-photo">
            <Photo small={mehendi1000} large={mehendi2000} sw={1000} lw={2000} sizes="(min-width: 960px) 50vw, 100vw" alt="A bride’s and groom’s hands held together, covered in mehendi" />
          </div>
          <div className="feature-copy">
            <p className="eyebrow on-dark reveal-item">Made for the way India marries</p>
            <h2 id="features-title" className="section-title on-dark reveal-item">
              Haldi to vidaai, <span className="accent">in one gallery.</span>
            </h2>
            <ul className="feature-list">
              <li className="reveal-item"><h3>The whole family helps</h3><p>Up to 10 relatives choose alongside the couple, and you see each person’s picks.</p></li>
              <li className="reveal-item"><h3>Your studio’s look</h3><p>Your logo and colours on the gallery your clients open, on the Studio and Pro plans.</p></li>
              <li className="reveal-item"><h3>Private by default</h3><p>Every client gets their own login, with optional watermarks, and you can turn access off any time.</p></li>
              <li className="reveal-item"><h3>Fast on any phone</h3><p>Light previews load quickly on mobile data, so nobody gives up halfway through the sangeet.</p></li>
            </ul>
          </div>
        </section>

        <section id="pricing" className="home-section reveal" aria-labelledby="pricing-title">
          <div className="home-wrap">
            <p className="eyebrow center reveal-item">Pricing</p>
            <h2 id="pricing-title" className="section-title center reveal-item">
              Transparent rates. <span className="accent">No hidden fees.</span>
            </h2>
            <p className="section-lead center reveal-item">
              Every plan starts with a {trialDays}-day free trial. Change or cancel any time.
            </p>
            {plans && plans.plans.length > 0 ? (
              <ul className="plan-grid">
                {plans.plans.map((p) => (
                  <li key={p.code} className={p.code === best ? 'plan-tile best' : 'plan-tile'}>
                    {p.code === best && <span className="plan-badge">Best value</span>}
                    <h3>{p.name}</h3>
                    <p className="plan-price"><span>{rupees(p.price_inr)}</span> / month</p>
                    <ul className="plan-features">
                      <li>{p.max_active_events === null ? 'Unlimited active events' : `${p.max_active_events} active events`}</li>
                      <li>Up to {p.max_photos_per_event.toLocaleString('en-IN')} photos per event</li>
                      <li>{p.max_staff} {p.max_staff === 1 ? 'person' : 'people'} in your studio</li>
                      <li>{p.custom_theme ? 'Your own logo and colours in galleries' : 'The standard PickSnap gallery'}</li>
                    </ul>
                    <Link to="/signup" state={EVENTS_NEXT} className={p.code === best ? 'button light wide-button' : 'button wide-button'}>
                      Start free trial
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="section-lead center">
                <Link to="/signup" state={EVENTS_NEXT}>Create a studio account</Link> to see the plans and start your free trial.
              </p>
            )}
          </div>
        </section>

        <section id="faq" className="home-section faq-section reveal" aria-labelledby="faq-title">
          <div className="home-wrap narrow">
            <p className="eyebrow reveal-item">Questions</p>
            <h2 id="faq-title" className="section-title reveal-item">Good to know.</h2>
            <div className="faq">
              {FAQ.map((f) => (
                <details key={f.q} className="reveal-item">
                  <summary>{f.q}</summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="closing" aria-labelledby="closing-title">
          <Photo small={coupleMandap1000} large={coupleMandap2000} sw={1000} lw={2000} sizes="100vw" alt="" className="closing-photo" />
          <div className="closing-inner">
            <h2 id="closing-title" className="section-title on-dark">
              Your next wedding, <span className="accent">picked in days, not weeks.</span>
            </h2>
            <Link to="/signup" state={EVENTS_NEXT} className="button light big">Start your {trialDays}-day free trial</Link>
          </div>
        </section>
      </main>

      <footer className="home-footer">
        <div className="home-wrap footer-row">
          <Logo size={24} onDark animate={false} />
          <p>Questions? <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></p>
          <nav aria-label="Account">
            <Link to="/login" state={EVENTS_NEXT}>Log in</Link>
            <Link to="/signup" state={EVENTS_NEXT}>Create a studio account</Link>
          </nav>
          <p className="footer-small">© {new Date().getFullYear()} PickSnap. Wedding photos on this page are from Unsplash and Pexels.</p>
        </div>
      </footer>
    </div>
  );
}

export default HomePage;
