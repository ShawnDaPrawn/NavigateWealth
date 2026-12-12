/**
 * The progress bar is the carousel clock, even if the browser can only
 * show a poster. Hovering or focusing the copy holds the slide; the films
 * stop only for the pause button, reduced motion or an off-screen hero.
 *
 * The films in public/hero are cut from the Pexels originals (4K, except
 * income at 1080p30): family 8912984 from 5.2s, retirement 8161702 from
 * 1.0s, coast 6624738 from 0s, income 8208434 from 1.0s. Each is 6.4s at
 * 1920x1080, 25fps, silent H.264: libx264 veryslow, two-pass at 2300 kbps
 * (about 1.8 MB, under the 2 MB web-asset cap in tracked-file-size.test.ts),
 * -movflags +faststart. Family and coast are shorter than 6.4s and are
 * slowed with ffmpeg's minterpolate, never by repeating frames, which
 * stutters. The family cut starts at 5.2s because the father sticks his
 * tongue out at 3.1-3.7s and again at 5.0-5.16s. Each .webp poster is its clip's
 * first frame, 1600x900, so the still and the film meet without a jump.
 * Shrinking them below 1080p brought back the soft, blocky picture.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { ArrowRight, Pause, Play } from 'lucide-react';
import type { TrustFact } from '../../config/companyFacts';
import { pad2 } from './format';
import '../styles/navigator.css';
import '../styles/sections.css';
import '../styles/home.css';

export interface HeroAction {
  text: string;
  link: string;
}

export interface HeroSlide {
  id: number;
  title: string;
  accent: string;
  description: string;
  primary: HeroAction;
  secondary: HeroAction;
}

export type FilmSlide = Omit<HeroSlide, 'id'> & { film: string };

interface HomeHeroProps {
  films: readonly FilmSlide[];
  badge: string;
  flagSrc: string;
  slides: readonly HeroSlide[];
  trustFacts: readonly TrustFact[];
  slideMs?: number;
}

/** One compass heading per slide, purely decorative. */
const HEADINGS = [
  { deg: 32, label: '032° NNE' },
  { deg: 58, label: '058° ENE' },
  { deg: 14, label: '014° NNE' },
  { deg: 76, label: '076° ENE' },
] as const;
const PRETORIA = '25°44′S 28°11′E';

// Match the existing compact compass breakpoint. No film or poster is
// mounted on phones, including for visitors who have motion enabled.
const COMPACT = '(max-width: 860px)';

/** How long the incoming film takes to cover the outgoing one (home.css). */
const DISSOLVE_MS = 400;

/**
 * One film of the stack. Every film stays mounted, so a film that has been
 * shown once is never fetched or decoded again, and the next one is loaded
 * while the current one plays: a slide change never waits on the network.
 * The poster is the clip's own first frame, so the still and the moving
 * picture meet without a jump.
 */
