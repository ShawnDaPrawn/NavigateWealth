/**
 * Where the words go on a finished picture.
 *
 * The image model draws pictures without any text, because it misspells. The
 * headline, the line under it and the logo are set over the picture here, in
 * the practice's own typefaces, so they are always right and can be edited.
 *
 * Pure: it is handed a function that measures text, so it is tested without a
 * canvas. `drawPicture.ts` paints what this returns.
 */
import { IMAGE_SANS, IMAGE_SERIF, wrapText, type MeasureText } from '@/shared/brand/canvasText';

export interface PictureWords {
  headline: string;
  support: string;
  logo: boolean;
  at: 'top' | 'bottom';
}

export const NO_WORDS: PictureWords = { headline: '', support: '', logo: false, at: 'bottom' };

/** Whether anything is set over the picture at all. */
export const hasWords = (words: PictureWords) =>
  words.logo || words.headline.trim() !== '' || words.support.trim() !== '';

interface TextBlock {
  lines: string[];
  font: string;
  lineHeight: number;
  /** The top of the first line. */
  y: number;
}

export interface PictureLayout {
  x: number;
  headline: TextBlock | null;
  support: TextBlock | null;
  logo: { y: number; width: number; height: number } | null;
  /** The dark fade behind the words: from `clear` (nothing) to `edge` (darkest). */
  shade: { clear: number; text: number; edge: number };
}

const headlineFont = (size: number) => `500 ${size}px ${IMAGE_SERIF}`;
const supportFont = (size: number) => `400 ${size}px ${IMAGE_SANS}`;

/**
 * The same number of lines, as equal in length as the words allow, so that no
 * headline ends with one word by itself.
 */
function balanced(lines: string[], maxWidth: number, font: string, measure: MeasureText): string[] {
  if (lines.length < 2) return lines;
  const text = lines.join(' ');
  let best = lines;
  for (let width = maxWidth * 0.97; width > maxWidth * 0.45; width -= maxWidth * 0.03) {
    const narrower = wrapText(text, width, { font }, measure);
    const fits = narrower.every((line) => measure(line, { font }) <= width);
    if (narrower.length > lines.length || !fits) break;
    best = narrower;
  }
  return best;
}

export function layoutPicture(
  { width, height }: { width: number; height: number },
  words: PictureWords,
  measure: MeasureText,
  logoAspect: number,
): PictureLayout {
  const unit = Math.min(width, height);
  const landscape = width > height;
  const margin = Math.round(unit * 0.075);
  // A story is covered by the app's own controls at the top and the bottom.
  const edge = height / width > 1.6 ? Math.round(height * 0.13) : margin;
  const textWidth = landscape ? Math.round(width * 0.66) : width - margin * 2;

  // The headline is as large as fits: fewer lines on a low, wide picture.
  const maxLines = landscape ? 2 : 4;
  let size = Math.round(unit * 0.1);
  let lines: string[] = [];
  for (const smallest = Math.round(unit * 0.05); ; size = Math.round(size * 0.93)) {
    const style = { font: headlineFont(size) };
    lines = wrapText(words.headline, textWidth, style, measure);
    const fits =
      lines.length <= maxLines && lines.every((line) => measure(line, style) <= textWidth);
    if (fits || size <= smallest) break;
  }

  lines = balanced(lines, textWidth, headlineFont(size), measure);

  const supportSize = Math.round(unit * 0.037);
  const supportLines = balanced(
    wrapText(words.support, textWidth, { font: supportFont(supportSize) }, measure),
    textWidth,
    supportFont(supportSize),
    measure,
  );
  const logoHeight = Math.round(unit * 0.042);

  const blocks: Array<{ height: number; place: (y: number) => void }> = [];
  const layout: PictureLayout = {
    x: margin,
    headline: null,
    support: null,
    logo: null,
    shade: { clear: 0, text: 0, edge: 0 },
  };
  if (lines.length > 0) {
    const lineHeight = Math.round(size * 1.12);
    blocks.push({
      height: lineHeight * lines.length,
      place: (y) => (layout.headline = { lines, font: headlineFont(size), lineHeight, y }),
    });
  }
  if (supportLines.length > 0) {
    const lineHeight = Math.round(supportSize * 1.42);
    blocks.push({
      height: lineHeight * supportLines.length,
      place: (y) =>
        (layout.support = {
          lines: supportLines,
          font: supportFont(supportSize),
          lineHeight,
          y,
        }),
    });
  }
  if (words.logo) {
    blocks.push({
      height: logoHeight,
      place: (y) =>
        (layout.logo = { y, width: Math.round(logoHeight * logoAspect), height: logoHeight }),
    });
  }

  const gap = Math.round(unit * 0.036);
  const total = blocks.reduce((sum, b) => sum + b.height, 0) + gap * Math.max(0, blocks.length - 1);
  const top = words.at === 'top' ? edge : height - edge - total;
  let y = top;
  for (const block of blocks) {
    block.place(y);
    y += block.height + gap;
  }

  const fade = Math.round(unit * 0.28);
  layout.shade =
    words.at === 'top'
      ? { clear: Math.min(height, top + total + fade), text: top + total, edge: 0 }
      : { clear: Math.max(0, top - fade), text: top, edge: height };
  return layout;
}
