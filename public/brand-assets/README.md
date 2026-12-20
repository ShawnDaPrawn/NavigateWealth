# Navigate Wealth logo files

The identity is **True North** (December 2026): a compass mark (an ink ring
with a violet north needle) and a Newsreader wordmark. It replaced the sail
identity everywhere at once: site, portal, admin, PDFs, emails, the share
images, the favicons and the native app icons.

## Where the files come from

Every logo file in this directory is generated. Do not edit or add one by
hand:

```bash
npm run brand:assets    # scripts/brand/build-brand-assets.mjs
```

It reads the vector masters in `brand-source/true-north-2026-12/` (the pack
as supplied), crops each to its ink so that a height sets the size exactly,
and writes the files below, the favicons in `public/`, and
`src/shared/brand/brandLogoPng.ts` (base64 PNGs for the Edge Function's
PDFs). Then run `npm run mobile:assets` for the Android and iOS icons and
splash screens.

Code never names these files directly. It reads them from
`src/shared/brand/brandLogo.ts` (`BRAND_LOGO`, `BRAND_LOGO_STACKED`,
`BRAND_WORDMARK`, `BRAND_ICON`, ...), which also holds each one's aspect
ratio. `src/shared/brand/__tests__/brandLogo.test.ts` checks the module
against these files and fails if a retired sail file is referenced anywhere.

## The files

`-light` is for light backgrounds (navy ink, violet needle); `-dark` is for
dark backgrounds (white ink, violet needle). Each comes as SVG and as a PNG.

| File                                                    | What                                             |
| ------------------------------------------------------- | ------------------------------------------------ |
| `navigate-wealth-logo-{light,dark}`                     | Horizontal logo: compass then wordmark. Default. |
| `navigate-wealth-logo-stacked-{light,dark}`             | Compass above the wordmark, for square spaces.   |
| `navigate-wealth-wordmark-{light,dark}`                 | Wordmark alone.                                  |
| `navigate-wealth-icon-{light,dark}`                     | Compass alone.                                   |
| `navigate-wealth-icon-micro-{light,dark}.svg`           | The pack's compass for 16–24px placements.       |
| `navigate-wealth-logo-mono-{black,white}.svg`           | One-colour logo, for single-ink print.           |
| `navigate-wealth-app-icon.svg`                          | The square app icon: compass on white.           |
| `navigate-wealth-social.png`                            | Square profile image (structured-data logo).     |
| `navigate-wealth-og.png`                                | 1200×630 share image (scripts/seo).              |
| `share/*.png`                                           | Per-page share images (see below).               |
| `email-signature/navigate-wealth-logo-{light,dark}.png` | Email signature logo (see below).                |

The horizontal logo must not be drawn narrower than 160px; use the icon
below that.

## The browser-tab icon

`public/favicon.svg`, `public/favicon-32x32.png` and `public/favicon.ico` are
the compass on no background, filling the square. They are the one drawing
the script makes itself: the pack's construction of the compass at a heavier
weight (`faviconCompass` in the script), because the pack's micro icon has a
ring about one pixel wide at 16px. The SVG turns white, with a lighter
violet, on a dark browser; the PNG and the ICO cannot, and carry the
light-browser colours.

`public/favicon-192x192.png`, `favicon-512x512.png`, the two
`maskable-icon-*` files and `apple-touch-icon.png` are a different thing
under a similar name: the installed app's icon, the compass on a white tile,
for a home screen. The manifest, the push notification and
`apple-touch-icon` use them. `index.html` must not link one as `rel="icon"`:
a tab then shows a small compass in a white box.
`src/shared/brand/__tests__/favicon.test.ts` holds all of this.

## Share images

The 1200×630 cards in `share/` were drawn with the sail wordmark baked into
their footer. `scripts/brand/swap-share-image-logo.mjs` refilled that box and
drew the True North logo in its place; `scripts/seo/generate-share-images.mjs`
draws on top of two of the cards, so new cards carry it too.

Every share tag names a card with a fingerprint of its picture
(`share/about.png?v=053aa6fa9d`), from `src/shared/brand/share-image-versions.json`.
WhatsApp, LinkedIn and Facebook keep a preview's picture under its address, and
after the logo swap WhatsApp went on showing the sail logo because the
addresses had not changed. Both scripts above refresh the fingerprints; after
changing a card any other way, run `npm run share:versions`.
`src/components/seo/__tests__/shareImageVersions.test.ts` fails until you do.

## Retired files

The sail identity's files (`navigate-wealth-primary.svg`, `-reversed`,
`-icon-only-*`, `-logo-only-*`, `-monochrome`, `-brand`, and the rest) were
deleted, along with their sources (`brand-source/approved-source`,
`extracted-source`, `rollback-2026-03-24`) and generators. They are in git
history before December 2026. `vercel.json` redirects their old addresses to
the nearest True North file, so a link from outside shows the new logo rather
than a broken image.

## Email signature logos

`email-signature/navigate-wealth-logo-light.png` and `-dark.png` are the
horizontal logo at 120px high. The admin's email signature generator links to
them by absolute URL on www.navigatewealth.co, so a sent signature keeps
loading them: do not rename or move them. PNG, not SVG, because Gmail and
Outlook do not show SVG.
