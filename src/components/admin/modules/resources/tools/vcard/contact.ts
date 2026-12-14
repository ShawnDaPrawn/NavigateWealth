import { z } from 'zod';
import { COMPANY } from '@/config/companyFacts';
import { SITE_ORIGIN } from '@/utils/siteOrigin';

export type CardKind = 'staff' | 'business';

export interface Contact {
  firstName: string;
  lastName: string;
  title: string;
  email: string;
  mobile: string;
  phone: string;
  website: string;
  includeAddress: boolean;
}

export function initialContact(kind: CardKind): Contact {
  return {
    firstName: '',
    lastName: '',
    title: '',
    email: kind === 'business' ? COMPANY.email : '',
    mobile: '',
    phone: COMPANY.phone.display,
    website: SITE_ORIGIN,
    includeAddress: false,
  };
}

function phoneNumber(input: string): string {
  const digits = input
    .trim()
    .replace(/[ ().-]/g, '')
    .replace(/^00/, '+');
  if (/^0[1-9]\d{8}$/.test(digits)) return '+27' + digits.slice(1);
  if (/^\+?27/.test(digits)) {
    const local = digits.replace(/^\+?270?/, '');
    return /^[1-9]\d{8}$/.test(local) ? '+27' + local : '';
  }
  return /^\+[1-9]\d{7,14}$/.test(digits) ? digits : '';
}

function publicWebsite(input: string): string {
  if (!input || /[\\\s\p{Cc}]/u.test(input)) return '';
  try {
    const url = new URL(/^https:\/\//i.test(input) ? input : 'https://' + input);
    if (url.username || url.password || !z.hostname().safeParse(url.hostname).success) return '';
    if (!url.hostname.includes('.') || !/[a-z]$/i.test(url.hostname)) return '';
    return url.href === url.origin + '/' ? url.origin : url.href;
  } catch {
    return '';
  }
}

const plainLine = (value: string) => value.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim();
const escapeText = (value: string) => value.replace(/[\\,;]/g, '\\$&');

const utf8 = new TextEncoder();

// vCard folding counts bytes, including the leading space on each continuation.
function fold(line: string): string {
  let result = '';
  let bytes = 0;
  for (const character of line) {
    const size = utf8.encode(character).length;
    if (bytes + size > 75) {
      result += '\r\n ';
      bytes = 1;
    }
    result += character;
    bytes += size;
  }
  return result;
}

export function buildCard(kind: CardKind, contact: Contact) {
  const staff = kind === 'staff';
  const first = staff ? plainLine(contact.firstName) : '';
  const last = staff ? plainLine(contact.lastName) : '';
  const title = staff ? plainLine(contact.title) : '';
  const company = COMPANY.tradingName;
  const name = staff ? [first, last].filter(Boolean).join(' ') : company;
  const mobile = phoneNumber(contact.mobile);
  const phone = phoneNumber(contact.phone);
  const email = contact.email.trim();
  const website = publicWebsite(contact.website.trim());

  const errors: Partial<Record<keyof Contact, string>> = {};
  if (!name) errors.firstName = 'Enter a first name or surname.';
  if (!email && !contact.phone.trim() && !contact.mobile.trim()) {
    errors.email = 'Add an email address or phone number.';
  }
  if (email && !z.email().safeParse(email).success) errors.email = 'Enter a valid email address.';
  const numberError = `Use a local number or include the country code, e.g. ${COMPANY.phone.display}.`;
  if (contact.phone.trim() && !phone) errors.phone = numberError;
  if (contact.mobile.trim() && !mobile) errors.mobile = numberError;
  if (contact.website.trim() && !website)
    errors.website = 'Enter a domain or an HTTPS web address.';

  // Bound the file name even if each character needs four UTF-8 bytes.
  const slug = Array.from(name.toLowerCase())
    .slice(0, 56)
    .join('')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
  const filename = (slug || 'contact') + '.vcf';
  if (Object.keys(errors).length) return { errors, name, filename, text: '', vcf: '' };

  const { street, park, city, region, postalCode } = COMPANY.address;
  const address = [street + ', ' + park, city, region, postalCode, 'South Africa'];
  const text = [
    name,
    title,
    staff && company,
    mobile && 'Mobile: ' + mobile,
    phone && 'Office: ' + phone,
    email,
    website,
    contact.includeAddress && address.join(', '),
  ]
    .filter(Boolean)
    .join('\n');

  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'FN:' + escapeText(name),
    'N:' + escapeText(staff ? last : company) + ';' + escapeText(first) + ';;;',
    'ORG:' + escapeText(company),
    !staff && 'X-ABShowAs:COMPANY',
    title && 'TITLE:' + escapeText(title),
    mobile && 'TEL;TYPE=CELL:' + mobile,
    phone && 'TEL;TYPE=WORK:' + phone,
    email && 'EMAIL;TYPE=INTERNET,WORK:' + email,
    website && 'URL:' + website,
    contact.includeAddress && 'ADR;TYPE=WORK:;;' + address.map(escapeText).join(';'),
    'END:VCARD',
  ];
  const vcf =
    lines
      .filter((line): line is string => Boolean(line))
      .map(fold)
      .join('\r\n') + '\r\n';
  return { name, errors, filename, text, vcf };
}
