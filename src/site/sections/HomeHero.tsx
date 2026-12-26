/**
 * HomeHero — the home page's opening: one message over one slow film.
 *
 * The film is silent, loops without a visible join and can be stopped (WCAG
 * 2.2.2). It rests while the hero is off screen. It is never fetched on a phone,
 * held either way, nor for a visitor who asks for reduced motion until they
 * press Play: both see the still, which is the film's own first frame, so the
 * two meet without a jump.
 *
 * public/hero/south-africa-coast.* is Pexels 6624738 by Taryn Elliott, 5.4 s at
 * 2560x1440. It is slowed to a 13 s drift with ffmpeg's minterpolate (fps=50,
 * mci, aobmc, bidir, never by repeating frames, which stutters), eased at both
 * ends and followed by the same drift backwards: 26 s at 1920x1080, 25 fps.
 * Both files stay under the 2 MB cap on web assets: SVT-AV1 (preset 4, crf 44,
 * 10-bit) for most browsers, two-pass x264 at 600 kbit/s for the rest, each
 * with one keyframe and faststart.
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, Pause, Play } from 'lucide-react';
import type { TrustFact } from '../../config/companyFacts';
import '../styles/navigator.css';
import '../styles/sections.css';
import '../styles/home.css';

interface HeroAction {
  text: string;
  link: string;
}

interface HomeHeroProps {
  badge: string;
  flagSrc: string;
  title: string;
  accent: string;
  lead: string;
  primary: HeroAction;
  secondary: HeroAction;
  trustFacts: readonly TrustFact[];
}

const FILM = '/hero/south-africa-coast';

/** Everything larger than a phone, whichever way the phone is held. */
const FILM_SCREEN = '(min-width: 641px) and (min-height: 481px)';
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/** "off" means no film is on the page, so none is fetched. */
type FilmState = 'off' | 'playing' | 'paused';

export function HomeHero({
  badge,
  flagSrc,
  title,
  accent,
  lead,
  primary,
  secondary,
  trustFacts,
}: HomeHeroProps) {
  const [film, setFilm] = useState<FilmState>(() =>
    window.matchMedia?.(REDUCED_MOTION).matches ? 'off' : 'playing',
  );
  const [filmScreen, setFilmScreen] = useState(
    () => window.matchMedia?.(FILM_SCREEN).matches ?? true,
  );
  const [onScreen, setOnScreen] = useState(true);
  const hero = useRef<HTMLElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const mounted = filmScreen && film !== 'off';

  useEffect(() => {
    const size = window.matchMedia?.(FILM_SCREEN);
    const motion = window.matchMedia?.(REDUCED_MOTION);
    const resize = () => setFilmScreen(size.matches);
    const calm = () => {
      if (motion.matches) setFilm((now) => (now === 'playing' ? 'paused' : now));
    };
    size?.addEventListener?.('change', resize);
    motion?.addEventListener?.('change', calm);
    return () => {
      size?.removeEventListener?.('change', resize);
      motion?.removeEventListener?.('change', calm);
    };
  }, []);

  useEffect(() => {
    if (!hero.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting));
    observer.observe(hero.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (film !== 'playing' || !onScreen) {
      element.pause();
      return;
    }
    element.play().catch((error: unknown) => {
      // Low Power Mode and autoplay rules can refuse even a silent film. Go
      // back to the still and offer Play, which a tap is allowed to start.
      if (error instanceof DOMException && error.name === 'NotAllowedError') setFilm('off');
    });
  }, [film, onScreen, mounted]);

  return (
    <section className="nwhh" aria-label="Hero" ref={hero}>
      <div className="nwhh-media" aria-hidden="true">
        <picture>
          <source media="(max-width: 640px)" srcSet={`${FILM}-phone.webp`} />
          <img className="nwhh-film" src={`${FILM}.webp`} alt="" />
        </picture>
        {mounted ? (
          <video ref={video} className="nwhh-film" muted loop playsInline preload="auto">
            <source src={`${FILM}.av1.mp4`} type='video/mp4; codecs="av01.0.08M.10"' />
            <source src={`${FILM}.mp4`} type="video/mp4" />
          </video>
        ) : null}
      </div>
      <div className="nw-wrap nwhh-body">
        <div className="nwhh-copy">
          <p className="nwhh-pill">
            <img src={flagSrc} alt="" width={24} height={16} />
            {badge}
          </p>
          <h1 className="nwhh-title">
            {title} <span className="nw-accent">{accent}</span>
          </h1>
          <p className="nwhh-lead">{lead}</p>
          <div className="nwhh-ctas">
            <Link className="nw-btn nw-btn--lg" to={primary.link}>
              {primary.text}
              <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
            </Link>
            <Link className="nw-ghost-dark nw-btn--lg" to={secondary.link}>
              {secondary.text}
            </Link>
          </div>
        </div>
        {filmScreen ? (
          <button
            type="button"
            className="nwhh-pause"
            aria-label={film === 'playing' ? 'Pause film' : 'Play film'}
            onClick={() => setFilm((now) => (now === 'playing' ? 'paused' : 'playing'))}
          >
            <Dial />
            {film === 'playing' ? (
              <Pause size={18} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Play size={18} strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>
        ) : null}
      </div>
      <div className="nw-wrap nwhh-foot">
        <ul className="nwhh-trust" aria-label="About the practice">
          {trustFacts.map(({ value, label, icon: Icon }) => (
            <li key={value}>
              <span className="nwhh-trust-icon" aria-hidden="true">
                <Icon size={19} strokeWidth={1.75} />
              </span>
              <span>
                <span className="nwhh-trust-v">{value}</span>
                <span className="nwhh-trust-l">{label}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** The compass ring around the pause button; it turns a point on hover. */
function Dial() {
  return (
    <svg className="nwhh-dial" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <circle
        cx="50"
        cy="50"
        r="46"
        fill="#0D1626"
        fillOpacity=".28"
        stroke="white"
        strokeOpacity=".5"
      />
      <circle
        cx="50"
        cy="50"
        r="40"
        fill="none"
        stroke="white"
        strokeOpacity=".8"
        strokeWidth="3"
        strokeDasharray="1 5.283"
      />
      <circle
        cx="50"
        cy="50"
        r="38.5"
        fill="none"
        stroke="white"
        strokeWidth="6"
        strokeDasharray="1.8 58.67"
        strokeDashoffset=".9"
      />
    </svg>
  );
}
