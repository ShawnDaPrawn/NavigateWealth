import { describe, expect, it } from 'vitest';
import { formChecks } from '../shell/formChecks';
import type { FormBlock } from '../types';

const heading = (id: string, number: string, title: string): FormBlock => ({
  id,
  type: 'section_header',
  data: { number, title },
});
const grid = (id: string, fields: { label: string; key?: string }[]): FormBlock => ({
  id,
  type: 'field_grid',
  data: { columns: 2, fields },
});
const yesNo = (id: string, question: string, key?: string): FormBlock => ({
  id,
  type: 'compliance_question',
  data: { question, showDetails: false, ...(key ? { key } : {}) },
});

const summary = (blocks: FormBlock[]) =>
  formChecks(blocks).map(({ blockId, problem, where }) => ({ blockId, problem, where }));

describe('formChecks', () => {
  it('finds nothing in a tidy form', () => {
    expect(
      formChecks([
        heading('h1', '1.', 'Personal details'),
        grid('g1', [{ label: 'Full name', key: 'full_name' }, { label: 'ID number' }]),
        yesNo('q1', 'Is the client a PEP?'),
      ]),
    ).toEqual([]);
  });

  it('names a question without a label, and where it is', () => {
    expect(
      summary([
        heading('h1', '1.', 'Personal details'),
        grid('g1', [{ label: 'Full name' }, { label: ' ' }]),
        { id: 'r1', type: 'radio_options', data: { label: '', options: ['A', 'B'] } },
        yesNo('q1', ''),
      ]),
    ).toEqual([
      {
        blockId: 'g1',
        problem: 'Field 2 has no label',
        where: 'Details grid · Section 1 · Personal details',
      },
      {
        blockId: 'r1',
        problem: 'The question has no wording',
        where: 'Single choice · Section 1 · Personal details',
      },
      {
        blockId: 'q1',
        problem: 'The question has no wording',
        where: 'Yes or no question · Section 1 · Personal details',
      },
    ]);
  });

  it('finds a section with nothing in it before the next one, or at the end', () => {
    expect(
      summary([
        heading('h1', '1.', 'Lifestyle'),
        { id: 'pb', type: 'page_break', data: {} },
        heading('h2', '2.', 'Health'),
        yesNo('q1', 'Do you smoke?'),
        heading('h3', '3.', 'Declaration'),
      ]),
    ).toEqual([
      { blockId: 'h1', problem: 'Nothing in this section', where: 'Section 1 · Lifestyle' },
      { blockId: 'h3', problem: 'Nothing in this section', where: 'Section 3 · Declaration' },
    ]);
  });

  it('opens the conditional section for a problem inside it, and finds an empty one', () => {
    const checks = summary([
      { id: 'c1', type: 'container', data: { blocks: [grid('g1', [{ label: '' }])] } },
      { id: 'c2', type: 'container', data: { blocks: [] } },
    ]);
    expect(checks.map((c) => [c.blockId, c.problem])).toEqual([
      ['c1', 'Field 1 has no label'],
      ['c2', 'Nothing in this conditional section'],
    ]);
  });

  it('warns when two questions save to one answer, but not for a client record key', () => {
    const checks = summary([
      heading('h1', '1.', 'Policy'),
      grid('g1', [
        { label: 'Date', key: 'date' },
        { label: 'First name', key: 'profile_first_name' },
      ]),
      heading('h2', '2.', 'Signing'),
      grid('g2', [
        { label: 'Date', key: 'date' },
        { label: 'Name', key: 'profile_first_name' },
      ]),
    ]);
    expect(checks).toEqual([
      {
        blockId: 'g2',
        problem: 'Two questions save to the same answer key, date',
        where:
          'Date (Details grid · Section 1 · Policy); Date (Details grid · Section 2 · Signing)',
      },
    ]);
  });

  it('makes one check for a copied grid, naming every shared key', () => {
    const fields = [
      { label: 'Full name', key: 'legalName' },
      { label: 'ID number', key: 'idNumber' },
      { label: 'Nationality', key: 'nationality' },
    ];
    const checks = summary([
      heading('h1', '1.', 'Identity'),
      grid('g1', fields),
      grid('g2', fields),
    ]);
    expect(checks).toEqual([
      {
        blockId: 'g2',
        problem: '3 answer keys are each used more than once: legalName, idNumber and nationality',
        where: 'Details grid · Section 1 · Identity',
      },
    ]);
  });

  it('finds a copied conditional section whose questions kept their ids', () => {
    // Questions without a key save under a key made from their block id, so a
    // section copied with its children's ids unchanged saves over the original.
    const section = (id: string): FormBlock => ({
      id,
      type: 'container',
      data: {
        blocks: [
          { id: 'r1', type: 'radio_options', data: { label: 'Smoker', options: ['Yes', 'No'] } },
          grid('g1', [{ label: 'Doctor' }, { label: 'Practice', key: 'practice' }]),
          {
            id: 't1',
            type: 'checkbox_table',
            data: { columns: ['Yes', 'No'], rows: ['Diabetes', 'Asthma'] },
          },
        ],
      },
    });
    const checks = summary([heading('h1', '1.', 'Health'), section('c1'), section('c2')]);
    expect(checks).toHaveLength(1);
    expect(checks[0].blockId).toBe('c2');
    expect(checks[0].problem).toBe(
      '7 answer keys are each used more than once: radio_r1, field_g1_0, practice and 4 more',
    );
    expect(checks[0].where).toBe('Conditional section · Section 1 · Health');
  });

  it('warns when a show when rule asks about a question that is gone', () => {
    const ruled = (id: string, fieldKey: string): FormBlock => ({
      ...grid(id, [{ label: 'Details' }]),
      visibilityRule: {
        matchAny: false,
        conditions: [{ fieldKey, operator: 'equals', value: 'Yes' }],
      },
    });
    const checks = summary([
      yesNo('q1', 'Is the client a PEP?', 'pep'),
      ruled('g1', 'pep'),
      ruled('g2', 'smoker'),
    ]);
    expect(checks).toEqual([
      {
        blockId: 'g2',
        problem: 'Show when asks about a question that is not on this form',
        where: 'Details grid',
      },
    ]);
  });
});
