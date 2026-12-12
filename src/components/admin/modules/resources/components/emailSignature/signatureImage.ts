/**
 * The signature as a PNG image, for mail apps and phones where pasting HTML is
 * awkward, and for anyone who wants a picture of it.
 *
 * Drawn on a canvas rather than screenshotted from the DOM: it needs no new
 * dependency, it is the same in every browser, and nothing in the page can
 * leak into it. The layout mirrors `signatureHtml.ts` measure for measure —
 * same sizes, spacing and colours — so the image and the HTML are one design.
 *
 * Two steps. `layoutSignatureImage` turns the data into a list of drawing
 * operations using a text-measuring function it is handed, so it can be tested
 * without a canvas. `renderSignaturePng` measures with a real canvas, loads the
 * logo, draws the operations at 2x and returns the PNG.
 *
 * An image cannot carry links, so the contact lines in it are text only.
 */
import {
  type SignatureData,
  type SignatureTheme,
  FSP_TAGLINE,
  SIGNATURE_PALETTE,
  SIGNATURE_SPACE,
  SIGNATURE_TYPE,
  type SignatureTextStyle,
  contactLines,
  socialLinks,
  titleLine,
} from './signatureModel';

export const IMAGE_SANS =
  "'Inter Variable', Inter, system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
export const IMAGE_SERIF = "'Newsreader Variable', Newsreader, Georgia, 'Times New Roman', serif";

export interface TextStyle {
  font: string;
  /** Extra space between letters, in px. */
  tracking?: number;
  uppercase?: boolean;
}

export type MeasureText = (text: string, style: TextStyle) => number;

export type DrawOp =
  | { kind: 'rect'; x: number; y: number; w: number; h: number; colour: string; radius?: number }
  | { kind: 'image'; x: number; y: number; w: number; h: number }
  | {
      kind: 'text';
      text: string;
      x: number;
      /** The vertical middle of the line. */
      y: number;
      colour: string;
      style: TextStyle;
    };

export interface SignatureImageLayout {
  width: number;
  height: number;
  ops: DrawOp[];
}

const font = (size: number, weight = 400, family = IMAGE_SANS) => `${weight} ${size}px ${family}`;

/** A canvas style from the shared type table. */
function styleOf(t: SignatureTextStyle): TextStyle {
  return {
    font: font(t.size, t.weight, t.serif ? IMAGE_SERIF : IMAGE_SANS),
    tracking: t.tracking,
    uppercase: t.uppercase,
  };
}

