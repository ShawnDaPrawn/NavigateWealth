/**
 * Rendering a `SignatureData` to email-safe HTML.
 *
 * One design, left-aligned, in the Navigator look and the website's type
 * scale (SIGNATURE_TYPE): the firm's logo, the name as a site heading, the
 * eyebrow's short rule, the contact lines with eyebrow labels, the social
 * links as words, then a hairline and the FSP
 * line and disclaimer. Light sits on the email's own background; dark is an
 * ink panel.
 *
 * Built the way mail clients need it (the same rules as
 * src/shared/email/emailLayout.ts): tables and inline styles only, no CSS
 * classes, no web fonts, no SVG (Gmail and Outlook drop inline SVG, which is
 * why the social links are words), and no cell with `font-size:0`, which
 * Outlook for Windows draws as a solid bar. Every value typed into the form is
 * escaped, so a name with "<" or "&" cannot break the markup.
 */
import {
  type SignatureData,
  type SignatureTheme,
  DEFAULT_LOGO_ASPECT,
  DEFAULT_LOGO_PATH,
  FSP_TAGLINE,
  SANS_STACK,
  SERIF_STACK,
  SIGNATURE_PALETTE,
  SIGNATURE_SPACE,
  SIGNATURE_TYPE,
  type SignatureTextStyle,
  contactLines,
  socialLinks,
  titleLine,
} from './signatureModel';
import { toWebUrl } from '@/shared/formatting/webUrl';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface SignatureHtmlOptions {
  /**
   * Prefixed to the firm's logo path. The live preview passes '' so the logo
   * loads from the admin's own origin; copy and download pass SITE_ORIGIN so
   * the logo still loads in the recipient's mail client.
   */
  assetOrigin: string;
  /**
   * A custom logo's width ÷ height, once it has loaded. Outlook for Windows
   * draws an image at its file size unless it has a width, so the img carries
   * both; the firm's logo uses DEFAULT_LOGO_ASPECT.
   */
  customLogoAspect?: number | null;
}

/** The logo the signature shows: the custom one if set, else the firm's wordmark for the theme. */
export function resolveLogoSrc(
  data: SignatureData,
  theme: SignatureTheme,
  assetOrigin: string,
): string {
  const custom = data.logoUrl.trim();
  if (custom) return custom;
  return `${assetOrigin}${DEFAULT_LOGO_PATH[theme]}`;
}

