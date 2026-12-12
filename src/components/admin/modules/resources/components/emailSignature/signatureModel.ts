/**
 * What an email signature is made of: the fields, the two themes, and the
 * defaults.
 *
 * There is one signature design, drawn in the website's Navigator look (ink,
 * paper and one violet accent), set left-aligned, in a light or a dark theme.
 * The four templates and free colour pickers it replaced let every adviser
 * send a differently coloured firm (December 2026), so colour is no longer a
 * field: it comes from the theme.
 *
 * No React here — the shape of a signature is data, and the saved-format
 * feature stores a subset of it in localStorage.
 */
import { COMPANY } from '@/config/companyFacts';
import { BRAND_LOGO } from '@/shared/brand/brandLogo';

export type SignatureTheme = 'light' | 'dark';

export interface SignatureData {
  fullName: string;
  jobTitle: string;
  qualifications: string;
  email: string;
  phone: string;
  mobile: string;
  website: string;
  address: string;
  linkedinUrl: string;
  instagramUrl: string;
  xUrl: string;
  disclaimerText: string;
  /** A custom logo: a data: URL from an upload, or a hosted image URL. Empty uses the firm's logo. */
  logoUrl: string;
  /** Logo height in pixels. */
  logoSize: number;
  showFspTagline: boolean;
}

/** Fields that define a reusable branding format (excludes personal details). */
export const FORMAT_FIELD_KEYS = [
  'website',
  'address',
  'phone',
  'linkedinUrl',
  'instagramUrl',
  'xUrl',
  'disclaimerText',
  'logoUrl',
  'logoSize',
  'showFspTagline',
] as const satisfies readonly (keyof SignatureData)[];

/**
 * A saved branding preset — the theme and the format fields, not personal
 * details. Formats saved before December 2026 carry a `template` and colour
 * fields instead of a theme; loading one ignores what no longer exists.
 */
export interface SavedFormat {
  id: string;
  name: string;
  createdAt: string;
  theme?: SignatureTheme;
  /** Pre-December 2026 formats only. */
  template?: string;
  fields: Partial<Record<string, unknown>>;
}

export const FORMAT_STORAGE_KEY = 'navigate_wealth_signature_formats';

/**
 * Logo height in pixels. The brand pack (True North, December 2026) sets a
 * minimum display width of 160px for the horizontal logo: 20px high.
 */
export const LOGO_SIZE = { min: 20, max: 40, step: 2, default: 24 } as const;

/** The production site. Exported HTML points its logo here, never at the admin's own origin. */
export const SITE_ORIGIN = 'https://www.navigatewealth.co';

/**
 * The firm's logo: the horizontal compass-and-wordmark lockup from the True
 * North brand pack (December 2026), navy on light and white on dark, the
 * violet pointer in both. Cropped to the artwork and exported at 120px high
 * (3x the largest size offered). Served from `public/`, so the path is stable
 * for mail clients that fetch it long after the email is sent.
 */
export const DEFAULT_LOGO_PATH: Record<SignatureTheme, string> = {
  light: '/brand-assets/email-signature/navigate-wealth-logo-light.png',
  dark: '/brand-assets/email-signature/navigate-wealth-logo-dark.png',
};

/**
 * The logo files' width ÷ height, so the image can be sized before it loads.
 * They are the True North logo at 120px high (npm run brand:assets).
 */
export const DEFAULT_LOGO_ASPECT = BRAND_LOGO.aspect;

export const DEFAULT_DATA: SignatureData = {
  fullName: '',
  jobTitle: '',
  qualifications: '',
  email: '',
  phone: COMPANY.phone.display,
  mobile: '',
  website: 'www.navigatewealth.co',
  address: COMPANY.addressOneLine,
  linkedinUrl: 'https://www.linkedin.com/company/navigatewealth/',
  instagramUrl: 'https://www.instagram.com/navigate_wealth',
  xUrl: 'https://x.com/Navigate_ZA',
  disclaimerText:
    'This email and any attachments are confidential and intended solely for the addressee. If you are not the intended recipient, please notify the sender immediately and delete this email. Navigate Wealth is an authorised financial services provider (FSP No. 54606).',
  logoUrl: '',
  logoSize: LOGO_SIZE.default,
  showFspTagline: true,
};

export const FSP_TAGLINE = 'Proudly South African · Fiercely Independent · FSP 54606';

/**
 * The two palettes, from the Navigator tokens (src/styles/globals.css) and the
 * platform email layout (src/shared/email/emailLayout.ts). Written out as hex
 * because the signature leaves the app: a mail client cannot read a CSS
 * variable.
 */
export const SIGNATURE_PALETTE: Record<
  SignatureTheme,
  {
    /** The signature's own background; null sits on the email's background. */
    background: string | null;
    name: string;
    title: string;
    muted: string;
    value: string;
    link: string;
    accent: string;
    rule: string;
  }
> = {
  light: {
    background: null,
    name: '#0d1626',
    title: '#3d4556',
    muted: '#5e6676',
    value: '#2f3747',
    link: '#0d1626',
    accent: '#6d28d9',
    rule: '#e2ddd3',
  },
  dark: {
    background: '#0d1626',
    name: '#f6f4ef',
    title: '#c5cad3',
    muted: '#9aa3b2',
    value: '#e7e9ee',
    link: '#f6f4ef',
    /** Violet lifted for ink: #6d28d9 on ink is under 3:1. */
    accent: '#a78bfa',
    rule: '#263044',
  },
};

