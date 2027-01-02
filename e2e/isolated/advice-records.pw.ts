/** A Record of Advice from the client to the finished PDF, on a small phone and a large screen. */
import { jsPDF } from 'jspdf';
import {
  sampleContent,
  sampleRecord,
  untouched,
} from '../../src/shared/advice-records/__tests__/sampleRecord';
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

test('a record is started, answered and finished', async ({ page, service, isMobile }) => {
  const headers = { 'access-control-allow-origin': APP };
  let record: AdviceRecord = sampleRecord({ status: 'draft', content: untouched(['gap-cover']) });
  const sent: string[] = [];
  const shown = () => ({
    ...{ record, files: [], filed: record.status === 'final' },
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
    };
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
  expect(JSON.stringify(record.content)).toContain('The top plan of a made-up scheme');
  expect(service.blockedWrites).toEqual([]);
});
