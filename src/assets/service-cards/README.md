# Service card photographs

The eight service cards on the home page and the eight rows on `/services`
(Risk Management, Medical Aid, Retirement Planning, Investment Management,
Employee Benefits, Tax Planning, Estate Planning, Financial Planning) share
one photograph per service. They are one series, generated for Navigate Wealth
to the same art direction as the service pages (`../service-pages/`), with a
landscape frame. They replaced the Figma stock exports in December 2026.

## How they are served

- Each `<name>.jpg` here is a 1440 x 1080 source. 4:3, because the home page
  card is 4:3; the `/services` row (200 x 136) crops it to about 3:2 and the
  phone card to a narrow thumbnail, both with `object-fit: cover`, so the
  subject sits in the centre.
- `npm run optimize:images` builds `public/img/optimized/card-<name>-<width>.{avif,webp}`
  for every file here (`photoSeriesTargets` in `scripts/brand/optimize-images.mjs`).
- `src/components/pages/homePageData.tsx` and `servicesPageData.ts` each name
  the key twice: `getOptimizedFallbackUrl('card-<name>')` for the `image`, and
  the same string as the `imageKey` beside it.
  `src/components/pages/__tests__/serviceCardImages.test.ts` fails if the two
  differ, if a service shows another service's photograph, if a key has no
  file here or a file here is unused, or if a file is not 4:3 and at least
  1440 px wide.
- There is no alt text to keep in step: the Navigator design shows the cards
  as decorative (`alt=""`), since each card's title names the service, and the
  legacy design uses the service's title.

## Adding or replacing one

1. Generate it with OpenAI's Images API (`gpt-image-2.6-sunburst`, `size`
   `1536x1152`, `quality` `high`). The prompt is one sentence or two of subject,
   then the art direction below, word for word. In the cloud sandbox the proxy
   adds the key; `scripts/newsletter/generate-image.mjs` shows the call.
2. Look at it beside the other seven before using it: same light, same
   palette, one clear subject in the centre, and no text, logos or readable
   screens.
3. Resize to 1440 x 1080, save as a progressive JPEG at quality 84 (under
   1 MB), name it `<service>.jpg`, and run `npm run optimize:images`.

## Art direction

It is the service pages' art direction with the composition sentence changed
for a landscape card.

> Art direction for the whole series: an editorial lifestyle photograph for an
> independent financial advisory practice in South Africa. Real South African
> places (Pretoria, Johannesburg, Cape Town, the Winelands, the Highveld) and
> real South Africans of different ages and backgrounds, in smart-casual,
> understated clothing. Light: soft, warm natural daylight from the side (late
> morning or golden hour), gentle shadows, never flash. Palette: warm cream,
> oatmeal, sand and stone neutrals; pale natural oak; deep navy blue as the one
> accent colour (a jacket, a cushion, a folder, a mug); muted olive and
> eucalyptus greens from plants and landscape. No bright saturated colours, no
> purple, no neon. Mood: calm, trustworthy, quietly optimistic and grown-up;
> candid, unposed moments; nobody looks into the lens. Camera: full-frame, 35mm
> or 50mm lens near f/2.8, natural depth of field, subtle fine film grain, true-
> to-life skin tones, slightly muted documentary colour grade. Composition:
> landscape 4:3 frame; the main subject sits in the centre with calm,
> uncluttered space to its left and right, so the picture still works cropped to
> a wider 3:2 or to a square; one clear moment with few elements, so it reads at
> a glance even as a small thumbnail. Strictly no text, letters, numbers, logos,
> brand names, watermarks or signage; any paper or screen is blurred, turned
> away or unreadable. Photorealistic photograph; not an illustration or 3D
> render; no stock-photo clichés (no piggy banks, coin stacks, handshakes,
> lightbulbs, arrows or glowing graphs).

The site's own grade (`.nw-photo` in `src/site/styles/sections.css`) is applied
on top in the browser; do not bake it into the files.
