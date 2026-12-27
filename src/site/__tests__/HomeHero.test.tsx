/**
 * The home page's hero: one message over one slow film. Covers who gets the
 * film (not a phone, nor a visitor who asks for less motion), that it can always
 * be stopped, and that a browser which will not start it still shows the still.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { MapPin } from 'lucide-react';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { HomeHero } from '../sections/HomeHero';

const PUBLIC_DIR = resolve(__dirname, '../../../public');

const play = () => vi.mocked(HTMLMediaElement.prototype.play);
const pause = () => vi.mocked(HTMLMediaElement.prototype.pause);
const film = () => document.querySelector('video');
const button = (name: 'Pause film' | 'Play film') => screen.getByRole('button', { name });

/** A browser with this screen and motion setting; `reduceMotion` turns it on later. */
function stubBrowser({ phone = false, reducedMotion = false } = {}) {
  const listeners: Array<() => void> = [];
  const state = { reducedMotion };
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    get matches() {
      return query.includes('reduced-motion') ? state.reducedMotion : !phone;
    },
    addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
    removeEventListener: () => {},
  }));
  return {
    reduceMotion() {
      state.reducedMotion = true;
      act(() => listeners.forEach((listener) => listener()));
    },
  };
}

function renderHero() {
  render(
    <MemoryRouter>
      <HomeHero
        badge="Proudly South African"
        flagSrc="/flag.png"
        title="Your independent financial advisor,"
        accent="anywhere in South Africa."
        lead="We compare providers."
        primary={{ text: 'Book', link: '/schedule-consultation' }}
        secondary={{ text: 'Services', link: '/services' }}
        trustFacts={[{ value: 'Nationwide', label: 'Online or in person', icon: MapPin }]}
      />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('HomeHero film', () => {
  it('plays one silent, looping film, offering the smaller file first', () => {
    renderHero();
    expect(document.querySelectorAll('video')).toHaveLength(1);
    expect(film()!.muted && film()!.loop && film()!.playsInline).toBe(true);
    expect([...film()!.querySelectorAll('source')].map((s) => s.getAttribute('src'))).toEqual([
      '/hero/south-africa-coast.av1.mp4',
      '/hero/south-africa-coast.mp4',
    ]);
    expect(play()).toHaveBeenCalledTimes(1);
  });

  it('names only files that exist, and leaves no unused film behind', () => {
    renderHero();
    const media = document.querySelector('.nwhh-media')!;
    const named = [
      ...[...media.querySelectorAll('[src]')].map((e) => e.getAttribute('src')!),
      ...[...media.querySelectorAll('[srcset]')].map((e) => e.getAttribute('srcset')!),
    ];
    for (const path of named) expect(existsSync(resolve(PUBLIC_DIR, `.${path}`)), path).toBe(true);
    expect(readdirSync(resolve(PUBLIC_DIR, 'hero')).sort()).toEqual(
      named.map((path) => basename(path)).sort(),
    );
  });

  it('can be paused and played again (WCAG 2.2.2)', () => {
    renderHero();
    pause().mockClear();
    fireEvent.click(button('Pause film'));
    expect(pause()).toHaveBeenCalledTimes(1);
    // Still on the page, so it resumes where it stopped.
    expect(film()).not.toBeNull();
    fireEvent.click(button('Play film'));
    expect(play()).toHaveBeenCalledTimes(2);
    expect(button('Pause film')).toBeDefined();
  });

  it('fetches no film for a visitor who asks for reduced motion, until they press Play', () => {
    stubBrowser({ reducedMotion: true });
    renderHero();
    expect(film()).toBeNull();
    expect(play()).not.toHaveBeenCalled();
    fireEvent.click(button('Play film'));
    expect(film()).not.toBeNull();
    expect(play()).toHaveBeenCalledTimes(1);
  });

  it('stops when the visitor turns reduced motion on', () => {
    const browser = stubBrowser();
    renderHero();
    expect(button('Pause film')).toBeDefined();
    browser.reduceMotion();
    expect(button('Play film')).toBeDefined();
    expect(pause()).toHaveBeenCalled();
  });

  it('gives a phone the still cut for its shape, with no film and no film button', () => {
    stubBrowser({ phone: true });
    renderHero();
    expect(film()).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    const still = document.querySelector('.nwhh-media source')!;
    expect(still.getAttribute('media')).toBe('(max-width: 640px)');
    expect(still.getAttribute('srcset')).toBe('/hero/south-africa-coast-phone.webp');
  });

  it('falls back to the still and offers Play when the browser refuses to start the film', async () => {
    play().mockRejectedValueOnce(new DOMException('Low Power Mode', 'NotAllowedError'));
    renderHero();
    expect(await screen.findByRole('button', { name: 'Play film' })).toBeDefined();
    expect(film()).toBeNull();
    fireEvent.click(button('Play film'));
    expect(film()).not.toBeNull();
    expect(play()).toHaveBeenCalledTimes(2);
  });

  it('keeps the film when a pause interrupts it starting', async () => {
    play().mockRejectedValueOnce(new DOMException('interrupted by pause()', 'AbortError'));
    renderHero();
    await act(async () => {});
    expect(film()).not.toBeNull();
    expect(button('Pause film')).toBeDefined();
  });

  it('rests the film while the hero is off screen', () => {
    let seen: (entries: Array<{ isIntersecting: boolean }>) => void = () => {};
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: typeof seen) {
          seen = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    renderHero();
    pause().mockClear();
    play().mockClear();
    act(() => seen([{ isIntersecting: false }]));
    expect(pause()).toHaveBeenCalledTimes(1);
    // Resting is not pausing: the visitor did not ask for it, so Play is not offered.
    expect(button('Pause film')).toBeDefined();
    act(() => seen([{ isIntersecting: true }]));
    expect(play()).toHaveBeenCalledTimes(1);
  });
});

describe('HomeHero words', () => {
  it('reads as one heading, a lead, two actions and the facts', () => {
    renderHero();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Your independent financial advisor, anywhere in South Africa.',
    );
    expect(screen.getByRole('link', { name: 'Book' }).getAttribute('href')).toBe(
      '/schedule-consultation',
    );
    expect(screen.getByRole('link', { name: 'Services' }).getAttribute('href')).toBe('/services');
    expect(screen.getByRole('list', { name: 'About the practice' }).textContent).toBe(
      'NationwideOnline or in person',
    );
    // The film is scenery: a screen reader is not told about it.
    expect(document.querySelector('.nwhh-media')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('keeps the film behind the words', () => {
    // jsdom has no layout, so this pins the stylesheet. A film lifted above its
    // own stacking context once covered the headline and the buttons.
    const css = readFileSync(resolve(__dirname, '../styles/home.css'), 'utf8');
    const rule = (selector: string) => {
      const at = css.indexOf(`\n${selector} {`);
      expect(at, selector).toBeGreaterThan(-1);
      return css.slice(at, css.indexOf('}', at));
    };
    expect(rule('.nw-site .nwhh')).toMatch(/isolation:\s*isolate;/);
    expect(rule('.nw-site .nwhh-media')).toMatch(/z-index:\s*-1;/);
  });
});
