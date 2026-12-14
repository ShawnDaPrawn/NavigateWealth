import { BRAND_COLOURS, BRAND_LOGO } from '@/shared/brand/brandLogo';

async function load(src: string) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

/** A portrait image for the phone's photo library. Snapshot the code before
 * awaiting artwork so edits cannot pair a previous name with a new code. */
export async function cardImage(svg: SVGSVGElement, name: string, title: string): Promise<Blob> {
  const source = new XMLSerializer().serializeToString(svg);
  const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }));
  try {
    const [code, logo] = await Promise.all([load(url), load(BRAND_LOGO.png.dark)]);
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 1600;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.fillStyle = BRAND_COLOURS.ink;
    ctx.fillRect(0, 0, 1200, 1600);
    ctx.drawImage(logo, 300, 85, 600, 600 / BRAND_LOGO.aspect);
    ctx.textAlign = 'center';
    ctx.fillStyle = BRAND_COLOURS.paper;
    ctx.font = '600 70px "Inter Variable", sans-serif';
    if (name) ctx.fillText(name, 600, title ? 290 : 325, 1060);
    ctx.font = '400 44px "Inter Variable", sans-serif';
    if (title) ctx.fillText(title, 600, name ? 363 : 310, 1060);
    ctx.drawImage(code, 88, 420);
    ctx.fillText('Scan to save contact', 600, 1538);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Image unavailable'))),
        'image/png',
      );
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
