// @vitest-environment jsdom
/** The application PDF holds every section of the review page. */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { readPdfPages } from '@/test/pdfText';
import type { Application } from '../../types';
import {
  applicationPdfFileName,
  applicationPdfSections,
  downloadApplicationAsPdf,
} from '../application-pdf';

const app = {
  id: 'app-1',
  user_id: 'u-1',
  status: 'approved',
  created_at: '2026-07-09T09:00:00Z',
  updated_at: '2026-07-09T09:10:00Z',
  submitted_at: '2026-07-09T09:01:00Z',
  application_number: 'APP-2026-0190',
  origin: 'admin_import',
  review_notes: 'Called client to confirm spouse details.',
  application_data: {
    title: 'Mrs',
    firstName: 'Nadia',
    lastName: 'Hendricks',
    dateOfBirth: '1980-03-25',
    gender: 'Female',
    nationality: 'South Africa',
    idType: 'sa_id',
    idNumber: '8003255000082',
    emailAddress: 'nadia.h@example.com',
    cellphoneNumber: '',
    residentialAddressLine1: '1 Main Rd',
    residentialCity: 'Cape Town',
    residentialProvince: 'Western Cape',
    residentialCountry: 'South Africa',
    employmentStatus: 'self_employed',
    accountReasons: ['retirement_planning', 'investments'],
    financialGoals: 'Retire at 60',
    externalProviders: ['Old Mutual'],
    customProviders: ['Sanlam'],
    termsAccepted: true,
    popiaConsent: true,
    disclosureAcknowledged: true,
  },
} as unknown as Application;

describe('applicationPdfSections', () => {
  it('covers every review section and the review notes', () => {
    const titles = applicationPdfSections(app).map((s) => s.title);
    expect(titles).toEqual([
      'Application',
      'Personal information',
      'Identification',
      'Marital status',
      'Contact information',
      'Residential address',
      'Employment',
      'Financial overview',
      'Services & interests',
      'External providers (FSPs)',
      'External financial products',
      'Consent & agreements',
      'Review notes',
    ]);
  });

  it('fills values, hides most of the ID number and marks gaps', () => {
    const sections = Object.fromEntries(
      applicationPdfSections(app).map((s) => [s.title, Object.fromEntries(s.rows)]),
    );
    expect(sections['Personal information']['Full name']).toBe('Mrs Nadia Hendricks');
    expect(sections['Identification']['ID / passport number']).toBe('800325••••82');
    expect(sections['Contact information']['Cellphone']).toBe('Not provided');
    expect(sections['Application']['Status']).toBe('Approved');
    expect(sections['Application']['Origin']).toBe('Import');
    expect(sections['External providers (FSPs)']['Providers']).toBe('Old Mutual, Sanlam');
    expect(sections['Consent & agreements']['POPIA consent']).toBe('Accepted');
    expect(sections['Services & interests']['Services requested']).toBe(
      'Retirement planning, Investments',
    );
  });

  it('prints an answer in words, whichever way it is stored', () => {
    const data = {
      ...app.application_data,
      gender: 'female',
      maritalStatus: 'married',
      maritalRegime: 'out_community_accrual',
      preferredContactMethod: 'phone',
      residentialProvince: 'western-cape',
      employmentStatus: 'contract',
    };
    const rows = Object.fromEntries(
      applicationPdfSections({ ...app, application_data: data }).flatMap((s) => s.rows),
    );
    expect(rows).toMatchObject({
      Gender: 'Female',
      'Marital status': 'Married',
      'Marital regime': 'Out of Community of Property (with accrual)',
      'Preferred contact': 'Phone',
      Province: 'Western Cape',
      'Employment status': 'Contract Worker',
    });
  });

  it('names the file after the application number', () => {
    expect(applicationPdfFileName(app)).toBe('Navigate_Wealth_Application_APP-2026-0190.pdf');
  });
});

vi.mock('@/shared/brand/loadBrandLogo', () => ({ loadBrandLogoPng: async () => null }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('downloads a paginated review with masked identity, consent decisions and only actual products', async () => {
  const create = vi.fn((_blob: Blob) => 'blob:review');
  const revoke = vi.fn();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = revoke;
    },
  );
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await downloadApplicationAsPdf({
    ...app,
    application_number: 'APP 4/6',
    reviewed_at: '2026-07-12T09:00:00Z',
    application_data: {
      ...app.application_data,
      existingProducts: ['None of the above', 'Annuity'],
      popiaConsent: false,
      communicationConsent: true,
      financialGoals:
        'Long term savings '.repeat(32) + 'and education.\nRetire at 60\nGrowth ≥ inflation',
    },
  });
  expect(create).toHaveBeenCalledOnce();
  expect(click).toHaveBeenCalledOnce();
  const anchor = click.mock.contexts[0] as HTMLAnchorElement;
  expect(anchor.href).toBe('blob:review');
  expect(anchor.download).toBe('Navigate_Wealth_Application_APP_4_6.pdf');
  expect(anchor.isConnected).toBe(false);
  expect(revoke).toHaveBeenCalledWith('blob:review');
  expect(click).toHaveBeenCalledBefore(revoke);
  const blob = create.mock.calls[0][0];
  expect(blob.type).toBe('application/pdf');
  const pages = await readPdfPages(await blob.arrayBuffer());
  expect(pages.length).toBeGreaterThan(1);
  pages.forEach((page, index) => {
    expect(page).toContain('Client application');
    expect(page).toContain('Page ' + (index + 1) + ' of ' + pages.length);
  });
  const text = pages.join(' ');
  expect(text).toContain('800325••••82');
  expect(text).not.toContain(app.application_data.idNumber);
  expect(text).toContain('POPIA consent Not accepted');
  expect(text).toContain('Marketing consent Yes');
  expect(text).toContain('Products Annuity');
  expect(text).not.toContain('None of the above');
  expect(text).toContain('and education. Retire at 60 Growth >= inflation');
  expect(text).toContain(app.review_notes);
});
