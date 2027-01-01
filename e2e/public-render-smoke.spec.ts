/**
 * Public render smoke — the one e2e journey that runs in CI (roadmap §8.3).
 *
 * WHAT GAP THIS CLOSES
 * --------------------
 * Nothing in CI has ever verified that the application RUNS. `npm run build`
 * proves the bundle compiles; it does not prove the app renders, and the two
 * come apart in exactly the way that hurts:
 *
 *   - a lazy chunk that 404s after a deploy (the stale-`.default` crash class
 *     already recorded in the ledger for 2026-08-24),
 *   - a provider that throws on mount,
 *   - a router change that turns a public marketing route into a blank page.
 *
 * Every one of those ships green today. This spec opens the two highest-traffic
 * public routes in a real browser and asserts they actually painted.
 *
 * WHY THESE TWO ROUTES
 * --------------------
 * `/` and `/get-quote` are the top of the revenue funnel and are reachable with
 * no session, which is what makes this journey credential-free — and therefore
 * the only one of the six specs in this directory that can run in CI at all.
 * The other five are skipped without seeded accounts or signer tokens.
 *
 * Because it is the only spec CI runs, it also carries the layout checks that
 * need a real browser, because jsdom does no layout: the desktop nav dropdowns
 * must show every tile description in full, and a product's pop-up on a phone
 * must show the people in its picture and fit its buttons on the screen.
 *
 * WHAT THIS DELIBERATELY DOES NOT DO
 * ----------------------------------
 * It submits nothing. A real quote submission would create a live lead and fire
 * two staff emails, because a preview deploy still talks to the production Edge
 * Function. Asserting the wizard renders and is interactive is the honest limit
 * of what can be tested without a seeded environment; the full submit journey is
 * tracked in §8.3 and needs the seeded accounts §7 is blocked on.
 */
import { test, expect } from '@playwright/test';

const ROUTES = [
  { path: '/', mustContain: 'Navigate Wealth' },
  { path: '/get-quote', mustContain: 'Get Your Personalised Quote' },
];

for (const route of ROUTES) {
  test(`${route.path} renders in a real browser`, async ({ page }) => {
    /** Console errors that indicate the app itself broke, not the network. */
    const appErrors: string[] = [];
    page.on('pageerror', (err) => appErrors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      const text = msg.text();

      // A LAZY-CHUNK FAILURE IS THE HEADLINE CASE THIS SPEC EXISTS TO CATCH, and
      // it reports as "Failed to fetch dynamically imported module". React's
      // error boundary may absorb it, so it can arrive as a console error rather
      // than a pageerror — and on `/` the surviving nav shell still contains
      // "Navigate Wealth" and well over 200 characters, so the other assertions
      // would not notice. Never filter these, whatever else they match.
      if (
        /dynamically imported module|ChunkLoadError|Loading chunk .* failed|Importing a module script failed/i.test(
          text,
        )
      ) {
        appErrors.push(`console: ${text}`);
        return;
      }

      // Otherwise ignore only KNOWN-BENIGN sources, matched by origin rather
      // than by error phrasing:
      //   - Supabase: a preview build carries no session and a sandboxed runner
      //     may not egress to it at all;
      //   - `/_vercel/insights` + `/_vercel/speed-insights`, injected by Vercel's
      //     CDN at serve time and therefore 404 against any other origin.
      //     Verified 2026-08-25: those two were the ONLY 4xx on the homepage.
      if (/supabase\.co|\/_vercel\//i.test(text)) return;

      // A bare resource 404 with no URL attached is browser noise we cannot
      // attribute; the response listener below is the authoritative check for
      // first-party assets.
      if (/^Failed to load resource/i.test(text) && !/localhost|127\.0\.0\.1/i.test(text)) return;

      appErrors.push(`console: ${text}`);
    });

    // First-party assets must all load. A 404 on our own JS chunk is the
    // deploy-time failure this spec is for, and it is far more reliably seen
    // here than in console text.
    page.on('response', (res) => {
      const url = res.url();
      if (res.status() < 400) return;
      if (!/localhost|127\.0\.0\.1/.test(url)) return;
      if (/\/_vercel\//.test(url)) return;
      appErrors.push(`asset ${res.status()}: ${url}`);
    });

    const response = await page.goto(route.path, { waitUntil: 'domcontentloaded' });
    expect(response?.status(), `${route.path} did not return 200`).toBeLessThan(400);

    // The app must actually paint — not just serve index.html. A crashed React
    // tree still returns 200 with an empty <div id="root">.
    await expect(page.locator('body')).toContainText(route.mustContain, { timeout: 20_000 });

    const bodyText = (await page.locator('body').innerText()).trim();
    expect(bodyText.length, `${route.path} rendered an essentially empty page`).toBeGreaterThan(
      200,
    );

    expect(appErrors, `${route.path} raised application errors`).toEqual([]);
  });
}

// The first showed "Something went wrong" on every page to a visitor who blocks cookies, and
// the second a blank page to one on 31 December 2026.
test('the website opens in a browser that refuses storage and has no service worker', async ({
  page,
}) => {
  await page.addInitScript(() => {
    for (const name of ['localStorage', 'sessionStorage'])
      Object.defineProperty(window, name, {
        configurable: true,
        get() {
          throw new DOMException('Access is denied for this document.', 'SecurityError');
        },
      });
    Object.defineProperty(Navigator.prototype, 'serviceWorker', { get: () => undefined });
  });
  await page.goto('/get-quote', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Personalised Quote/);
});

test('risk management providers occupy their own section between business cover and FAQs', async ({
  page,
}) => {
  await page.goto('/risk-management', { waitUntil: 'domcontentloaded' });
  const partners = page.getByRole('region', { name: 'Trusted partners' });
  await expect(partners.getByRole('img')).toHaveCount(7);

  const business = await page.locator('#businesses').boundingBox();
  const providers = await partners.boundingBox();
  const faq = await page.locator('#faq').boundingBox();
  if (!business || !providers || !faq) throw new Error('Expected visible service page sections');
  expect(providers.y).toBeGreaterThanOrEqual(business.y + business.height);
  expect(providers.y + providers.height).toBeLessThanOrEqual(faq.y);
});

// The service photographs are square with the faces in the upper half. Until
// 2026-12-27 the pop-up cropped them to a shallow band around the middle, which
// cut the heads off on every service page.
for (const phone of [
  { name: 'a small phone', width: 360, height: 740 },
  { name: 'a large phone', width: 412, height: 915 },
  { name: 'a phone held sideways', width: 740, height: 360 },
]) {
  test(`a product opened on ${phone.name} shows its picture from the top and fits its buttons`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: phone.width, height: phone.height });
    await page.goto('/risk-management', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Severe Illness/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Severe Illness Cover' });
    const picture = sheet.getByRole('img').first();
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(1);

    // What `object-fit: cover` shows of the photograph, as shares of its height.
    const shown = await picture.evaluate((img: HTMLImageElement) => {
      const scale = Math.max(
        img.clientWidth / img.naturalWidth,
        img.clientHeight / img.naturalHeight,
      );
      const drawn = img.naturalHeight * scale;
      const y = getComputedStyle(img).objectPosition.split(' ')[1];
      const top = y.endsWith('%')
        ? ((drawn - img.clientHeight) * parseFloat(y)) / 100
        : -parseFloat(y);
      return { top: top / drawn, height: img.clientHeight / drawn, width: img.clientWidth };
    });
    expect(shown.top, 'the top of the picture is cut off').toBeLessThanOrEqual(0.01);
    if (phone.height > phone.width) {
      expect(shown.height, 'too little of the picture shows').toBeGreaterThanOrEqual(0.7);
    }

    const panel = await sheet.evaluate((el) => ({
      width: el.clientWidth,
      right: el.getBoundingClientRect().right,
    }));
    expect(shown.width, 'the picture does not fill the pop-up').toBe(panel.width);
    for (const name of ['Get a quote', 'Book a Free Consultation']) {
      const right = await sheet
        .getByRole('link', { name })
        .evaluate((el) => el.getBoundingClientRect().right);
      expect(right, `"${name}" runs off the pop-up`).toBeLessThanOrEqual(panel.right);
    }
  });
}