/**
 * Font stacks. No web font is loaded into an email (a font CDN would learn of
 * every open), so recipients see Georgia and their system sans unless they have
 * Inter or Newsreader installed; the admin preview has the variable faces.
 */
export const SANS_STACK =
  "'Inter','Inter Variable',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
export const SERIF_STACK = "'Newsreader','Newsreader Variable',Georgia,'Times New Roman',serif";

export interface SignatureTextStyle {
  serif?: boolean;
  /** px */
  size: number;
  /** px */
  line: number;
  weight: 400 | 500 | 600;
  /** Letter-spacing in px. */
  tracking?: number;
  uppercase?: boolean;
}

/**
 * The signature's type, taken from the public website's Navigator scale
 * (src/site/styles/navigator.css) so the two read as one:
 * - name: a site heading — Newsreader 500, -0.012em, 24px at 1.2;
 * - labels: the site's eyebrow — Inter 600, 11.5px, 0.14em, uppercase;
 * - title, contact lines: site body — Inter 14px at 1.55;
 * - social links: the site's text links — Inter 600 in violet;
 * - FSP line and disclaimer: the footer's copy (13px) and disclosure (12px at 1.75).
 * The HTML and the PNG both read this table, so they cannot drift apart.
 */
export const SIGNATURE_TYPE = {
  name: { serif: true, size: 24, line: 29, weight: 500, tracking: -0.29 },
  title: { size: 14, line: 22, weight: 400 },
  label: { size: 11.5, line: 22, weight: 600, tracking: 1.61, uppercase: true },
  value: { size: 14, line: 22, weight: 400 },
  address: { size: 13, line: 20, weight: 400 },
  social: { size: 13, line: 20, weight: 600 },
  tagline: { size: 13, line: 20, weight: 400 },
  disclaimer: { size: 12, line: 21, weight: 400 },
} as const satisfies Record<string, SignatureTextStyle>;

/** Vertical rhythm and the label column, shared by the HTML and the PNG. */
export const SIGNATURE_SPACE = {
  logoBelow: 20,
  titleAbove: 4,
  ruleAbove: 16,
  ruleBelow: 16,
  /** The eyebrow's short rule: 24 × 1. */
  ruleWidth: 24,
  labelColumn: 76,
  addressAbove: 8,
  socialAbove: 16,
  socialGap: 20,
  footerAbove: 22,
  taglineAbove: 14,
  disclaimerAbove: 6,
  /** The widest the content runs (520px less the dark panel's padding). */
  maxContent: 464,
  darkPad: { x: 28, top: 28, bottom: 26 },
} as const;

/** Keeps only the fields a format may set, so an old format's colours and template never come back. */
export function pickFormatFields(fields: SavedFormat['fields']): Partial<SignatureData> {
  const picked: Partial<SignatureData> = {};
  for (const key of FORMAT_FIELD_KEYS) {
    const value = fields[key];
    if (value === undefined) continue;
    if (key === 'logoSize') {
      if (typeof value === 'number' && Number.isFinite(value)) {
        picked.logoSize = Math.min(LOGO_SIZE.max, Math.max(LOGO_SIZE.min, value));
      }
    } else if (key === 'showFspTagline') {
      if (typeof value === 'boolean') picked.showFspTagline = value;
    } else if (typeof value === 'string') {
      picked[key] = value;
    }
  }
  return picked;
}

/** A contact line: what the signature labels it, the text shown, and where it links. */
export interface ContactLine {
  label: string;
  value: string;
  href: string;
}

/** Turns "www.x.co" or "x.co/a" into an https URL; refuses anything that is not http(s). */
export function toWebUrl(raw: string): string {
  const value = raw.trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return '';
  return `https://${value}`;
}

/** The address a website is shown as: no scheme, no trailing slash. */
export function displayWebsite(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/$/, '');
}

/** The contact lines a signature shows, in order, skipping empty ones. */
export function contactLines(data: SignatureData): ContactLine[] {
  const tel = (n: string) => `tel:${n.replace(/[^\d+]/g, '')}`;
  const lines: ContactLine[] = [];
  if (data.phone.trim())
    lines.push({ label: 'Office', value: data.phone.trim(), href: tel(data.phone) });
  if (data.mobile.trim())
    lines.push({ label: 'Mobile', value: data.mobile.trim(), href: tel(data.mobile) });
  if (data.email.trim())
    lines.push({ label: 'Email', value: data.email.trim(), href: `mailto:${data.email.trim()}` });
  const web = toWebUrl(data.website);
  if (web) lines.push({ label: 'Web', value: displayWebsite(data.website), href: web });
  return lines;
}

/** The social links a signature shows, skipping empty or unsafe ones. */
export function socialLinks(data: SignatureData): { label: string; href: string }[] {
  return [
    { label: 'LinkedIn', href: toWebUrl(data.linkedinUrl) },
    { label: 'Instagram', href: toWebUrl(data.instagramUrl) },
    { label: 'X', href: toWebUrl(data.xUrl) },
  ].filter((l) => l.href);
}

/** The line under the name: the job title, then the qualifications. */
export function titleLine(data: SignatureData): { title: string; qualifications: string } {
  return { title: data.jobTitle.trim(), qualifications: data.qualifications.trim() };
}

/** A file name for downloads: "email-signature-zora-mkhize-dark". */
export function signatureFileStem(data: SignatureData, theme: SignatureTheme): string {
  const slug = data.fullName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `email-signature-${slug || 'navigate-wealth'}-${theme}`;
}
