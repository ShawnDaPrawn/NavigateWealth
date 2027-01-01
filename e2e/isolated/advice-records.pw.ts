/** A Record of Advice from the client to the signed PDF, on a small phone and a large screen. */
import { jsPDF } from 'jspdf';
import {
  sampleContent,
  sampleRecord,
  untouched,
} from '../../src/shared/advice-records/__tests__/sampleRecord';
import type { SignaturePlace, Signing } from '../../src/shared/advice-records/signing';
import { ADVICE_CONTRACTS } from '../../src/shared/advice-records/contracts';
import type { AdviceRecord } from '../../src/shared/advice-records/record';
import { test, expect, signInAsAdmin } from './fixture';
import { APP } from './origins';

const pdf = () => {
  const doc = new jsPDF();
  doc.text('Record of Advice', 20, 20);
  return Buffer.from(doc.output('arraybuffer'));
};
const people = ['Cedar', 'Maple'].map((first_name) => ({
  ...{ user_id: first_name.toLowerCase(), first_name, last_name: 'Example' },
  email: `${first_name.toLowerCase()}@example.invalid`,
}));

const ENVELOPE = '5d0f5c52-7d0c-4f0e-9a51-6f0f4f4c9f10';
const at = { page: 1, x: 10, y: 50, width: 40, height: 5 };
const places: SignaturePlace[] = [
  { ...at, role: 'client', kind: 'choice', options: ['I accept the advice', 'I do not'] },
  ...(['client', 'adviser'] as const).flatMap((role) => [
    { ...at, role, kind: 'signature' as const },
    { ...at, role, kind: 'date' as const },
  ]),
];