/** Greedy word wrap. A single word wider than the line is left whole. */
export function wrapText(
  text: string,
  maxWidth: number,
  style: TextStyle,
  measure: MeasureText,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && measure(candidate, style) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function layoutSignatureImage(
  data: SignatureData,
  theme: SignatureTheme,
  measure: MeasureText,
  logo: { aspect: number } | null,
): SignatureImageLayout {
  const p = SIGNATURE_PALETTE[theme];
  const T = SIGNATURE_TYPE;
  const S = SIGNATURE_SPACE;
  // The light image gets a white ground of its own, so it reads the same pasted
  // anywhere; the dark one is the ink panel the HTML draws.
  const padX = theme === 'dark' ? S.darkPad.x : 24;
  const padTop = theme === 'dark' ? S.darkPad.top : 24;
  const padBottom = theme === 'dark' ? S.darkPad.bottom : 24;

  const { title, qualifications } = titleLine(data);
  const contacts = contactLines(data);
  const socials = socialLinks(data);
  const address = data.address.trim();
  const disclaimer = data.disclaimerText.trim();
  const tagline = data.showFspTagline;

  const nameStyle = styleOf(T.name);
  const titleStyle = styleOf(T.title);
  const labelStyle = styleOf(T.label);
  const valueStyle = styleOf(T.value);
  const addressStyle = styleOf(T.address);
  const socialStyle = styleOf(T.social);
  const taglineStyle = styleOf(T.tagline);
  const disclaimerStyle = styleOf(T.disclaimer);
  const separator = '  \u00B7  ';

  // ── How wide the content is ────────────────────────────────────────────────
  const logoH = Math.round(data.logoSize);
  const logoW = logo ? Math.round(logoH * logo.aspect) : 0;
  const titleParts = [title, qualifications].filter(Boolean);
  const socialWidths = socials.map((s) => measure(s.label, socialStyle));
  const natural = Math.max(
    logoW,
    measure(data.fullName.trim(), nameStyle),
    titleParts.length ? measure(titleParts.join(separator), titleStyle) : 0,
    ...contacts.map((c) => S.labelColumn + measure(c.value, valueStyle)),
    socialWidths.reduce((sum, w) => sum + w, 0) + Math.max(0, socials.length - 1) * S.socialGap,
    tagline ? measure(FSP_TAGLINE, taglineStyle) : 0,
  );
  const wraps = Boolean(address || disclaimer);
  const contentW = Math.ceil(wraps ? Math.max(natural, S.maxContent) : natural);

  // ── Top to bottom ──────────────────────────────────────────────────────────
  const ops: DrawOp[] = [];
  const x = padX;
  let y = padTop;
  const textLine = (
    text: string,
    tx: number,
    lineHeight: number,
    colour: string,
    style: TextStyle,
  ) => ops.push({ kind: 'text', text, x: tx, y: y + lineHeight / 2, colour, style });

  if (logo) {
    ops.push({ kind: 'image', x, y, w: logoW, h: logoH });
    y += logoH + S.logoBelow;
  }

  textLine(data.fullName.trim(), x, T.name.line, p.name, nameStyle);
  y += T.name.line;

  if (titleParts.length) {
    y += S.titleAbove;
    let tx = x;
    if (title) {
      textLine(title, tx, T.title.line, p.title, titleStyle);
      tx += measure(title, titleStyle);
    }
    if (title && qualifications) {
      textLine(separator, tx, T.title.line, p.muted, titleStyle);
      tx += measure(separator, titleStyle);
    }
    if (qualifications) textLine(qualifications, tx, T.title.line, p.muted, titleStyle);
    y += T.title.line;
  }

  y += S.ruleAbove;
  ops.push({ kind: 'rect', x, y, w: S.ruleWidth, h: 1, colour: p.muted });
  y += 1 + S.ruleBelow;

  for (const c of contacts) {
    textLine(c.label, x, T.label.line, p.muted, labelStyle);
    textLine(c.value, x + S.labelColumn, T.value.line, p.value, valueStyle);
    y += T.value.line;
  }

  if (address) {
    y += S.addressAbove;
    for (const line of wrapText(address, contentW, addressStyle, measure)) {
      textLine(line, x, T.address.line, p.muted, addressStyle);
      y += T.address.line;
    }
  }

  if (socials.length) {
    y += S.socialAbove;
    let sx = x;
    socials.forEach((s, i) => {
      textLine(s.label, sx, T.social.line, p.accent, socialStyle);
      sx += socialWidths[i] + S.socialGap;
    });
    y += T.social.line;
  }

  if (tagline || disclaimer) {
    y += S.footerAbove;
    ops.push({ kind: 'rect', x, y, w: contentW, h: 1, colour: p.rule });
    y += 1;
    if (tagline) {
      y += S.taglineAbove;
      textLine(FSP_TAGLINE, x, T.tagline.line, p.title, taglineStyle);
      y += T.tagline.line;
    }
    if (disclaimer) {
      y += tagline ? S.disclaimerAbove : S.taglineAbove;
      for (const line of wrapText(disclaimer, contentW, disclaimerStyle, measure)) {
        textLine(line, x, T.disclaimer.line, p.muted, disclaimerStyle);
        y += T.disclaimer.line;
      }
    }
  }

  const width = Math.ceil(contentW + padX * 2);
  const height = Math.ceil(y + padBottom);
  const background = p.background ?? '#ffffff';
  ops.unshift({
    kind: 'rect',
    x: 0,
    y: 0,
    w: width,
    h: height,
    colour: background,
    radius: theme === 'dark' ? 8 : 0,
  });

  return { width, height, ops };
}

// ── Drawing ──────────────────────────────────────────────────────────────────

type Ctx = CanvasRenderingContext2D;

/** Canvas letter-spacing is recent (Safari 17); without it, tracking is added per character. */
function canTrack(ctx: Ctx): boolean {
  return typeof (ctx as { letterSpacing?: unknown }).letterSpacing === 'string';
}

function applyStyle(ctx: Ctx, style: TextStyle) {
  ctx.font = style.font;
  if (canTrack(ctx)) ctx.letterSpacing = `${style.tracking ?? 0}px`;
}

function shown(text: string, style: TextStyle) {
  return style.uppercase ? text.toUpperCase() : text;
}

/**
 * Measures as drawn. Where the browser has no canvas letter-spacing, tracking
 * is added per character, and `drawText` places the characters the same way.
 */
function measureWith(ctx: Ctx): MeasureText {
  return (text, style) => {
    applyStyle(ctx, style);
    const t = shown(text, style);
    const base = ctx.measureText(t).width;
    if (canTrack(ctx) || !style.tracking) return base;
    return base + style.tracking * t.length;
  };
}

function drawText(ctx: Ctx, op: Extract<DrawOp, { kind: 'text' }>) {
  applyStyle(ctx, op.style);
  ctx.fillStyle = op.colour;
  ctx.textBaseline = 'middle';
  const t = shown(op.text, op.style);
  if (canTrack(ctx) || !op.style.tracking) {
    ctx.fillText(t, op.x, op.y);
    return;
  }
  let cx = op.x;
  for (const ch of t) {
    ctx.fillText(ch, cx, op.y);
    cx += ctx.measureText(ch).width + op.style.tracking;
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // A hosted logo must allow cross-origin reads, or the canvas cannot be
    // exported. Same-origin paths and data: URLs need nothing.
    if (/^https?:\/\//i.test(src)) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The logo could not be loaded for the image.'));
    img.src = src;
  });
}

async function fontsReady() {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    await Promise.all([
      document.fonts.load(font(24, 500, IMAGE_SERIF)),
      document.fonts.load(font(14)),
      document.fonts.load(font(13, 600)),
    ]);
  } catch {
    // Fall back to whatever face the browser has; the layout still measures it.
  }
}

