/**
 * What a client may send back for a form (`formAnswers.ts`): the keys the
 * form's blocks write, and the shape and size of each answer the server keeps.
 */
import { describe, expect, it } from 'vitest';
import {
  cleanFormAnswers,
  formAnswerSlots,
  MAX_ANSWER_LENGTH,
  MAX_CELL_LENGTH,
  MAX_TABLE_ROWS,
  requestAnswerState,
} from '../formAnswers';

const BLOCKS = [
  { id: 'h', type: 'section_header', data: { title: 'Details' } },
  {
    id: 'g',
    type: 'field_grid',
    data: { fields: [{ key: 'fullName', label: 'Name' }, { label: 'ID number' }] },
  },
  { id: 'r', type: 'radio_options', data: { label: 'Smoker', options: ['Yes', 'No'] } },
  { id: 'q', type: 'compliance_question', data: { question: 'Replacing a policy?' } },
  {
    id: 't',
    type: 'checkbox_table',
    data: { rows: ['Life', 'Disability'], columns: ['Has', 'Wants'] },
  },
  {
    id: 's',
    type: 'signature',
    data: { signatories: [{ key: 'sig_client', label: 'Client' }, {}] },
  },
  {
    id: 'p',
    type: 'repeater',
    data: { variableName: 'dependants', columns: [{ key: 'name' }, { key: 'age' }] },
  },
  {
    id: 'c',
    type: 'container',
    data: { blocks: [{ id: 'g2', type: 'field_grid', data: { fields: [{ key: 'doctor' }] } }] },
  },
  { id: 'x', type: 'text', data: { content: 'No answer here' } },
];

describe('formAnswerSlots', () => {
  it('lists every key the client page writes, sections included', () => {
    const slots = formAnswerSlots(BLOCKS);
    expect([...slots.keys()]).toEqual([
      'fullName',
      'field_g_1',
      'radio_r',
      'comp_q',
      'comp_q_details',
      'chk_t_0_0',
      'chk_t_0_1',
      'chk_t_1_0',
      'chk_t_1_1',
      'sig_client',
      'sig_s_1',
      'dependants',
      'doctor',
    ]);
    expect(slots.get('dependants')).toEqual({ kind: 'table', columns: ['name', 'age'] });
    expect(slots.get('fullName')).toEqual({ kind: 'value' });
  });

  it('finds nothing in a form that asks nothing, or in something that is not a form', () => {
    expect(formAnswerSlots([BLOCKS[0], BLOCKS[8]]).size).toBe(0);
    expect(formAnswerSlots(null).size).toBe(0);
    expect(formAnswerSlots([null, 'x', { type: 'field_grid' }]).size).toBe(0);
  });
});

describe('answers to a question that is hidden by now', () => {
  const when = (fieldKey: string, value: string) => ({
    visibilityRule: { matchAny: false, conditions: [{ fieldKey, operator: 'equals', value }] },
  });
  const ask = (key: string, extra: object = {}) => ({
    id: key,
    type: 'field_grid',
    data: { fields: [{ key, label: key, required: true }] },
    ...extra,
  });
  const form = [
    ask('smoker'),
    ask('brand', when('smoker', 'Yes')),
    ask('since', when('brand', 'X')),
  ];

  it('count for nothing, also not in another question’s rule', () => {
    const typed = { smoker: 'Yes', brand: 'X', since: '2010' };
    expect(requestAnswerState({ blocks: form }, typed)).toMatchObject({
      responses: typed,
      missing: [],
    });
    const state = requestAnswerState({ blocks: form }, { ...typed, smoker: 'No' });
    expect(state.responses).toEqual({ smoker: 'No' });
    expect(state.required.map((q) => q.key)).toEqual(['smoker']);
  });

  it('are not kept by the server', () => {
    expect(cleanFormAnswers(form, { smoker: 'No', brand: 'X', since: '2010' })).toEqual({
      answers: { smoker: 'No' },
    });
  });

  it('count for nothing either when the rule stands above the question it reads', () => {
    const [smoker, brand, since] = form;
    const typed = { smoker: 'No', brand: 'X', since: '2010' };
    const state = requestAnswerState({ blocks: [since, brand, smoker] }, typed);
    expect(state.responses).toEqual({ smoker: 'No' });
    expect(state.required.map((q) => q.key)).toEqual(['smoker']);
    expect(requestAnswerState({ blocks: [since, brand, smoker] }, { ...typed, smoker: 'Yes' }))
      // Asked again, and what was typed is still there.
      .toMatchObject({ responses: { ...typed, smoker: 'Yes' }, missing: [] });
  });

  it('count again when what hid their question is hidden itself', () => {
    const blank = (fieldKey: string) => ({
      visibilityRule: { matchAny: false, conditions: [{ fieldKey, operator: 'is_empty' }] },
    });
    const blocks = [ask('idNumber', blank('passport')), ask('passport', when('foreign', 'Yes'))];
    const typed = { idNumber: '1', passport: '2' };
    expect(requestAnswerState({ blocks }, { ...typed, foreign: 'No' }).responses).toEqual({
      idNumber: '1',
      foreign: 'No',
    });
    // Of two that hide each other one is asked, and a ring of three comes to an end.
    const either = [ask('idNumber', blank('passport')), ask('passport', blank('idNumber'))];
    expect(requestAnswerState({ blocks: either }, typed)).toMatchObject({
      responses: { passport: '2' },
      required: [{ key: 'passport' }],
    });
    const ring = [ask('a', blank('b')), ask('b', blank('c')), ask('c', blank('a'))];
    expect(requestAnswerState({ blocks: ring }, { a: '1', b: '2', c: '3' })).toBeTruthy();
  });

  it('stay when another section that is shown asks the same', () => {
    const section = (id: string, value: string) => ({
      id,
      type: 'container',
      data: { blocks: [ask('email')] },
      ...when('married', value),
    });
    for (const blocks of [
      [section('one', 'Yes'), section('two', 'No')],
      [section('two', 'No'), section('one', 'Yes')],
    ]) {
      const state = requestAnswerState({ blocks }, { married: 'Yes', email: 'a@example.test' });
      expect(state.responses).toEqual({ married: 'Yes', email: 'a@example.test' });
      expect(state.required).toHaveLength(1);
    }
  });

  it('leave a required question open while it holds only spaces', () => {
    expect(requestAnswerState({ blocks: form }, { smoker: '  ' }).missing).toHaveLength(1);
    expect(
      requestAnswerState({ fields: [{ id: 'f', label: 'Name', required: true }] }, {}).missing,
    ).toEqual([{ key: 'f', label: 'Name' }]);
  });
});

