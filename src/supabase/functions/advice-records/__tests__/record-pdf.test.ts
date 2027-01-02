// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { adviceDocument } from '../../../../shared/advice-records/document.ts';
import {
  sampleContent,
  sampleRecord,
  untouched,
} from '../../../../shared/advice-records/__tests__/sampleRecord.ts';
import { ADVICE_CONTRACTS } from '../../../../shared/advice-records/contracts/index.ts';
import { readPdfPages, readPdfTexts } from '../../../../test/pdfText.ts';
import { renderRecordPdf } from '../record-pdf.ts';

const ON = new Date('2027-01-04T08:00:00Z');
const A4 = { width: 595.28, height: 841.89 };
const draw = (record = sampleRecord({ status: 'final' })) =>
  renderRecordPdf(adviceDocument(record, ON));
const buffer = (bytes: Uint8Array) => new Uint8Array(bytes).buffer;

describe('the PDF of a Record of Advice', () => {
  it('is portrait A4 and prints every part of the record', async () => {
    const { bytes, pages } = draw();
    expect(new TextDecoder('latin1').decode(bytes)).toContain('/MediaBox [0 0 595.27');
    const read = await readPdfPages(buffer(bytes));
    expect(read).toHaveLength(pages);
    const all = read.join(' ');
    for (const words of [
      ...['Record of Advice', 'RoA-0012', '4 January 2027', 'Cedar Example and Maple Example'],
      ...['New Elm Life, Protector', 'R1,312 a month', 'FSP 54606', 'FAIS Ombud'],
      ...['What we did not know', 'Your decision', 'Avery Adviser'],
    ]) {
      expect(all).toContain(words);
    }
    expect(all).not.toMatch(/undefined|\bnull\b|NaN|\[object/);
    read.forEach((page, at) => expect(page).toContain(`${at + 1} of ${pages}`));
  });

  it('keeps every word inside the page margins', async () => {
    for (const page of await readPdfTexts(buffer(draw().bytes))) {
      for (const { text, from, to } of page.filter((item) => item.text.trim())) {
        expect(from, text).toBeGreaterThanOrEqual(50);
        expect(to, text).toBeLessThanOrEqual(A4.width - 50);
      }
    }
  });

  it('gives each person one place to sign and one for the date, on the page with their name', async () => {
    const { bytes, places } = draw();
    expect(places.map(({ role, kind }) => `${role} ${kind}`).sort()).toEqual([
      ...['adviser date', 'adviser signature'],
      ...['client choice', 'client date', 'client signature'],
      ...['second-client date', 'second-client signature'],
    ]);
    const read = await readPdfPages(buffer(bytes));
    for (const { role, page, x, y, width, height } of places) {
      const name = { client: 'Cedar', 'second-client': 'Maple', adviser: 'Avery' }[role];
      expect(read[page - 1]).toContain(name);
      expect(Math.min(x, y, width, height)).toBeGreaterThan(0);
      expect(Math.max(x + width, y + height)).toBeLessThan(100);
    }
  });

  it('leaves room for the client’s choice only where the record leaves it open', async () => {
    const choices = (kind: 'open' | 'accepts') => {
      const content = sampleContent();
      content.decision.kind = kind;
      return draw(sampleRecord({ content })).places.filter((place) => place.kind === 'choice');
    };
    expect(choices('accepts')).toEqual([]);
    const [choice, ...more] = choices('open');
    expect(more).toEqual([]);
    expect(choice.role).toBe('client');
    expect(choice.options).toHaveLength(3);
    expect(choice.x + choice.width).toBeLessThan(100);
  });

  it('marks a draft as a draft on every page, and a finished record on none', async () => {
    const draft = await readPdfPages(buffer(draw(sampleRecord()).bytes));
    for (const page of draft) expect(page).toMatch(/draft/i);
    const final = await readPdfPages(buffer(draw().bytes));
    for (const page of final) expect(page).not.toMatch(/draft/i);
  });

  it('draws long text, other alphabets and a record with nothing in it', async () => {
    const content = sampleContent();
    content.overview.circumstances = 'A long story. '.repeat(900);
    content.topics[0].reasons = ['‘Quotes’, a dash – and š, ž, €', 'x'.repeat(400)];
    const { bytes, pages } = draw(sampleRecord({ content }));
    expect(pages).toBeGreaterThan(10);
    expect((await readPdfPages(buffer(bytes))).join(' ')).toContain('A long story.');
    for (const { id } of ADVICE_CONTRACTS) {
      expect(draw(sampleRecord({ content: untouched([id]) })).pages, id).toBeLessThan(9);
    }
  });

  it('carries a text that is longer than a page on to the next one, wherever it stands', async () => {
    const LINES = 130;
    const tall = (name: string) =>
      Array.from({ length: LINES }, (_, at) => `${name}${at + 1}`).join('\n');
    const content = sampleContent();
    const [topic] = content.topics;
    const [question] = topic.contract.questions;
    content.people[0].facts[0].value = tall('fact');
    topic.answers[question.id] = tall('answer');
    topic.recommendation = tall('advice');
    topic.terms = [{ label: 'Cover', value: tall('term') }];
    topic.reasons = [tall('reason')];
    topic.options = [{ name: 'Keep it', detail: tall('option'), cost: '', outcome: '' }];
    topic.comparison = [{ feature: 'Tax', current: tall('now'), proposed: tall('new') }];
    topic.costs = [{ item: 'Fee', amount: tall('fee') }];
    const pages = await readPdfTexts(
      buffer(draw(sampleRecord({ status: 'final', content })).bytes),
    );
    const names = ['fact', 'answer', 'advice', 'term', 'reason', 'option', 'now', 'new', 'fee'];
    for (const name of names) {
      const drawn = pages.flat().filter(({ text }) => new RegExp(`^${name}\\d+$`).test(text));
      const said = new Set(drawn.map(({ text }) => text));
      expect(said.size, name).toBe(LINES);
      // Above the footer's rule, and below the head of the page.
      expect(Math.min(...drawn.map(({ base }) => base)), name).toBeGreaterThan(45);
      expect(Math.max(...drawn.map(({ base }) => base)), name).toBeLessThan(A4.height - 50);
    }
  });
});