/**
 * Draws the signature and returns it as a PNG. `logoSrc` must be loadable by
 * the admin itself: a same-origin path, a data: URL, or a host that allows
 * cross-origin reads.
 */
export async function renderSignaturePng(
  data: SignatureData,
  theme: SignatureTheme,
  logoSrc: string,
  scale = 2,
): Promise<Blob> {
  await fontsReady();
  const logo = logoSrc ? await loadImage(logoSrc) : null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d') as Ctx | null;
  if (!ctx) throw new Error('This browser cannot draw images.');

  const layout = layoutSignatureImage(
    data,
    theme,
    measureWith(ctx),
    logo && logo.naturalHeight ? { aspect: logo.naturalWidth / logo.naturalHeight } : null,
  );

  canvas.width = Math.ceil(layout.width * scale);
  canvas.height = Math.ceil(layout.height * scale);
  ctx.scale(scale, scale);
  ctx.imageSmoothingQuality = 'high';

  for (const op of layout.ops) {
    if (op.kind === 'rect') {
      ctx.fillStyle = op.colour;
      if (op.radius) {
        ctx.beginPath();
        ctx.roundRect(op.x, op.y, op.w, op.h, op.radius);
        ctx.fill();
      } else {
        ctx.fillRect(op.x, op.y, op.w, op.h);
      }
    } else if (op.kind === 'image') {
      if (logo) ctx.drawImage(logo, op.x, op.y, op.w, op.h);
    } else {
      drawText(ctx, op);
    }
  }

  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('The image could not be created.'))),
        'image/png',
      );
    } catch {
      // A cross-origin logo without CORS headers taints the canvas.
      reject(new Error('The logo’s host does not allow it to be drawn into an image.'));
    }
  });
}