test('a record is started, answered, finished and signed', async ({ page, service, isMobile }) => {
  const headers = { 'access-control-allow-origin': APP };
  let record: AdviceRecord = sampleRecord({ status: 'draft', content: untouched(['gap-cover']) });
  const sent: string[] = [];
  let signing: Signing | null = null;
  let invited: { signers: { email: string }[]; fields: { type: string }[] } | undefined;
  const shown = () => ({
    ...{ record, files: [], filed: record.status === 'final', signing },
    places: record.status === 'final' ? places : [],
    versions: [
      ...[{ id: record.id, version: 1, status: record.status, finalisedAt: record.finalisedAt }],
    ],
  });

  await page.context().route('**/functions/v1/make-server-91ed8379/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*91ed8379/, '');
    const answers: Record<string, unknown> = {
      '/personnel/permissions/me': { data: { isSuperAdmin: true, modules: {} } },
      '/personnel/list': { data: [] },
      '/ai-intelligence/search-clients': { clients: people, totalCount: 2 },
      '/esign/envelopes/upload': { envelope: { id: ENVELOPE } },
      [`/esign/envelopes/${ENVELOPE}/invites`]: { success: true },
    };
    if (path.endsWith('/invites') && route.request().method() === 'POST') {
      invited = route.request().postDataJSON();
      const people = record.content.people.map(({ name }) => name);
      const waiting = (name: string) => ({ name, state: 'waiting' as const, at: null });
      signing = {
        ...{ envelopeId: ENVELOPE, state: 'waiting', decision: '' },
        people: [...people, record.content.adviser.name].map(waiting),
      };
    }
    if (route.request().method() === 'OPTIONS' || !(path in answers)) return route.fallback();
    return route.fulfill({ json: answers[path], headers });
  });
  await page.context().route('**/functions/v1/advice-records**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^.*\/advice-records/, '');
    const call = `${request.method()} ${path.replace(record.id, '{id}')}`;
    const reply = (json: unknown) => route.fulfill({ json, headers });
    if (request.method() === 'OPTIONS') return route.fallback();
    if (request.method() !== 'GET') sent.push(call);
    switch (call) {
      case 'GET ':
        return reply({ items: [], more: false });
      case 'GET /contracts':
        return reply({ contracts: ADVICE_CONTRACTS });
      case 'GET /{id}/pdf':
        return route.fulfill({ body: pdf(), contentType: 'application/pdf', headers });
      case 'PUT /{id}': {
        const content = request.postDataJSON().content;
        record = { ...record, content, revision: record.revision + 1 };
        return reply({ revision: record.revision, updatedAt: record.updatedAt });
      }
      case 'POST /{id}/write': {
        const content = untouched(['gap-cover']);
        content.overview = sampleContent().overview;
        content.topics[0].recommendation = 'We recommend the made-up gap cover.';
        record = { ...record, content, revision: record.revision + 1 };
        return reply({ ...shown(), failed: [] });
      }
      case 'POST /{id}/finish':
        record = { ...record, status: 'final', finalisedAt: '2027-01-04T08:00:00Z' };
        return reply(shown());
      case 'POST /{id}/envelope':
        signing = { ...request.postDataJSON(), state: null, people: [], decision: '' };
        return reply(shown());
      case 'POST ':
      case 'GET /{id}':
        return reply(shown());
      default:
        return route.fulfill({ status: 404, json: { error: call }, headers });
    }
  });
  const fits = async (what: string) =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      what,
    ).toBeLessThanOrEqual(0);

  await signInAsAdmin(page, service);
  await page.setViewportSize({ width: isMobile ? 360 : 1440, height: 800 });
  await page.goto('/admin?module=advice-engine&tab=records');
  await page.getByRole('button', { name: 'New record' }).first().click();

  await page.getByLabel('Client', { exact: true }).click();
  await page.keyboard.type('Cedar');
  await page.getByRole('button', { name: /Cedar Example/ }).click();
  await page.getByRole('button', { name: /^Gap cover/ }).click();
  await page.getByLabel('Your notes').click();
  await page.keyboard.type('Wants gap cover for the family');
  await fits('the new record');
  await page.getByRole('button', { name: 'Write the record' }).click();

  await expect(page.getByText('We recommend the made-up gap cover.')).toBeVisible();
  await fits('the record');
  const question = record.content.topics[0].contract.questions[0].ask;
  await page.getByLabel(question).first().click();
  await page.keyboard.type('The top plan of a made-up scheme');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Gap cover/ }).click();
  await fits('an open topic');

  // Open points are named, and never stop it.
  await page.getByRole('button', { name: 'Finish' }).click();
  const sure = page.getByRole('alertdialog');
  await expect(sure).toContainText('still open');
  await sure.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByText('Finished', { exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: /, page 1 of 1$/ })).toBeVisible();
  await fits('the finished record');
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download PDF' }).click(),
  ]);
  expect(file.suggestedFilename()).toBe('RoA-0012 Cedar Example.pdf');

  expect(sent.slice(0, 2)).toEqual(['POST ', 'POST /{id}/write']);
  expect(sent.at(-1)).toBe('POST /{id}/finish');

  // Sent for signature with the places it was drawn with, and then signed.
  await page.getByRole('button', { name: 'Send for signature' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Adviser$/).fill('avery@example.invalid');
  await fits('who signs');
  await dialog.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Out for signature', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open in E-Signature' })).toBeVisible();
  await fits('a record that is out for signature');
  expect(sent.at(-1)).toBe('POST /{id}/envelope');
  expect(invited?.signers.map(({ email }) => email)).toEqual([
    ...['cedar@example.invalid', 'avery@example.invalid'],
  ]);
  expect(invited?.fields.map(({ type }) => type)).toEqual([
    ...['radio', 'signature', 'auto_date', 'signature', 'auto_date'],
  ]);

  signing = {
    ...{ envelopeId: ENVELOPE, state: 'signed', decision: 'I accept the advice' },
    people: signing!.people.map((one) => ({ ...one, state: 'signed', at: '2027-01-05T08:00:00Z' })),
  };
  await page.reload();
  await expect(page.getByText('“I accept the advice”')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download signed copy' })).toBeVisible();
  await fits('a signed record');
  expect(JSON.stringify(record.content)).toContain('The top plan of a made-up scheme');
  expect(service.blockedWrites).toEqual([]);
});