test('/get-quote presents an interactive wizard, not a static page', async ({ page }) => {
  // The quote wizard is the untested revenue path. This does not submit — see
  // the header — but it does assert the first step is present and interactive,
  // which is the difference between "the route renders" and "the funnel works".
  await page.goto('/get-quote', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('body')).toContainText('Choose your service', { timeout: 20_000 });
  await expect(page.locator('body')).toContainText('Your details');

  // Target a NAMED service card. `getByRole('button').first()` was the public
  // navigation, which renders before the wizard — so it stayed green even if
  // every ServiceCard were disabled or its selection broken, i.e. it asserted
  // nothing about the funnel it claimed to cover. In the Navigator design each
  // card is a link to that service's details step, labelled by its service.
  const serviceCard = page.getByRole('link', { name: 'Get a Risk Management quote' });
  await expect(serviceCard).toBeVisible();
  await expect(serviceCard).toBeEnabled();

  // And prove the selection actually does something: step 2 collects details,
  // so choosing a service must surface a form control. A card that renders but
  // no longer advances the wizard is a broken funnel that still looks fine.
  await serviceCard.click();
  await expect(page.locator('input, select, textarea').first()).toBeVisible({ timeout: 20_000 });
});

test('desktop nav dropdown descriptions show in full inside their tiles', async ({
  page,
}, testInfo) => {
  // Each mega-menu tile fits two lines of description and clamps the rest with
  // "…". Copy that wraps further gets cut off, which is the regression this
  // guards. Wrapping depends on the real font and panel width, so only a
  // browser can check it; the unit test's character budget is a proxy.
  test.skip(testInfo.project.name.startsWith('mobile'), 'the mega menus are desktop-only');

  // 1200px is where the header shows its desktop menus (below it, the phone
  // menu), and the tightest width.
  for (const width of [1200, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    for (const menu of ['Services', 'Solutions', 'Company']) {
      await page.getByRole('button', { name: menu, exact: true }).click();
      const descriptions = page.getByTestId('nav-tile-description');
      await expect(descriptions.first()).toBeVisible();

      const problems = await descriptions.evaluateAll((els) =>
        els.flatMap((el) => {
          const tile = el.closest('a');
          const text = el.textContent ?? '';
          const found: string[] = [];
          if (el.scrollHeight > el.clientHeight + 1) found.push(`cut off: "${text}"`);
          if (tile && el.getBoundingClientRect().bottom > tile.getBoundingClientRect().bottom) {
            found.push(`spills out of its tile: "${text}"`);
          }
          return found;
        }),
      );
      expect(problems, `${menu} dropdown at ${width}px`).toEqual([]);

      await page.keyboard.press('Escape');
      await expect(descriptions).toHaveCount(0);
    }
  }
});
