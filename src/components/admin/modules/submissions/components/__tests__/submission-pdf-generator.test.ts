import { afterEach, describe, expect, it, vi } from 'vitest';
import { PDFPage } from 'pdf-lib';
import { readPdfPages } from '@/test/pdfText';
import type { Submission } from '../../types';
import { downloadSubmissionAsPdf } from '../submission-pdf-generator';

const timestamp = '2026-05-15T10:00:00Z';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// Capture the browser download and inspect the bytes written by pdf-lib.
async function download(payload: Submission['payload'], details: Partial<Submission> = {}) {
  vi.setSystemTime(new Date(timestamp));
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:submission-report');
  const revokeObjectURL = vi.fn();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = createObjectURL;
      static revokeObjectURL = revokeObjectURL;
    },
  );
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

  await downloadSubmissionAsPdf({
    id: 'submission-24',
    type: 'quote',
    status: 'pending',
    sourceChannel: 'client_portal',
    submittedAt: timestamp,
    updatedAt: timestamp,
    payload,
    ...details,
  });

  expect(createObjectURL).toHaveBeenCalledOnce();
  const blob = createObjectURL.mock.calls[0][0];
  expect(blob.type).toBe('application/pdf');
  expect(click).toHaveBeenCalledOnce();
  const anchor = click.mock.contexts[0] as HTMLAnchorElement;
  expect(anchor.href).toBe('blob:submission-report');
  expect(anchor.isConnected).toBe(false);
  expect(revokeObjectURL).toHaveBeenCalledWith(anchor.href);
  expect(click).toHaveBeenCalledBefore(revokeObjectURL);
  const pages = await readPdfPages(await blob.arrayBuffer());
  return { pages, text: pages.join(' '), filename: anchor.download };
}

