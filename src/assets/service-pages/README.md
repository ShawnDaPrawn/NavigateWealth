# Service page photographs

The heroes and product-tab pictures of the eight service pages (Financial
Planning, Risk Management, Medical Aid, Retirement Planning, Investment
Management, Employee Benefits, Tax Planning, Estate Planning) are one series,
generated for Navigate Wealth to a single art direction so the pages read as a
set. They replaced the stock photographs (Figma exports and hot-linked Unsplash
images) in December 2026.

## How they are served

- Each `<name>.jpg` here is a 1440 x 1440 source. Square, because the hero and
  the product panel both crop with `object-fit: cover` at shapes between about
  1:1 and 4:5, and the caption sits over the bottom third.
  On phones a product opens in a pop-up whose picture is 4:3 and keeps the top
  of the photograph, so faces belong in the upper half and nothing that matters
  in the bottom quarter.
- `npm run optimize:images` builds `public/img/optimized/service-<name>-<width>.{avif,webp}`
  for every file here (`photoSeriesTargets` in `scripts/brand/optimize-images.mjs`).
- A page names the key twice: `getOptimizedFallbackUrl('service-<name>')` for the
  `image` / `heroImage` it builds, and the same string as the `imageKey` /
  `heroImageKey` beside it. `src/components/pages/__tests__/servicePageImages.test.ts`
  fails if the two differ, if a key has no file here, if a file here is unused
  or used twice, or if a file is not square and at least 1440 px.
- The alt text in each page describes the picture actually shown. Change it
  when the picture changes.

Four other pages borrow from the series: Individuals, Businesses, Advisers and
Why Us. So do the link previews of the service pages and of About
(`scripts/seo/generate-share-images.mjs`), so redraw a preview after replacing
its photograph. `src/site/__tests__/sitePhotographs.test.ts` fails if a public
page or a preview goes back to a stock photograph.

## Adding or replacing one

1. Generate it with OpenAI's Images API (`gpt-image-2.6-sunburst`, `size`
   `1536x1536`, `quality` `high`). The prompt is one sentence or two of subject,
   then the art direction below, word for word. In the cloud sandbox the proxy
   adds the key; `scripts/newsletter/generate-image.mjs` shows the call.
2. Look at it beside its page's other pictures before using it: same light,
   same palette, a quiet bottom third, and no text, logos or readable screens.
3. Resize to 1440 x 1440, save as a progressive JPEG at quality 84 (under
   1 MB), name it `<page>-<product>.jpg`, and run `npm run optimize:images`.
4. Point the page at `service-<page>-<product>` and update the alt text.

## Art direction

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
> or 50mm lens near f/2.8, natural depth of field, subtle fine film grain,
> true-to-life skin tones, slightly muted documentary colour grade.
> Composition: square frame; the main subject sits in the centre and upper
> two-thirds; the bottom third is quiet and uncluttered (a table top, floor,
> grass or soft shadow) because a caption is overlaid there. Strictly no text,
> letters, numbers, logos, brand names, watermarks or signage; any paper or
> screen is blurred, turned away or unreadable. Photorealistic photograph; not
> an illustration or 3D render; no stock-photo clichés (no piggy banks, coin
> stacks, handshakes, lightbulbs, arrows or glowing graphs).

The site's own grade (`.nw-photo` in `src/site/styles/sections.css`) is applied
on top in the browser; do not bake it into the files.
