/**
 * The redesigned home page, reached the way production reaches it: HomePage
 * with the design switch on lazy-loads NavigatorHomePage. Covers what the
 * redesign must not lose (the links, the FAQ text behind the JSON-LD, the
 * featured articles, the partner list, leads reaching the endpoint with the
 * same payload) and what it adds (a carousel that pauses on hover and focus,
 * field validation, the confirmation in place).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../design', () => ({ SITE_DESIGN: 'navigator', resolveSiteDesign: () => 'navigator' }));
vi.mock('../../utils/supabase/info', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/supabase/info')>()),
  projectId: 'proj',
  publicAnonKey: 'anon',
}));

const { HomePage } = await import('../../components/pages/HomePage');
const { commonFAQs } = await import('../../components/seo/seo-config');
const { PROVIDER_GROUPS } = await import('../../components/shared/providerGroups');

const ARTICLES = [
  {
    id: 'a',
    title: 'Less read',
    slug: 'less-read',
    category_name: 'Personal Finance',
    published_at: '2026-09-10T08:00:00Z',
    reading_time_minutes: 4,
    view_count: 3,
  },
  {
    id: 'b',
    title: 'Most read',
    slug: 'most-read',
    excerpt: 'The one readers chose.',
    category_name: 'Estate & Tax Planning',
    published_at: '2026-10-12T08:00:00Z',
    reading_time_minutes: 5,
    view_count: 90,
  },
  { id: 'c', title: 'Third', slug: 'third', view_count: 2 },
  { id: 'd', title: 'Fourth, not shown', slug: 'fourth', view_count: 1 },
];

function stubFetch(articles: unknown[] = ARTICLES, submit = { ok: true, body: {} }) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (String(url).includes('/publications/articles')) {
        return { ok: true, json: async () => ({ data: articles }) };
      }
      return { ok: submit.ok, json: async () => submit.body };
    }),
  );
}

function submitCalls() {
  return vi
    .mocked(fetch)
    .mock.calls.filter(([url]) => String(url).includes('/contact-form/submit'));
}

/**
 * Ends the active progress bar's fill animation. jsdom has no AnimationEvent,
 * so React listens for the WebKit-prefixed name there; a browser fires the
 * unprefixed one. Firing both works in either.
 */
function endProgress() {
  const bar = screen.getByTestId('hero-progress');
  fireEvent.animationEnd(bar);
  if (screen.queryByTestId('hero-progress') === bar) {
    fireEvent(bar, new Event('webkitAnimationEnd', { bubbles: true }));
  }
}

async function renderPage() {
  render(
    <MemoryRouter initialEntries={['/']}>
      <HomePage />
    </MemoryRouter>,
  );
  return screen.findByRole('heading', { level: 1 });
}

beforeEach(() => {
  stubFetch();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.getElementById('seo-structured-data')?.remove();
});