describe('submission PDF download', () => {
  it('exports a client quote with chosen benefits, contact fields and internal notes', async () => {
    const { text, filename } = await download(
      {
        phone: '0123456789',
        productName: 'Life insurance',
        stage: 'full',
        productDetails: {
          phase: 2,
          vertical: 'hidden-vertical',
          metadata: { test: 'hidden-metadata' },
          quoteRequestId: 'hidden-reference',
          family: {
            policy_id: 'hidden-policy',
            dependent_ids: ['hidden-dependent'],
            children: [{ age: 8 }, { dob: '2022-03-04T12:00:00' }],
            preferences: ['Phone', 'Email'],
            hasPartner: false,
            employed: true,
            salary: 31234.7,
            emptyList: [],
            blankField: '',
          },
          benefits: {
            lifeCover: { selected: true, adviser_assist: false, amount: 1250000 },
            incomeProtection: { selected: true, adviser_assist: false, amount_per_month: 5500.5 },
            disability: { selected: true, adviser_assist: true, amount: 98765 },
            criticalIllness: { selected: true, adviser_assist: false },
            unselectedCover: { selected: false, adviser_assist: false, amount: 78900 },
          },
        },
      },
      {
        submitterName: 'Jo / Lee',
        submitterEmail: 'jo@example.com',
        notes: 'Confirm contact preferences.',
      },
    );
    expect(filename).toBe('Navigate_Wealth_Quote_Jo___Lee_2026-05-15.pdf');
    expect(text).toContain('Status: Pending');
    expect(text).toContain(
      'Name Jo / Lee Email jo@example.com Phone 0123456789 Source Client Portal',
    );
    expect(text).toContain('Submission ID submission-24');
    expect(text).toContain('Service Life insurance Stage Full Quote Request');
    expect(text).toContain('FAMILY Children Child 1: Age 8, Child 2: 04 Mar 2022');
    expect(text).toContain('Preferences Phone, Email Has Partner No Employed Yes Salary R31,235');
    expect(text).toContain('BENEFITS Life Cover R1,250,000');
    expect(text).toContain('Income Protection R5,501 /month');
    expect(text).toContain('Disability Adviser assistance requested');
    expect(text).toContain('Critical Illness Amount not specified');
    expect(text).toContain('INTERNAL NOTES Confirm contact preferences.');
    expect(text).not.toMatch(/hidden-|Unselected Cover|78,900|98,765|Empty List|Blank Field/);
  });

  it('keeps legacy fields grouped and displays empty, boolean and monthly values', async () => {
    const { text } = await download({
      parentSubmissionId: 'hidden-parent',
      consultationId: 'hidden-consultation',
      details: {
        smoker: false,
        employed: true,
        referral: null,
        hobbies: [],
        products: ['Retirement', 'Investment'],
        children: [{ dob: '2018-05-12T12:00:00' }, { age: 6 }],
      },
      insurance: {
        income: { selected: true, adviser_assist: false, amount_per_month: 8200 },
        debt: { selected: true, adviser_assist: false, amount: 50000 },
        life: { selected: true, adviser_assist: true },
        accident: { selected: true, adviser_assist: false },
        other: { selected: false, adviser_assist: false },
      },
    });
    expect(text).toContain('DETAILS Smoker No Employed Yes Referral — Hobbies —');
    expect(text).toContain('Products Retirement, Investment');
    expect(text).toContain('Children Child 1: 12 May 2018, Child 2: Age 6');
    expect(text).toContain('INSURANCE Income R8,200 /month Debt R50,000');
    expect(text).toContain('Life Adviser assistance requested Accident Amount not specified');
    expect(text).not.toMatch(/hidden-|Other|INTERNAL NOTES/);
  });

  it('uses an anonymous filename and an explicit empty state when only references exist', async () => {
    const { filename, text, pages } = await download(
      { contactFormId: 'hidden-id' },
      { type: 'contact', status: 'new', sourceChannel: 'website_form' },
    );
    expect(pages).toHaveLength(1);
    expect(filename).toBe('Navigate_Wealth_Contact_Unknown_2026-05-15.pdf');
    expect(text).toContain('Contact enquiry — Submission Report');
    expect(text).toContain('Source Website Form');
    expect(text).toContain('No submission fields recorded.');
    expect(text).not.toContain('hidden-id');
  });

  it('preserves Unicode, distinct lines and unsupported code points in the downloaded text', async () => {
    const { text } = await download(
      { message: 'Please call.\r\nSecond line.' },
      {
        submitterName: 'Milan Dvořák',
        notes: 'Policy review ✓\nContact Ḽḓ.\t🚙 Call back.',
      },
    );
    expect(text).toContain('Name Milan Dvořák');
    expect(text).toContain('Message Please call. Second line.');
    expect(text).toContain('INTERNAL NOTES Policy review ✓ Contact Ḽḓ. [U+1F699] Call back.');
  });

  it('flows a long message, a URL and multiline notes across printable pages without clipping', async () => {
    const drawn = vi.spyOn(PDFPage.prototype, 'drawText');
    const message =
      'PLEASE CHECK THE AMOUNT. '.repeat(180) + 'Final instruction: schedule a follow-up.';
    const notes = Array.from({ length: 110 }, (_, i) => `Note-${i}`);
    const { text, pages } = await download(
      { message, url: 'https://example.test/' + 'w'.repeat(700) },
      {
        type: 'contact',
        notes: notes.join('\n'),
      },
    );
    expect(pages.length).toBeGreaterThan(3);
    expect(text.match(/\b(?:PLEASE|CHECK|THE|AMOUNT\.)/g)?.join(' ')).toBe(
      'PLEASE CHECK THE AMOUNT. '.repeat(180).trim(),
    );
    expect(text.match(/schedule a follow-up\./g)).toHaveLength(1);
    expect(text.match(/Note-\d+/g)).toEqual(notes);
    expect(text.replace(/\s/g, '')).toContain('w'.repeat(700));
    const rows = drawn.mock.calls.filter(([line]) => /PLEASE|follow-up|www|Note-/.test(line));
    expect(rows.length).toBeGreaterThan(160);
    for (const [line, style] of rows) {
      expect(style!.y).toBeGreaterThan(85);
      expect(style!.x! + style!.font!.widthOfTextAtSize(line, style!.size!)).toBeLessThan(545);
    }
  });

  it('keeps Unicode text on the right page even when a single field spans pages', async () => {
    const notes = Array.from({ length: 101 }, (_, i) => `✓ Review-${i}`);
    const { pages, text } = await download({}, { notes: notes.join('\n') });
    expect(pages.length).toBeGreaterThan(2);
    expect(text.match(/✓ Review-\d+/g)).toEqual(notes);
    pages.forEach((page, i) => expect(page).toContain(`Page ${i + 1} of ${pages.length}`));
  });

  it('wraps long responses and numbers every page without losing or duplicating rows', async () => {
    const responses = Array.from({ length: 50 }, (_, i) => [`question_${i}`, `Answer-${i}`]);
    const note =
      'Please arrange a review of my current retirement contributions before confirming the proposed changes.';
    const { text, pages } = await download({ ...Object.fromEntries(responses), message: note });
    expect(pages.length).toBeGreaterThan(1);
    pages.forEach((page, i) => {
      expect(page).toContain('Quote request — Submission Report');
      expect(page).toContain(`Page ${i + 1} of ${pages.length}`);
    });
    expect(text.match(/Answer-\d+/g)).toEqual(responses.map(([, value]) => value));
    expect(text).toContain(note);
    expect(pages.at(-1)).toContain(
      'Action Required: Please respond to this enquiry within 24 hours.',
    );
  });
});
