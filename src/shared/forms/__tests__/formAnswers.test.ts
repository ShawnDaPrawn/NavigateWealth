/**
 * What a client may send back for a form (`formAnswers.ts`): the keys the
 * form's blocks write, and the shape and size of each answer the server keeps.
 */
import { describe, expect, it } from 'vitest';
import {
  cleanFormAnswers,
  formAnswerSlots,
  requestAnswerState,
  MAX_ANSWER_LENGTH,
  MAX_CELL_LENGTH,
  MAX_TABLE_ROWS,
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

it('requires the visible questions inside a section and removes their answers if it closes', () => {
  const request = {
    blocks: [
      BLOCKS[2],
      {
        id: 'section',
        type: 'container',
        data: {
          conditionVariable: 'radio_r',
          conditionValue: 'Yes',
          blocks: [
            {
              id: 'grid',
              type: 'field_grid',
              data: { fields: [{ label: 'How many?', required: true }] },
            },
          ],
        },
      },
    ],
  };
  const draft = { radio_r: 'Yes', field_grid_0: '  ' };
  expect(requestAnswerState(request, draft).missing).toEqual([
    { label: 'How many?', key: 'field_grid_0' },
  ]);
  const hidden = requestAnswerState(request, { radio_r: 'No', field_grid_0: '5' });
  expect(hidden.responses).toEqual({ radio_r: 'No' });
  expect(hidden.required).toEqual([]);
  expect(requestAnswerState(request, { ...draft, field_grid_0: 0 }).missing).toEqual([]);
});

it('accepts a newly visible answer when an earlier condition hides its former dependency', () => {
  const question = (key: string, fieldKey: string, operator: string) => ({
    id: key,
    type: 'field_grid',
    data: { fields: [{ key, required: true }] },
    visibilityRule: { conditions: [{ fieldKey, operator, value: 'Yes' }] },
  });
  const blocks = [
    BLOCKS[2],
    question('spouse', 'radio_r', 'equals'),
    question('single', 'spouse', 'is_empty'),
  ];
  const draft = { radio_r: 'No', spouse: 'Sam', single: 'new response' };
  expect(requestAnswerState({ blocks }, draft).missing).toEqual([]);
  expect(cleanFormAnswers(blocks, draft)).toEqual({
    answers: { radio_r: 'No', single: 'new response' },
  });
});

it('stops conflicting rules from posting an answer that hides itself', () => {
  const blocks = [
    {
      id: 'c',
      type: 'field_grid',
      data: { fields: [{ key: 'item' }] },
      visibilityRule: { conditions: [{ fieldKey: 'item', operator: 'is_empty' }] },
    },
  ];
  expect(cleanFormAnswers(blocks, { item: 'hidden' })).toEqual({ answers: {} });
});

it.each(['', '   ', undefined])(
  'keeps conditional answers when a blank controller is omitted on save (%j)',
  (amount) => {
    const blocks = [
      BLOCKS[1],
      {
        id: 'c',
        type: 'container',
        data: {
          conditionVariable: 'fullName',
          conditionValue: '',
          conditionOperator: 'equals',
          blocks: [
            { id: 'g2', type: 'field_grid', data: { fields: [{ key: 'reason', required: true }] } },
          ],
        },
      },
    ];
    const { responses, missing } = requestAnswerState(
      { blocks },
      { fullName: amount, reason: 'Unavailable' },
    );
    expect(missing).toEqual([]);
    expect(responses.reason).toBe('Unavailable');
    expect(cleanFormAnswers(blocks, responses)).toEqual({ answers: { reason: 'Unavailable' } });
  },
);
