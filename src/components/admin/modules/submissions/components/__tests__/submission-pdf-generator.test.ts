// @vitest-environment jsdom
import { PDFPage } from 'pdf-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
        cellphone: '0123456789',
        service: 'risk-management',
        productName: 'Risk Management',
        stage: 'full',
        quoteRequestId: 'hidden-reference',
        productDetails: {
          phase: 2,
          vertical: 'hidden-vertical',
          metadata: { test: 'hidden-metadata' },
          health_disclosures: { has_conditions: 'no' },
          personal_details: {
            smoker_status: 'non-smoker',
            marital_status: 'single',
            income_net_monthly: 31234.7,
          },
          risk_needs: {
            life_cover: { selected: true, adviser_assist: false, amount: 1250000 },
            income_protection: { selected: true, adviser_assist: false, amount_per_month: 5500.5 },
            severe_illness: { selected: true, adviser_assist: true, amount: 98765 },
            disability: { selected: false, adviser_assist: false, amount: 78900 },
          },
          family: { policy_id: 'hidden-policy', children: [{ age: 8 }, { dob: '2022-03-04' }] },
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
      'Name Jo / Lee Email jo@example.com Phone 0123456789 Source Client portal',
    );
    expect(text).toContain('Submission ID submission-24');
    // The same words, in the same order, as on the submission's page.
    expect(text).toContain(
      'Product Risk Management Form Full quote ' +
        'COVER Life Cover R1,250,000 Severe Illness Adviser assistance requested ' +
        'Income Protection R5,500.50 /month ' +
        'PERSONAL DETAILS Smoker status Non-smoker Net monthly income R31,234.70 ' +
        'Marital status Single HEALTH Chronic conditions No ' +
        'FAMILY Children 1 Age 8 Children 2 04 Mar 2022',
    );
    expect(text).toContain('INTERNAL NOTES Confirm contact preferences.');
    expect(text).not.toMatch(/hidden-|Disability|78,900|98,765/);
  });

  it('exports every other form as its page shows it, and names a sign-up’s application', async () => {
    const booking = await download(
      {
        consultationId: 'hidden-consultation',
        meetingType: 'video_call',
        preferredDate: '2026-06-02',
        additionalNotes: 'After work, please.',
      },
      { type: 'consultation' },
    );
    expect(booking.text).toContain(
      'Meeting Video call Preferred date 2 Jun 2026 Notes After work, please.',
    );
    expect(booking.text).not.toMatch(/hidden-|INTERNAL NOTES/);
    vi.restoreAllMocks();
    const signUp = await download(
      { applicationNumber: 'APP-7', accountType: 'Personal', applicationStatus: 'draft' },
      { type: 'client_signup' },
    );
    expect(signUp.text).toContain('Application number APP-7 Account type Personal');
    expect(signUp.text).not.toContain('draft');
  });

  it('wraps a label that is wider than its column, beside its answer', async () => {
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    await download({ whatWouldYouLikeUsToLookAtWhenWeMeetNextTime: 'Tax', next: 'Later' });
    const drawn = draw.mock.calls.map(([text, options]) => ({ text, y: options!.y! }));
    const from = drawn.findIndex(({ text }) => text.startsWith('What would'));
    const [first, second, answer, next] = drawn.slice(from);
    expect(`${first.text}|${second.text}`).toMatch(
      /^What would you [a-z ]+\|[a-z ]+ we meet next time$/,
    );
    expect(answer).toEqual({ text: 'Tax', y: first.y });
    expect(next.text).toBe('Next');
    expect(next.y).toBeLessThan(second.y);
  });

  it('uses an anonymous filename and an explicit empty state when only references exist', async () => {
    const { filename, text, pages } = await download(
      { contactFormId: 'hidden-id' },
      { type: 'contact', status: 'new', sourceChannel: 'website_form' },
    );
    expect(pages).toHaveLength(1);
    expect(filename).toBe('Navigate_Wealth_Contact_Unknown_2026-05-15.pdf');
    expect(text).toContain('Contact form — Submission Report');
    expect(text).toContain('Source Website');
    expect(text).toContain('No submission fields recorded.');
    expect(text).not.toContain('hidden-id');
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

  it('prints a message with line breaks, and with letters its font does not have', async () => {
    const { text } = await download({
      message: 'Dear adviser,\r\nPlease call me.\n\n\tRegards \u{1F44B} \u0160imon \u017Div\u0107',
      members: [{ relation: 'Spouse' }],
    });
    expect(text).toContain('Dear adviser, Please call me.');
    expect(text).toContain('Regards \u0160imon \u017Divc');
    expect(text).toContain('Members Relation: Spouse');
  });

  it('carries a long message and long notes on to the next page, and breaks a long word', async () => {
    const lines = (word: string) => Array.from({ length: 90 }, (_, n) => word + n).join('\n');
    const address = 'https://example.test/' + 'a'.repeat(300) + 'end';
    const { pages, text } = await download(
      { message: lines('line'), address },
      { notes: lines('note') },
    );
    expect(pages.length).toBeGreaterThan(4);
    for (const last of ['line89', 'note89']) expect(text).toContain(last);
    expect(text.replace(/\s/g, '')).toContain(address);
  });
});
