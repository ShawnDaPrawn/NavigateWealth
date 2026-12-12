/**
 * Rendering a `SignatureData` to email-safe HTML.
 *
 * One design, left-aligned, in the Navigator look: the firm's wordmark, the
 * name in the serif, a short violet rule, the contact lines with small
 * uppercase labels, the social links as words, then a hairline and the FSP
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
  contactLines,
  socialLinks,
  titleLine,
  toWebUrl,
} from './signatureModel';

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

export function generateSignatureHtml(
  data: SignatureData,
  theme: SignatureTheme,
  { assetOrigin, customLogoAspect }: SignatureHtmlOptions,
): string {
  const p = SIGNATURE_PALETTE[theme];
  const esc = escapeHtml;
  const font = `font-family:${SANS_STACK};`;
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
      `<tr><td style="padding:0 0 18px 0;">${website ? `<a href="${esc(website)}" target="_blank" rel="noopener" style="text-decoration:none;">${img}</a>` : img}</td></tr>`,
    );
  }

  rows.push(
    `<tr><td style="font-family:${SERIF_STACK};font-size:21px;line-height:26px;font-weight:500;color:${p.name};mso-line-height-rule:exactly;">${esc(data.fullName.trim())}</td></tr>`,
  );

  if (title || qualifications) {
    const parts = [
      title ? `<span style="color:${p.title};">${esc(title)}</span>` : '',
      qualifications ? `<span style="color:${p.muted};">${esc(qualifications)}</span>` : '',
    ].filter(Boolean);
    rows.push(
      `<tr><td style="${font}font-size:13px;line-height:19px;padding:3px 0 0 0;">${parts.join(`<span style="color:${p.muted};">&nbsp;&middot;&nbsp;</span>`)}</td></tr>`,
    );
  }

  // The short violet rule under the name, drawn as a filled cell.
  rows.push(
    `<tr><td style="padding:14px 0 14px 0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr><td width="28" height="2" bgcolor="${p.accent}" style="width:28px;height:2px;line-height:2px;font-size:2px;background-color:${p.accent};mso-line-height-rule:exactly;">&nbsp;</td></tr></table></td></tr>`,
  );

  if (contacts.length > 0) {
    const lines = contacts
      .map(
        (c) =>
          `<tr><td width="58" style="${font}width:58px;padding:0 0 4px 0;font-size:10px;line-height:18px;letter-spacing:1px;text-transform:uppercase;color:${p.muted};vertical-align:top;">${esc(c.label)}</td><td style="${font}padding:0 0 4px 0;font-size:13px;line-height:18px;color:${p.value};vertical-align:top;"><a href="${esc(c.href)}" style="color:${p.link};text-decoration:none;">${esc(c.value)}</a></td></tr>`,
      )
      .join('');
    rows.push(
      `<tr><td><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${lines}</table></td></tr>`,
    );
  }

  if (data.address.trim()) {
    rows.push(
      `<tr><td style="${font}padding:6px 0 0 0;font-size:12px;line-height:17px;color:${p.muted};">${esc(data.address.trim())}</td></tr>`,
    );
  }

  if (socials.length > 0) {
    const cells = socials
      .map(
        (s, i) =>
          `<td style="${font}padding:0 ${i === socials.length - 1 ? 0 : 18}px 0 0;font-size:10.5px;line-height:16px;font-weight:600;letter-spacing:1px;text-transform:uppercase;"><a href="${esc(s.href)}" target="_blank" rel="noopener" style="color:${p.accent};text-decoration:none;">${esc(s.label)}</a></td>`,
      )
      .join('');
    rows.push(
      `<tr><td style="padding:14px 0 0 0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr>${cells}</tr></table></td></tr>`,
    );
  }

  const tagline = data.showFspTagline;
  const disclaimer = data.disclaimerText.trim();
  if (tagline || disclaimer) {
    const footer = [
      tagline
        ? `<tr><td style="${font}padding:12px 0 0 0;font-size:10.5px;line-height:16px;letter-spacing:0.3px;color:${p.title};">${esc(FSP_TAGLINE)}</td></tr>`
        : '',
      disclaimer
        ? `<tr><td style="${font}padding:${tagline ? 6 : 12}px 0 0 0;font-size:10px;line-height:15px;color:${p.muted};">${esc(disclaimer)}</td></tr>`
        : '',
    ].join('');
    rows.push(
      `<tr><td style="padding:18px 0 0 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;"><tr><td height="1" bgcolor="${p.rule}" style="height:1px;line-height:1px;font-size:1px;background-color:${p.rule};mso-line-height-rule:exactly;">&nbsp;</td></tr>${footer}</table></td></tr>`,
    );
  }

  const inner = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;">${rows.join('')}</table>`;

  const outerBg = p.background
    ? ` bgcolor="${p.background}" style="border-collapse:collapse;width:100%;max-width:520px;background-color:${p.background};border-radius:8px;"`
    : ` style="border-collapse:collapse;width:100%;max-width:520px;"`;
  const pad = p.background ? 'padding:26px 28px 24px 28px;' : 'padding:0;';

  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" data-signature-theme="${theme}"${outerBg}><tr><td style="${font}${pad}text-align:left;">${inner}</td></tr></table>`;
}