describe('Navigator home page', () => {
  it("has one H1: the current slide's headline, as on the board", async () => {
    const h1 = await renderPage();
    expect(h1.textContent).toBe('Financial advice for real life.');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    endProgress();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('When could you retire?');
  });

  it('links only to routes the site already serves', async () => {
    await renderPage();
    await screen.findByRole('link', { name: /Most read/ });
    const targets = new Set(screen.getAllByRole('link').map((a) => a.getAttribute('href')));
    expect(targets).toEqual(
      new Set([
        '/schedule-consultation',
        '/services',
        '/solutions/individuals',
        '/solutions/businesses',
        '/solutions/advisers',
        '/risk-management',
        '/retirement-planning',
        '/investment-management',
        '/estate-planning',
        '/tax-planning',
        '/employee-benefits',
        '/financial-planning',
        '/medical-aid',
        '/resources?section=insights',
        '/resources/article/most-read',
        '/resources/article/less-read',
        '/resources/article/third',
        '/ask-vasco',
        '/contact',
        'tel:+27126672505',
        'mailto:info@navigatewealth.co',
        '/legal/privacy-notice',
      ]),
    );
  });

  it('rotates the highlights when each progress bar fills', async () => {
    await renderPage();
    const carousel = screen.getByRole('group', { name: 'Highlights' });
    expect(carousel.getAttribute('aria-live')).toBe('off');
    expect(within(carousel).getByText(/Financial advice/)).toBeDefined();

    endProgress();
    expect(within(carousel).getByText(/When could/)).toBeDefined();
    expect(within(carousel).getByRole('link', { name: 'Get a Quote' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Show highlight 4 of 4' }));
    expect(within(carousel).getByText(/Who relies on/)).toBeDefined();
    expect(
      screen.getByRole('button', { name: 'Show highlight 4 of 4' }).getAttribute('aria-current'),
    ).toBe('true');
  });

  it('retains the compact carousel without downloading films or posters', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 860px)' }));
    const heading = await renderPage();
    expect(heading.textContent).toBe('Secure Your Financial Future.');
    expect(document.querySelector('.nwhh-chip')).not.toBeNull();
    expect(document.querySelector('video')).toBeNull();
    expect(screen.getByTestId('hero-progress').style.getPropertyValue('--nwhh-slide-ms')).toBe(
      '8000ms',
    );
  });

  it('keeps every film mounted and loads only the current and the next', async () => {
    await renderPage();
    const hero = screen.getByRole('region', { name: 'Hero' });
    const films = ['family', 'retirement', 'coast', 'income'];
    const videos = () => Array.from(hero.querySelectorAll('video'));
    const loaded = () => videos().filter((v) => v.getAttribute('src') !== null);
    expect(videos()).toHaveLength(4);
    for (const video of videos()) expect(video.muted && video.playsInline).toBe(true);

    for (const [i, film] of films.entries()) {
      const next = films[(i + 1) % films.length];
      const active = videos().filter((v) => v.dataset.active === 'true');
      expect(active).toHaveLength(1);
      expect(active[0].getAttribute('src')).toBe(`/hero/${film}.mp4`);
      expect(active[0].getAttribute('poster')).toBe(`/hero/${film}.webp`);
      expect(active[0].preload).toBe('auto');
      // The next film is already on its way before its slide comes up.
      expect(loaded().map((v) => v.getAttribute('src'))).toContain(`/hero/${next}.mp4`);
      if (i === 0) expect(loaded()).toHaveLength(2);
      endProgress();
    }
    // Back at the first slide: the same four elements, nothing fetched again.
    expect(videos()).toHaveLength(4);
    expect(videos()[0].dataset.active).toBe('true');
  });

  it('keeps the film moving while the pointer holds a slide', async () => {
    await renderPage();
    const carousel = screen.getByRole('group', { name: 'Highlights' });
    vi.mocked(HTMLMediaElement.prototype.pause).mockClear();
    vi.mocked(HTMLMediaElement.prototype.play).mockClear();
    fireEvent.mouseEnter(carousel);
    expect(screen.getByTestId('hero-progress').style.animationPlayState).toBe('paused');
    expect(HTMLMediaElement.prototype.pause).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Pause slides' }));
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
  });

  it('can be paused and played again (WCAG 2.2.2)', async () => {
    await renderPage();
    const carousel = screen.getByRole('group', { name: 'Highlights' });
    fireEvent.click(screen.getByRole('button', { name: 'Pause slides' }));
    expect(screen.getByTestId('hero-progress').style.animationPlayState).toBe('paused');
    expect(carousel.getAttribute('aria-live')).toBe('polite');
    endProgress();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Financial advice for real life.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Play slides' }));
    expect(screen.getByTestId('hero-progress').style.animationPlayState).toBe('running');
  });

  it('pauses while the pointer is over the highlights', async () => {
    await renderPage();
    const carousel = screen.getByRole('group', { name: 'Highlights' });
    fireEvent.mouseEnter(carousel);
    expect(screen.getByTestId('hero-progress').style.animationPlayState).toBe('paused');
    // Paused, a change of slide is announced.
    expect(carousel.getAttribute('aria-live')).toBe('polite');
    fireEvent.mouseLeave(carousel);
    expect(screen.getByTestId('hero-progress').style.animationPlayState).toBe('running');
  });

  it('does not rotate on its own when the visitor asks for reduced motion', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({ matches: query.includes('reduce'), media: query })),
    );
    await renderPage();
    expect(screen.getByTestId('hero-progress').style.animationPlayState).toBe('paused');
    expect(screen.getByRole('button', { name: 'Play slides' })).toBeDefined();
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
    // Only the first still is fetched; no film is.
    const hero = screen.getByRole('region', { name: 'Hero' });
    expect(hero.querySelectorAll('video[src]')).toHaveLength(0);
    expect(hero.querySelectorAll('video[poster]')).toHaveLength(1);
    // navigator.css shortens every animation to 0.01ms under reduced motion, so
    // the bar does end at once; that must not move the slide on.
    endProgress();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Financial advice for real life.',
    );
  });

  it('keeps the slide timer at its real length under reduced motion', () => {
    // jsdom applies no stylesheets, so this pins the rule itself: navigator.css
    // shortens every animation to 0.01ms under reduced motion, and without this
    // exemption pressing Play would flick through the slides.
    const css = readFileSync(resolve(__dirname, '../styles/home.css'), 'utf8');
    const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toMatch(
      /\.nwhh-dot-fill\s*\{\s*animation-duration:\s*var\(--nwhh-slide-ms, 8000ms\) !important;/,
    );
  });

  it('keeps the films under the shade and the copy', () => {
    // jsdom has no layout, so this pins the stylesheet. The active film is
    // raised over the outgoing one for the dissolve; without its own stacking
    // context that lifted it over the headline and the buttons.
    const css = readFileSync(resolve(__dirname, '../styles/home.css'), 'utf8');
    // Every block whose selector list ends with this selector, joined.
    const rule = (selector: string) => {
      const blocks: string[] = [];
      for (
        let at = css.indexOf(`${selector} {`);
        at > -1;
        at = css.indexOf(`${selector} {`, at + 1)
      ) {
        blocks.push(css.slice(at, css.indexOf('}', at)));
      }
      expect(blocks.length, selector).toBeGreaterThan(0);
      return blocks.join('\n');
    };
    expect(rule(".nw-site .nwhh-film[data-active='true']")).toMatch(/z-index:\s*1;/);
    expect(rule('.nw-site .nwhh-media')).toMatch(/isolation:\s*isolate;/);
    expect(rule('.nw-site .nwhh-media::after')).toMatch(/z-index:\s*2;/);
  });

  it('uses the standard site buttons in the hero, not restyled copies', () => {
    // jsdom applies no stylesheets, so this pins the stylesheet itself. The
    // hero once carried its own purple, height and corner radius for the two
    // actions; the buttons are styled once, in navigator.css.
    const css = readFileSync(resolve(__dirname, '../styles/home.css'), 'utf8');
    const heroButtonRules =
      css.match(/\.nwhh[\w-]*[^{}]*\.nw-(?:btn|ghost-dark|outline)[^{]*\{[^}]*\}/g) ?? [];
    for (const rule of heroButtonRules) {
      expect(rule).not.toMatch(
        /\b(?:background|border-color|border-radius|height|font-weight|color)\s*:/,
      );
    }
  });

  it('does not advance while paused, even if the bar reports an end', async () => {
    await renderPage();
    fireEvent.mouseEnter(screen.getByRole('group', { name: 'Highlights' }));
    endProgress();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Financial advice for real life.',
    );
  });

  it('keeps every FAQ answer in the document, matching the FAQPage data', async () => {
    await renderPage();
    await waitFor(() => expect(document.getElementById('seo-structured-data')).not.toBeNull());
    const data = JSON.parse(document.getElementById('seo-structured-data')!.textContent!);
    const faqPage = data['@graph'].find((n: { '@type': string }) => n['@type'] === 'FAQPage');
    expect(faqPage.mainEntity).toHaveLength(commonFAQs.length);

    const faq = screen.getByRole('region', { name: 'Frequently asked questions' });
    for (const { question, answer } of commonFAQs) {
      expect(within(faq).getByRole('button', { name: question })).toBeDefined();
      expect(faq.textContent).toContain(answer);
    }
  });

  it('shows the three most-read featured articles, the most read leading', async () => {
    await renderPage();
    await screen.findByRole('link', { name: /Most read/ });
    const cards = [...document.querySelectorAll('.nwin-card')];
    expect(cards.map((c) => c.getAttribute('href'))).toEqual([
      '/resources/article/most-read',
      '/resources/article/less-read',
      '/resources/article/third',
    ]);
    expect(cards[0].className).toContain('nwin-card--lead');
    // Dates as the board writes them, not the locale's "12 Oct" / "10 Sept".
    expect(cards[0].textContent).toContain('12 Oct 2026');
    expect(cards[1].textContent).toContain('10 Sep 2026');
    expect(screen.getByText('05 — Insights')).toBeDefined();
    expect(screen.getByText('06 — FAQ')).toBeDefined();
  });

  it('with no featured articles, drops the heading and keeps Ask Vasco', async () => {
    stubFetch([]);
    await renderPage();
    await waitFor(() => expect(screen.getByText('05 — FAQ')).toBeDefined());
    expect(screen.queryByRole('heading', { name: 'Featured Insights' })).toBeNull();
    expect(screen.getByRole('link', { name: /Ask Vasco a question/ })).toBeDefined();
  });

  it('lists every partner by service in a dialog that returns focus', async () => {
    await renderPage();
    const trigger = screen.getByRole('button', { name: /View All Partners/ });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: 'Our Trusted Partners' });
    for (const group of PROVIDER_GROUPS) {
      const heading = within(dialog).getByRole('heading', { name: group.title });
      const list = heading.closest('section')!.querySelector('ul')!;
      expect(list.querySelectorAll('li')).toHaveLength(group.providers.length);
    }
    expect(within(dialog).getByText('13 partners')).toBeDefined();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});