/** A safe value for an img src: data:image, http(s), or a same-origin path. */
function safeImageSrc(src: string): string {
  if (/^data:image\//i.test(src) || /^https?:\/\//i.test(src) || src.startsWith('/')) return src;
  return '';
}

/** Inline CSS for one of the signature's text styles. */
export function textCss(t: SignatureTextStyle): string {
  return [
    `font-family:${t.serif ? SERIF_STACK : SANS_STACK};`,
    `font-size:${t.size}px;`,
    `line-height:${t.line}px;`,
    `font-weight:${t.weight};`,
    t.tracking ? `letter-spacing:${t.tracking}px;` : '',
    t.uppercase ? 'text-transform:uppercase;' : '',
    'mso-line-height-rule:exactly;',
  ].join('');
}

/** A filled cell used as a rule: Outlook draws neither a border on an empty cell nor a `font-size:0` one. */
function ruleCell(width: string, colour: string): string {
  const w = width === '100%' ? ' width="100%"' : ` width="${width}"`;
  return `<table role="presentation"${w} cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;${width === '100%' ? 'width:100%;' : ''}"><tr><td${w} height="1" bgcolor="${colour}" style="height:1px;line-height:1px;font-size:1px;background-color:${colour};mso-line-height-rule:exactly;">&nbsp;</td></tr></table>`;
}

export function generateSignatureHtml(
  data: SignatureData,
  theme: SignatureTheme,
  { assetOrigin, customLogoAspect }: SignatureHtmlOptions,
): string {
  const p = SIGNATURE_PALETTE[theme];
  const T = SIGNATURE_TYPE;
  const S = SIGNATURE_SPACE;
  const esc = escapeHtml;
  const logoSrc = safeImageSrc(resolveLogoSrc(data, theme, assetOrigin));
  const website = toWebUrl(data.website);
  const { title, qualifications } = titleLine(data);
  const contacts = contactLines(data);
  const socials = socialLinks(data);
  const size = Math.round(data.logoSize);
  const aspect = data.logoUrl.trim() ? customLogoAspect : DEFAULT_LOGO_ASPECT;
  const logoWidth = aspect && Number.isFinite(aspect) ? Math.round(size * aspect) : null;

  const rows: string[] = [];

  if (logoSrc) {
    const widthAttr = logoWidth ? ` width="${logoWidth}"` : '';
    const widthCss = logoWidth ? `${logoWidth}px` : 'auto';
    const img = `<img src="${esc(logoSrc)}" alt="Navigate Wealth"${widthAttr} height="${size}" style="display:block;width:${widthCss};height:${size}px;max-width:100%;border:0;outline:none;text-decoration:none;" />`;
    rows.push(
      `<tr><td style="padding:0 0 ${S.logoBelow}px 0;">${website ? `<a href="${esc(website)}" target="_blank" rel="noopener" style="text-decoration:none;">${img}</a>` : img}</td></tr>`,
    );
  }

  rows.push(
    `<tr><td style="${textCss(T.name)}color:${p.name};">${esc(data.fullName.trim())}</td></tr>`,
  );

  if (title || qualifications) {
    const parts = [
      title ? `<span style="color:${p.title};">${esc(title)}</span>` : '',
      qualifications ? `<span style="color:${p.muted};">${esc(qualifications)}</span>` : '',
    ].filter(Boolean);
    rows.push(
      `<tr><td style="${textCss(T.title)}padding:${S.titleAbove}px 0 0 0;">${parts.join(`<span style="color:${p.muted};">&nbsp;&nbsp;&middot;&nbsp;&nbsp;</span>`)}</td></tr>`,
    );
  }

  // The site's eyebrow rule: 24 × 1 under the name.
  rows.push(
    `<tr><td style="padding:${S.ruleAbove}px 0 ${S.ruleBelow}px 0;">${ruleCell(String(S.ruleWidth), p.muted)}</td></tr>`,
  );

  if (contacts.length > 0) {
    const lines = contacts
      .map(
        (c) =>
          `<tr><td width="${S.labelColumn}" style="${textCss(T.label)}width:${S.labelColumn}px;padding:0;color:${p.muted};vertical-align:top;">${esc(c.label)}</td><td style="${textCss(T.value)}padding:0;color:${p.value};vertical-align:top;"><a href="${esc(c.href)}" style="color:${p.link};text-decoration:none;">${esc(c.value)}</a></td></tr>`,
      )
      .join('');
    rows.push(
      `<tr><td><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${lines}</table></td></tr>`,
    );
  }

  if (data.address.trim()) {
    rows.push(
      `<tr><td style="${textCss(T.address)}padding:${S.addressAbove}px 0 0 0;color:${p.muted};">${esc(data.address.trim())}</td></tr>`,
    );
  }

  if (socials.length > 0) {
    const cells = socials
      .map(
        (s, i) =>
          `<td style="${textCss(T.social)}padding:0 ${i === socials.length - 1 ? 0 : S.socialGap}px 0 0;"><a href="${esc(s.href)}" target="_blank" rel="noopener" style="color:${p.accent};text-decoration:none;">${esc(s.label)}</a></td>`,
      )
      .join('');
    rows.push(
      `<tr><td style="padding:${S.socialAbove}px 0 0 0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr>${cells}</tr></table></td></tr>`,
    );
  }

  const tagline = data.showFspTagline;
  const disclaimer = data.disclaimerText.trim();
  if (tagline || disclaimer) {
    const footer = [
      tagline
        ? `<tr><td style="${textCss(T.tagline)}padding:${S.taglineAbove}px 0 0 0;color:${p.title};">${esc(FSP_TAGLINE)}</td></tr>`
        : '',
      disclaimer
        ? `<tr><td style="${textCss(T.disclaimer)}padding:${tagline ? S.disclaimerAbove : S.taglineAbove}px 0 0 0;color:${p.muted};">${esc(disclaimer)}</td></tr>`
        : '',
    ].join('');
    rows.push(
      `<tr><td style="padding:${S.footerAbove}px 0 0 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;"><tr><td>${ruleCell('100%', p.rule)}</td></tr>${footer}</table></td></tr>`,
    );
  }

  const inner = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;">${rows.join('')}</table>`;

  const maxWidth = S.maxContent + S.darkPad.x * 2;
  const outerBg = p.background
    ? ` bgcolor="${p.background}" style="border-collapse:collapse;width:100%;max-width:${maxWidth}px;background-color:${p.background};border-radius:8px;"`
    : ` style="border-collapse:collapse;width:100%;max-width:${maxWidth}px;"`;
  const pad = p.background
    ? `padding:${S.darkPad.top}px ${S.darkPad.x}px ${S.darkPad.bottom}px ${S.darkPad.x}px;`
    : 'padding:0;';

  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" data-signature-theme="${theme}"${outerBg}><tr><td style="font-family:${SANS_STACK};${pad}text-align:left;">${inner}</td></tr></table>`;
}
