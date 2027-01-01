import { describe, expect, it } from 'vitest';
import { adviceDocument, COMPARISON, type DocumentBlock } from '../document';
import { recordGaps } from '../gaps';
import { DOES_NOT_APPLY, emptyTopic, recordReference, topicsFor } from '../record';
import { LIMITS_NONE, LIMITS_OPEN, NOT_CONFIRMED, NOT_OBTAINED } from '../standing';
import { contractById, person, sampleContent, sampleRecord, untouched } from './sampleRecord';

const ON = new Date('2027-01-04T08:00:00Z');
const section = (title: string, record = sampleRecord()) => {
  const found = adviceDocument(record, ON).sections.find((part) => part.title === title);
  if (!found) throw new Error(`No section ${title}`);
  return found;
};
const block = <K extends DocumentBlock['kind']>(blocks: DocumentBlock[], kind: K) =>
  blocks.filter((item): item is Extract<DocumentBlock, { kind: K }> => item.kind === kind);

describe('the gaps', () => {
  it('lists every open question, and closes one as soon as it is answered', () => {
    const content = untouched(['gap-cover']);
    const open = recordGaps(content).filter(({ kind }) => kind === 'question');
    const { questions } = contractById('gap-cover');
    expect(open.map(({ field }) => field)).toEqual(questions.map(({ id }) => id));

    content.topics[0].answers[questions[0].id] = 'Discovery Classic Comprehensive';
    content.topics[0].answers[questions[1].id] = '   ';
    expect(
      recordGaps(content)
        .filter(({ kind }) => kind === 'question')
        .map(({ field }) => field),
    ).toEqual(questions.slice(1).map(({ id }) => id));
  });

  it('asks for a recommendation, its reasons, the options, the comparison and the amounts', () => {
    const kinds = recordGaps(untouched(['risk-replacement'])).map(({ kind }) => kind);
    expect(new Set(kinds)).toEqual(
      new Set(['overview', 'question', 'text', 'options', 'comparison', 'costs']),
    );
  });

  it('says whose file misses a fact when there are two clients', () => {
    const facts = recordGaps(sampleContent()).filter(({ kind }) => kind === 'fact');
    expect(facts.map(({ label }) => label)).toEqual(['Income before tax (Maple)']);
  });
});

describe('the record', () => {
  it('gives a topic used twice an id of its own', () => {
    const contract = contractById('life-cover');
    expect(topicsFor([contract, contract]).map(({ id }) => id)).toEqual([
      'life-cover',
      'life-cover-2',
    ]);
    expect(emptyTopic(contract, ['life-cover', 'life-cover-2']).id).toBe('life-cover-3');
    expect(recordReference(7)).toBe('RoA-0007');
  });
});

describe('the document', () => {
  it('has its parts in order, for both clients, with a signature for each and the adviser', () => {
    const document = adviceDocument(sampleRecord(), ON);
    expect(document.clientNames).toBe('Cedar Example and Maple Example');
    expect(document.strip[1]).toEqual({ label: 'Date', value: '4 January 2027' });
    expect(document.sections.map(({ title }) => title)).toEqual([
      'Your situation',
      ...document.glance.map(([title]) => title),
      'What we did not know',
      'The two of you, and us',
      'About us, and your rights',
      'Your decision',
    ]);
    const signers = block(section('Your decision').blocks, 'signatures').flatMap(
      ({ people }) => people,
    );
    expect(signers.map(({ role, name }) => [role, name])).toEqual([
      ['client', 'Cedar Example'],
      ['second-client', 'Maple Example'],
      ['adviser', 'Avery Adviser'],
    ]);
  });

  it('tells the client what was not known, and never hides an empty row', () => {
    const record = sampleRecord({ content: untouched(['risk-replacement']) });
    const limits = section('What we did not know', record);
    expect(block(limits.blocks, 'text')[0].paragraphs).toEqual([LIMITS_OPEN]);
    expect(JSON.stringify(limits)).toContain('What you asked for');
    const topic = JSON.stringify(section(contractById('risk-replacement').title, record));
    expect(topic).toContain(NOT_OBTAINED);
    expect(topic).toContain(NOT_CONFIRMED);
    expect(topic).toContain('This record does not contain a recommendation on this topic.');
  });

  it('names what does not apply in one line, and compares only the rest', () => {
    const content = untouched(['risk-replacement']);
    const [topic] = content.topics;
    const aside = { current: DOES_NOT_APPLY, proposed: 'does not apply.' };
    topic.comparison = [
      { feature: 'Life cover', current: 'R2,500,000', proposed: 'R4,400,000' },
      { feature: 'Disability cover', ...aside },
      { feature: 'Severe illness cover', ...aside },
    ];
    const title = topic.contract.title;
    const compare = () => section(title, sampleRecord({ content })).blocks;
    const table = block(compare(), 'table').find(({ heading }) => heading === COMPARISON);
    expect(table?.rows).toEqual([['Life cover', 'R2,500,000', 'R4,400,000']]);
    const line =
      'Not part of this comparison, because it does not apply: Disability cover, Severe illness cover.';
    expect(table?.note).toBe(line);

    topic.comparison.shift();
    expect(block(compare(), 'table').some(({ heading }) => heading === COMPARISON)).toBe(false);
    expect(block(compare(), 'text')).toContainEqual(
      expect.objectContaining({ heading: COMPARISON, paragraphs: [line] }),
    );
  });

  it('says that nothing was missing only when nothing was', () => {
    const content = untouched(['annual-review']);
    Object.assign(content.overview, { request: 'a', objectives: ['b'], riskProfile: 'c' });
    const [topic] = content.topics;
    for (const { id } of topic.contract.questions) topic.answers[id] = 'Known';
    Object.assign(topic, { recommendation: 'd', reasons: ['e'] });
    topic.options = [{ name: 'f', detail: '', cost: '', outcome: '' }];
    topic.costs = topic.costs.map(({ item }) => ({ item, amount: 'None' }));
    topic.comparison = [];
    expect(recordGaps(content)).toEqual([]);
    const limits = section('What we did not know', sampleRecord({ content }));
    expect(limits.blocks).toEqual([{ kind: 'text', paragraphs: [LIMITS_NONE] }]);
  });

  it('marks the decision that was taken, and warns with the one that differs', () => {
    const content = sampleContent();
    content.decision = { kind: 'differs', note: 'They keep the old policy.' };
    const { blocks } = section('Your decision', sampleRecord({ content }));
    expect(block(blocks, 'choices')[0].choices.map(({ chosen }) => chosen)).toEqual([
      false,
      true,
      false,
    ]);
    expect(JSON.stringify(blocks)).toContain('They keep the old policy.');
    expect(JSON.stringify(blocks)).toContain('may not meet your needs');
  });

  it('never prints the adviser’s own notes', () => {
    const content = { ...sampleContent(), notes: 'Only for us: call back in May' };
    expect(JSON.stringify(adviceDocument(sampleRecord({ content }), ON))).not.toContain('Only for');
  });

  it('sends a complaint to the ombud for the kind of product', () => {
    const scheme = JSON.stringify(
      adviceDocument(sampleRecord({ content: untouched(['medical-scheme'], [person()]) }), ON),
    );
    expect(scheme).toContain('Council for Medical Schemes');
    expect(scheme).toContain('FAIS Ombud');
    expect(scheme).not.toContain('Pension Funds Adjudicator');
  });
});
