/**
 * Paints a picture with its words onto a canvas, at the size it is published in.
 */
import { BRAND_LOGO, brandAssetUrl } from '@/shared/brand/brandLogo';
import { IMAGE_SANS, IMAGE_SERIF, type MeasureText } from '@/shared/brand/canvasText';
import { layoutPicture, type PictureWords } from './pictureLayout';

/** The site's ink (`--nw-ink`), which a canvas cannot read from the stylesheet. */
const INK = '13, 22, 38';

/** Both typefaces, loaded: a canvas does not wait for a font, it draws in another. */
export async function picturesFontsReady(): Promise<void> {
  try {
    await Promise.all([
      document.fonts?.load(`500 80px ${IMAGE_SERIF}`),
      document.fonts?.load(`400 30px ${IMAGE_SANS}`),
    ]);
  } catch {
    // The browser's own serif is used then; the layout measures whatever it is.
  }
}

/** The white logo, or null when it cannot be loaded. */
export function loadWhiteLogo(): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = brandAssetUrl(BRAND_LOGO.png.dark);
  });
}

export function drawPicture(
  canvas: HTMLCanvasElement,
  picture: ImageBitmap,
  size: { width: number; height: number },
  words: PictureWords,
  logo: HTMLImageElement | null,
): void {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot draw pictures.');
  canvas.width = size.width;
  canvas.height = size.height;
  context.imageSmoothingQuality = 'high';
  // Earlier pictures can have another shape: fill the frame, never stretch.
  const scale = Math.max(size.width / picture.width, size.height / picture.height);
  const width = picture.width * scale;
  const height = picture.height * scale;
  context.drawImage(picture, (size.width - width) / 2, (size.height - height) / 2, width, height);

  const measure: MeasureText = (text, style) => {
    context.font = style.font;
    return context.measureText(text).width;
  };
  const layout = layoutPicture(size, words, measure, BRAND_LOGO.aspect);

  const { clear, text, edge } = layout.shade;
  const shade = context.createLinearGradient(0, clear, 0, edge);
  const textAt = (text - clear) / (edge - clear);
  shade.addColorStop(0, `rgba(${INK}, 0)`);
  shade.addColorStop(textAt / 2, `rgba(${INK}, 0.22)`);
  shade.addColorStop(textAt, `rgba(${INK}, 0.58)`);
  shade.addColorStop(1, `rgba(${INK}, 0.84)`);
  context.fillStyle = shade;
  context.fillRect(0, Math.min(clear, edge), size.width, Math.abs(edge - clear));

  context.textBaseline = 'middle';
  for (const [block, colour] of [
    [layout.headline, '#ffffff'],
    [layout.support, 'rgba(255, 255, 255, 0.9)'],
  ] as const) {
    if (!block) continue;
    context.font = block.font;
    context.fillStyle = colour;
    block.lines.forEach((line, i) =>
      context.fillText(line, layout.x, block.y + block.lineHeight * (i + 0.5)),
    );
  }
  if (layout.logo && logo) {
    context.drawImage(logo, layout.x, layout.logo.y, layout.logo.width, layout.logo.height);
  }
}
