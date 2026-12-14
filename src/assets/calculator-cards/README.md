# Calculator photographs

One photograph per public calculator (`/calculators` and `/calculators/:id`).
Each is shown on the calculator's card and, from 960 px wide, beside the
heading of its page. They are one series with the service cards
(`../service-cards/`), generated for Navigate Wealth to the same art direction
and landscape frame. They were added in December 2026.

## How they are served

- Each `<id>.jpg` here is a 1440 x 1080 source, named by the calculator's id
  in `src/shared/calculators/public-calculators.json`. The card crops it to
  16:9 and the hero shows it at 4:3, both with `object-fit: cover`.
- `npm run optimize:images` builds `public/img/optimized/calc-<id>-<width>.{avif,webp}`
  (`photoSeriesTargets` in `scripts/brand/optimize-images.mjs`).
- `src/site/sections/calculatorPhotos.ts` turns an id into its key.
  `src/site/__tests__/calculatorPhotos.test.ts` fails if a public calculator
  has no source here or no variants, if a source is not 4:3 and at least
  1440 px wide, or if a source here belongs to no public calculator.
- Both places show the photograph as decorative (`alt=""`): the card and the
  heading say what the calculator is. Phones never load the hero copy
  (`hiddenBelow`), since the figures come first there.

## Adding one

Publishing a calculator needs its photograph in the same change.

1. Generate it with OpenAI's Images API (`gpt-image-2.6-sunburst`, `size`
   `1536x1152`, `quality` `high`). The prompt is one or two sentences of
   subject, a real moment the calculator is about, then the art direction in
   `../service-cards/README.md`, word for word. In the cloud sandbox the
   proxy adds the key.
2. Look at it beside the others before using it: same light, same palette,
   one clear subject in the centre, and no text, logos or readable screens.
3. Resize it to 1440 x 1080, save it as a progressive JPEG at quality 84
   (under 1 MB) named `<id>.jpg`, and run `npm run optimize:images`.

## The subjects

| Calculator     | The moment                                                                 |
| -------------- | -------------------------------------------------------------------------- |
| retirement     | A couple in their sixties walking a vineyard lane in the Winelands         |
| bond-repayment | A young couple with morning coffee on the steps of their Pretoria house    |
| income-tax     | A woman at an oak table in a Johannesburg flat, reading a page turned away |