function HeroFilm({
  film,
  active,
  load,
  playing,
}: {
  film: string;
  active: boolean;
  load: boolean;
  playing: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);

  // A film that comes back on screen starts from the top.
  useEffect(() => {
    const video = ref.current;
    if (video && active && video.currentTime > 0) video.currentTime = 0;
  }, [active]);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (active && playing) {
      // Low Power Mode and autoplay policies may block even muted playback.
      // Keep the still and the links usable in that case.
      void video.play().catch(() => {});
      return;
    }
    if (active) {
      video.pause();
      return;
    }
    // The outgoing film keeps moving underneath while the next one fades in.
    const timer = window.setTimeout(() => video.pause(), DISSOLVE_MS);
    return () => window.clearTimeout(timer);
    // `load` is a dependency: the source is set a render after playback is
    // allowed, and play() has to be asked again once it is there.
  }, [active, playing, load]);

  return (
    <video
      ref={ref}
      className="nwhh-film"
      data-active={active}
      muted
      playsInline
      preload={load ? 'auto' : 'none'}
      poster={load || active ? `/hero/${film}.webp` : undefined}
      src={load ? `/hero/${film}.mp4` : undefined}
    />
  );
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function HomeHero({
  badge,
  flagSrc,
  slides: compactSlides,
  films,
  trustFacts,
  slideMs = 8000,
}: HomeHeroProps) {
  const [index, setIndex] = useState(0);
  // Read before the first render: under reduced motion navigator.css shortens
  // every animation to 0.01ms, so a bar that ran for even one frame would end
  // at once and skip a slide.
  const [autoplay, setAutoplay] = useState(() => !prefersReducedMotion());
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  const [compact, setCompact] = useState(() => window.matchMedia?.(COMPACT).matches ?? false);
  useEffect(() => {
    const query = window.matchMedia?.(COMPACT);
    const update = () => {
      // Replacing the layout removes the old focus and hover targets.
      setHovered(false);
      setFocused(false);
      setCompact(query.matches);
    };
    query?.addEventListener?.('change', update);
    return () => query?.removeEventListener?.('change', update);
  }, []);
  const slides = compact ? compactSlides : films;
  const stage = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  // Films that have started loading. A film stays loaded once it has begun.
  const [loaded, setLoaded] = useState<ReadonlySet<number>>(() => new Set());
  useEffect(() => {
    if (compact || !stage.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, [compact]);

  useEffect(() => {
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const stop = () => {
      if (motion?.matches) setAutoplay(false);
    };
    motion?.addEventListener?.('change', stop);
    return () => motion?.removeEventListener?.('change', stop);
  }, []);

  const current = slides.length > 0 ? index % slides.length : 0;
  // The films move whenever the slides may: hovering or focusing the copy
  // holds the slide, not the picture, so reading a slide never freezes it.
  const filmsPlaying = !compact && visible && autoplay;
  // While a film plays, load it and the one after it. Under reduced motion
  // nothing plays, so only the stills are fetched.
  useEffect(() => {
    if (!filmsPlaying || films.length === 0) return;
    const next = (current + 1) % films.length;
    setLoaded((had) =>
      had.has(current) && had.has(next) ? had : new Set([...had, current, next]),
    );
  }, [filmsPlaying, current, films.length]);

  if (slides.length === 0) return null;
  const slide = slides[current];
  const compass = HEADINGS[current % HEADINGS.length];
  const running = (compact || visible) && autoplay && !hovered && !focused && slides.length > 1;
  function select(i: number) {
    if (current === i) return;
    setIndex(i);
  }
  const advance = () => select((current + 1) % slides.length);

  const pause = (
    <button
      type="button"
      className="nwhh-pause"
      aria-label={autoplay ? 'Pause slides' : 'Play slides'}
      onClick={() => setAutoplay((on) => !on)}
    >
      {autoplay ? (
        <Pause size={13} strokeWidth={2} aria-hidden="true" />
      ) : (
        <Play size={13} strokeWidth={2} aria-hidden="true" />
      )}
    </button>
  );
  const carousel = (
    <>
      <p className="nwhh-pill">
        <img src={flagSrc} alt="" width={24} height={17} />
        {badge}
      </p>
      <div
        className="nwhh-slides"
        role="group"
        aria-roledescription="carousel"
        aria-label="Highlights"
        aria-live={running ? 'off' : 'polite'}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
        }}
      >
        <div
          key={slide.title}
          role="group"
          aria-roledescription="slide"
          aria-label={`${current + 1} of ${slides.length}`}
        >
          <h1 className="nwhh-title nwhh-up">
            {slide.title} <span className="nw-accent">{slide.accent}</span>
          </h1>
          <p className="nwhh-lead nwhh-up2">{slide.description}</p>
          <div className="nwhh-ctas nwhh-up3">
            <Link className="nw-btn nw-btn--lg" to={slide.primary.link}>
              {slide.primary.text}
              <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
            </Link>
            <Link className="nw-ghost-dark nw-btn--lg" to={slide.secondary.link}>
              {slide.secondary.text}
            </Link>
          </div>
        </div>
      </div>
      {slides.length > 1 ? (
        <div className="nwhh-controls">
          {!compact && pause}
          <span className={compact ? 'nwhh-count nw-mono' : 'nwhh-count'} aria-hidden="true">
            {pad2(current + 1)} / {pad2(slides.length)}
          </span>
          <div className="nwhh-dots">
            {slides.map((s, i) => {
              const active = i === current;
              return (
                <button
                  key={s.title}
                  type="button"
                  className="nwhh-dot"
                  aria-label={`Show highlight ${i + 1} of ${slides.length}`}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => select(i)}
                >
                  <span className="nwhh-dot-bar" data-complete={i < current} data-paused={!running}>
                    {active ? (
                      <span
                        key={`${s.title}-${index}`}
                        className="nwhh-dot-fill"
                        data-testid="hero-progress"
                        style={
                          {
                            '--nwhh-slide-ms': `${compact ? slideMs : 6000}ms`,
                            animationPlayState: running ? 'running' : 'paused',
                          } as CSSProperties
                        }
                        // Only a running bar moves the slide on. A paused
                        // one can still report an end (reduced motion
                        // shortens it to 0.01ms), which must not advance.
                        onAnimationEnd={running ? advance : undefined}
                      />
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
          {compact && pause}
        </div>
      ) : null}
    </>
  );
  const trust = (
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
  );

  if (compact) {
    return (
      <section className="nwhh" aria-label="Hero">
        <div className="nw-grid-bg" aria-hidden="true" />
        <div className="nwhh-glow" aria-hidden="true" />
        <div className="nw-wrap nwhh-inner">
          <div className="nwhh-grid">
            <div>
              {carousel}
              <div className="nwhh-chip" aria-hidden="true">
                <MiniCompass deg={compass.deg} />
                <div>
                  <div className="nwhh-chip-l nw-mono">Heading {compass.label}</div>
                  <div className="nwhh-chip-v nw-mono">Pretoria · {PRETORIA}</div>
                </div>
              </div>
            </div>
          </div>
          {trust}
        </div>
      </section>
    );
  }
  return (
    <section className="nwhh nwhh-desktop" aria-label="Hero">
      <div className="nwhh-stage" ref={stage}>
        <div className="nwhh-media" aria-hidden="true">
          {films.map(({ film }, i) => (
            <HeroFilm
              key={film}
              film={film}
              active={i === current}
              load={loaded.has(i)}
              playing={filmsPlaying}
            />
          ))}
        </div>
        <div className="nw-wrap nwhh-copy">
          {carousel}
          <Compass />
        </div>
      </div>
      <div className="nw-wrap">{trust}</div>
    </section>
  );
}

function Compass() {
  return (
    <svg className="nwhh-compass" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <circle
        cx="50"
        cy="50"
        r="46"
        fill="#0D1626"
        fillOpacity=".18"
        stroke="white"
        strokeOpacity=".5"
        strokeWidth=".7"
      />
      <circle
        cx="50"
        cy="50"
        r="41"
        fill="none"
        stroke="white"
        strokeOpacity=".8"
        strokeWidth="2"
        strokeDasharray=".8 3.494"
      />
      <circle
        cx="50"
        cy="50"
        r="39"
        fill="none"
        stroke="white"
        strokeWidth="6"
        strokeDasharray="1.5 18.92"
      />
      <text x="50" y="25" textAnchor="middle" fontSize="10" fill="white" fontWeight="600">
        N
      </text>
      <g transform="rotate(32 50 50)">
        <path fill="white" d="M50 15 56 50H44Z" />
        <path fill="#C1A7E9" d="M50 85 56 50H44Z" />
        <circle cx="50" cy="50" r="3.8" fill="#0D1626" stroke="white" />
      </g>
    </svg>
  );
}
/** The small compass in the phone chip. */
function MiniCompass({ deg }: { deg: number }) {
  return (
    <svg width="52" height="52" viewBox="0 0 480 480" focusable="false">
      <circle
        cx="240"
        cy="240"
        r="224"
        fill="none"
        stroke="rgba(255,255,255,0.22)"
        strokeWidth="12"
      />
      <circle
        cx="240"
        cy="240"
        r="196"
        fill="none"
        stroke="#C5CAD3"
        strokeOpacity="0.75"
        strokeWidth="28"
        strokeDasharray="4 98.63"
      />
      <g className="nwhh-needle" style={{ transform: `rotate(${deg}deg)` }}>
        <polygon points="240,64 264,240 216,240" fill="#C5CAD3" />
        <polygon points="240,416 264,240 216,240" fill="rgba(255,255,255,0.3)" />
      </g>
      <circle cx="240" cy="240" r="24" fill="#0D1626" stroke="#C5CAD3" strokeWidth="10" />
    </svg>
  );
}