describe('Navigator home enquiry form', () => {
  function form() {
    return screen.getByRole('form', { name: 'Get Started' });
  }

  it('says which fields need fixing and sends nothing', async () => {
    await renderPage();
    fireEvent.change(within(form()).getByLabelText('Phone Number *'), {
      target: { value: '123' },
    });
    fireEvent.click(within(form()).getByRole('button', { name: /Book a Free Consultation/ }));
    expect(await screen.findByText('Enter your first name')).toBeDefined();
    expect(screen.getByText('Enter your last name')).toBeDefined();
    expect(screen.getByText('Enter your email address')).toBeDefined();
    expect(screen.getByText('Enter a valid phone number')).toBeDefined();
    expect(document.activeElement).toBe(within(form()).getByLabelText('First Name *'));
    expect(submitCalls()).toHaveLength(0);
  });

  it('sends what the live form sends, honeypot included, and confirms in place', async () => {
    await renderPage();
    const f = form();
    fireEvent.change(within(f).getByLabelText('First Name *'), { target: { value: ' Thandi ' } });
    fireEvent.change(within(f).getByLabelText('Last Name *'), {
      target: { value: 'van der Merwe' },
    });
    fireEvent.change(within(f).getByLabelText('Email Address *'), {
      target: { value: 'thandi@example.com' },
    });
    fireEvent.change(within(f).getByLabelText('Phone Number *'), {
      target: { value: '082 000 0000' },
    });
    fireEvent.change(within(f).getByLabelText('Service of Interest'), {
      target: { value: 'Medical Aid' },
    });
    await act(async () => {
      fireEvent.click(within(f).getByRole('button', { name: /Book a Free Consultation/ }));
    });

    expect(await screen.findByText('Thank you, Thandi.')).toBeDefined();
    expect(submitCalls()).toHaveLength(1);
    expect(JSON.parse(String(submitCalls()[0][1]!.body))).toEqual({
      firstName: 'Thandi',
      lastName: 'van der Merwe',
      email: 'thandi@example.com',
      phone: '082 000 0000',
      service: 'Medical Aid',
      website: '',
    });
  });

  it('defaults to a general consultation, as the live form does', async () => {
    await renderPage();
    const select = within(form()).getByLabelText('Service of Interest') as HTMLSelectElement;
    expect(select.value).toBe('General consultation / All Service');
    expect(select.selectedOptions[0].textContent).toBe('General consultation');
  });

  it('shows a failed send in the form instead of a confirmation', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stubFetch(ARTICLES, { ok: false, body: { error: 'Validation failed' } });
    await renderPage();
    const f = form();
    fireEvent.change(within(f).getByLabelText('First Name *'), { target: { value: 'Sipho' } });
    fireEvent.change(within(f).getByLabelText('Last Name *'), { target: { value: 'Dlamini' } });
    fireEvent.change(within(f).getByLabelText('Email Address *'), {
      target: { value: 'sipho@example.com' },
    });
    fireEvent.change(within(f).getByLabelText('Phone Number *'), {
      target: { value: '0821234567' },
    });
    fireEvent.click(within(f).getByRole('button', { name: /Book a Free Consultation/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('Validation failed');
    expect(screen.queryByText(/Thank you/)).toBeNull();
  });
});
