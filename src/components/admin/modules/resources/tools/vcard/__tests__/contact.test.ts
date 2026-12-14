import { describe, expect, it } from 'vitest';
import { COMPANY } from '@/config/companyFacts';
import { SITE_ORIGIN } from '@/utils/siteOrigin';
import { buildCard, initialContact } from '../contact';

const person = {
  ...initialContact('staff'),
  firstName: 'Léa',
  lastName: 'van der Merwe',
  title: 'Planner',
  mobile: '082 123 4567',
  email: 'lea+team@example.org',
};

describe('vCard export', () => {
  it('formats a named staff card and excludes unselected details', () => {
    const { vcf, filename, text } = buildCard('staff', person);
    expect(vcf).toBe(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Léa van der Merwe',
        'N:van der Merwe;Léa;;;',
        'ORG:' + COMPANY.tradingName,
        'TITLE:Planner',
        'TEL;TYPE=CELL:+27821234567',
        'TEL;TYPE=WORK:' + COMPANY.phone.tel.slice(4),
        'EMAIL;TYPE=INTERNET,WORK:lea+team@example.org',
        'URL:' + SITE_ORIGIN,
        'END:VCARD',
        '',
      ].join('\r\n'),
    );
    expect(text).toContain('Léa van der Merwe\nPlanner');
    expect(text).not.toContain(COMPANY.address.city);
    expect(filename).toBe('léa-van-der-merwe.vcf');
  });

  it('shares the firm without hidden staff fields and includes the selected office', () => {
    const contact = {
      ...initialContact('business'),
      firstName: person.firstName,
      lastName: person.lastName,
      title: person.title,
      includeAddress: true,
    };
    const { vcf, text } = buildCard('business', contact);
    expect(vcf).toContain('FN:' + COMPANY.tradingName);
    expect(vcf).toContain('X-ABShowAs:COMPANY');
    expect(vcf).toContain(COMPANY.email);
    expect(vcf.replaceAll('\r\n ', '')).toContain(';Pretoria;Gauteng;0157;South Africa');
    expect(text).toContain(COMPANY.address.park);
    expect(vcf + text).not.toMatch(/Léa|Merwe|Planner/);
  });

  it('escapes structured fields, prevents injected properties and folds on UTF-8 boundaries', () => {
    const title = '🏢'.repeat(50);
    const { vcf } = buildCard('staff', { ...person, lastName: 'A;B,C\\D\r\nTEL:123', title });
    expect(vcf).toContain('N:A\\;B\\,C\\\\D TEL:123;Léa;;;');
    expect(vcf).not.toContain('\r\nTEL:123');
    expect(vcf.replaceAll('\r\n ', '')).toContain('TITLE:' + title);
    for (const line of vcf.split('\r\n')) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
  });

  it('recognises international and South African numbers and bare web domains', () => {
    const { vcf } = buildCard('staff', {
      ...person,
      mobile: '+27 (0)82 123 4567',
      phone: '0044 20 1234 5678',
      website: 'example.org/team',
    });
    expect(vcf).toContain('TEL;TYPE=CELL:+27821234567');
    expect(vcf).toContain('TEL;TYPE=WORK:+442012345678');
    expect(vcf).toContain('URL:https://example.org/team');
  });

  it('allows a single name and shares only the chosen contact method', () => {
    const { vcf } = buildCard('staff', {
      ...initialContact('staff'),
      lastName: 'Ndlovu',
      email: person.email,
      phone: '',
      website: '',
    });
    expect(vcf).toContain('FN:Ndlovu');
    expect(vcf).toContain(person.email);
    expect(vcf).not.toMatch(/TEL;|URL:|TITLE:|ADR;/);
  });

  it.each([
    { firstName: '', lastName: '' },
    { phone: '', mobile: '', email: '' },
    { mobile: '082123456' },
    { phone: '+271234' },
    { email: 'a@b.com\nTEL:123' },
    { website: 'javascript:alert(1)' },
    { website: 'https://user:secret@example.com/' },
    { website: 'http://example.org' },
  ])('prevents exports for invalid inputs %o', (fields) => {
    const { vcf, text, errors } = buildCard('staff', { ...person, ...fields });
    expect(errors).not.toEqual({});
    expect(vcf + text).toBe('');
  });
});