describe('cleanFormAnswers', () => {
  it('keeps answers to the form’s questions and leaves out the rest and the blanks', () => {
    const result = cleanFormAnswers(BLOCKS, {
      fullName: 'Thandi Mokoena',
      field_g_1: '',
      radio_r: 'No',
      comp_q: 'Yes',
      comp_q_details: 'Old policy lapses',
      chk_t_0_1: true,
      chk_t_1_0: false,
      sig_client: 'Thandi Mokoena',
      sig_s_1: null,
      doctor: 'Dr Naidoo',
      isAdmin: true,
      notAQuestion: 'x',
    });
    expect(result).toEqual({
      answers: {
        fullName: 'Thandi Mokoena',
        radio_r: 'No',
        comp_q: 'Yes',
        comp_q_details: 'Old policy lapses',
        chk_t_0_1: true,
        chk_t_1_0: false,
        sig_client: 'Thandi Mokoena',
        doctor: 'Dr Naidoo',
      },
    });
  });

  it('keeps a table’s rows with only the table’s columns, as text', () => {
    const result = cleanFormAnswers(BLOCKS, {
      dependants: [
        { name: 'Lebo', age: 9, extra: 'dropped' },
        { name: 'Ama', age: null },
      ],
    });
    expect(result).toEqual({
      answers: { dependants: [{ name: 'Lebo', age: '9' }, { name: 'Ama' }] },
    });
  });

  it('refuses an answer that is too long or not something the form can hold', () => {
    const tooLong = 'x'.repeat(MAX_ANSWER_LENGTH + 1);
    expect(cleanFormAnswers(BLOCKS, { fullName: tooLong })).toEqual({
      error: 'An answer is too long.',
    });
    expect(cleanFormAnswers(BLOCKS, { fullName: { nested: true } })).toEqual({
      error: 'An answer is not something this form can hold.',
    });
    expect(cleanFormAnswers(BLOCKS, { dependants: 'Lebo' })).toEqual({
      error: 'A table answer must be a list of rows.',
    });
    expect(
      cleanFormAnswers(BLOCKS, {
        dependants: Array.from({ length: MAX_TABLE_ROWS + 1 }, () => ({})),
      }),
    ).toEqual({ error: 'A table has too many rows.' });
    expect(
      cleanFormAnswers(BLOCKS, { dependants: [{ name: 'y'.repeat(MAX_CELL_LENGTH + 1) }] }),
    ).toEqual({ error: 'A table cell is too long.' });
    expect(cleanFormAnswers(BLOCKS, { dependants: [{ name: ['a'] }] })).toEqual({
      error: 'A table cell is not something this form can hold.',
    });
  });

  it('keeps a list of choices, and leaves out a number that is not finite', () => {
    expect(cleanFormAnswers(BLOCKS, { radio_r: ['Yes'], fullName: Number.NaN })).toEqual({
      answers: { radio_r: ['Yes'] },
    });
  });

  it('refuses answers that are not an object', () => {
    expect(cleanFormAnswers(BLOCKS, ['a'])).toEqual({ error: 'The answers must be an object.' });
    expect(cleanFormAnswers(BLOCKS, undefined)).toEqual({
      error: 'The answers must be an object.',
    });
  });

  it('keeps a question keyed __proto__ as plain data', () => {
    const blocks = [{ id: 'g', type: 'field_grid', data: { fields: [{ key: '__proto__' }] } }];
    const result = cleanFormAnswers(blocks, JSON.parse('{"__proto__":"polluted"}'));
    expect('answers' in result && Object.getPrototypeOf(result.answers)).toBe(Object.prototype);
    expect('answers' in result && Object.keys(result.answers)).toEqual(['__proto__']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
