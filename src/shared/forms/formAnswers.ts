/**
 * What a client may send back for a form: the answer keys its blocks write
 * and how big each answer may be.
 *
 * The client request page writes these keys (`answerKeys.ts`), and the server
 * keeps only these when it stores a submission, so a submitted form holds
 * answers to its own questions and nothing else. Pure: no React, no I/O. The
 * Edge Function imports it, so imports here carry their `.ts` extension.
 */

import {
  choiceAnswerKey,
  gridAnswerKey,
  signatureAnswerKey,
  tickAnswerKey,
  yesNoAnswerKey,
  yesNoDetailsKey,
} from './answerKeys.ts';
import { isRequestBlockVisible, type VisibilityRule } from './blockVisibility.ts';

/** The longest typed answer kept. */
export const MAX_ANSWER_LENGTH = 10_000;
/** The most rows a client may add to a table. */
export const MAX_TABLE_ROWS = 200;
/** The longest cell in a client's table row. */
export const MAX_CELL_LENGTH = 2_000;
/** The most choices in one multiple-choice answer. */
const MAX_CHOICES = 100;

interface AnswerBlock {
  id: string;
  type: string;
  data?: Record<string, unknown>;
  visibilityRule?: VisibilityRule;
}

/** A single answer, or a table the client fills in row by row. */
export type AnswerSlot = { kind: 'value' } | { kind: 'table'; columns: string[] };

type Answers = Record<string, unknown>;

function isBlock(value: unknown): value is AnswerBlock {
  const block = value as AnswerBlock;
  return !!block && typeof block.id === 'string' && typeof block.type === 'string';
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Every answer key the blocks write, walking into sections, in form order. */
export function formAnswerSlots(blocks: unknown): Map<string, AnswerSlot> {
  const slots = new Map<string, AnswerSlot>();
  const value = (key: string) => {
    if (key) slots.set(key, { kind: 'value' });
  };
  const walk = (items: unknown[]) => {
    for (const block of items) {
      if (!isBlock(block)) continue;
      const data = block.data ?? {};
      switch (block.type) {
        case 'field_grid':
          list(data.fields).forEach((field, i) =>
            value(gridAnswerKey(block.id, isPlainObject(field) ? field : {}, i)),
          );
          break;
        case 'radio_options':
          value(choiceAnswerKey(block));
          break;
        case 'compliance_question':
          value(yesNoAnswerKey(block));
          value(yesNoDetailsKey(block));
          break;
        case 'checkbox_table':
          list(data.rows).forEach((_row, r) =>
            list(data.columns).forEach((_column, c) => value(tickAnswerKey(block.id, r, c))),
          );
          break;
        case 'signature':
          list(data.signatories).forEach((signatory, i) =>
            value(signatureAnswerKey(block.id, isPlainObject(signatory) ? signatory : {}, i)),
          );
          break;
        case 'repeater':
          if (typeof data.variableName === 'string' && data.variableName) {
            const columns = list(data.columns)
              .map((column) => (isPlainObject(column) ? column.key : undefined))
              .filter((key): key is string => typeof key === 'string' && !!key);
            slots.set(data.variableName, { kind: 'table', columns });
          }
          break;
        case 'container':
          walk(list(data.blocks));
          break;
      }
    }
  };
  walk(list(blocks));
  return slots;
}

interface RequestQuestions {
  blocks?: unknown;
  /** The questions of a request from before forms had blocks. */
  fields?: Array<{ id: string; label: string; required?: boolean }>;
}

const isBlank = (value: unknown): boolean =>
  value == null ||
  value === false ||
  (typeof value === 'string' && !value.trim()) ||
  (Array.isArray(value) && value.length === 0);

/** A copy without a prototype: an answer named like one of its members is an answer all the same. */
const copyOf = (answers: Answers): Answers => Object.assign(Object.create(null), answers);

/** Each block outside and inside sections, with whether it is shown, given the answers so far. */
function* blocksShown(
  items: unknown[],
  answers: Answers,
  parentShown = true,
): Generator<{ block: AnswerBlock; data: Record<string, unknown>; shown: boolean }> {
  for (const block of items) {
    if (!isBlock(block)) continue;
    const data = block.data ?? {};
    const shown = parentShown && isRequestBlockVisible({ ...block, data }, answers);
    if (block.type === 'container') yield* blocksShown(list(data.blocks), answers, shown);
    else yield { block, data, shown };
  }
}

/**
 * The answers that count, and the required questions among those asked. What
 * a client typed in a question that is hidden by now counts for nothing, also
 * not in another question's rule, unless another question that is shown asks
 * the same. The page draws, counts and sends by this, and the server keeps by
 * it.
 */
export function requestAnswerState(request: RequestQuestions, draft: Answers) {
  const blocks = list(request.blocks);
  const typed = copyOf(draft);
  const responses = copyOf(draft);
  /** The shown blocks that ask for an answer. */
  const askedBy = new Map<string, Set<AnswerBlock>>();
  let settled = false;
  // A rule can read a question further down, which may be hidden itself: go round until
  // nothing changes. The count ends it for questions that hide each other in a ring.
  for (let rounds = formAnswerSlots(blocks).size + 1; !settled && rounds > 0; rounds--) {
    settled = true;
    for (const { block, shown } of blocksShown(blocks, responses)) {
      for (const key of formAnswerSlots([block]).keys()) {
        const by = askedBy.get(key) ?? new Set();
        askedBy.set(key, by);
        if (shown) by.add(block);
        else by.delete(block);
        if (!(key in typed) || key in responses === by.size > 0) continue;
        if (shown) responses[key] = typed[key];
        else delete responses[key];
        settled = false;
      }
    }
  }
  // By what is shown in the end, so that nothing is asked for that the page does not draw.
  const required: Array<{ key: string; label: string }> = [];
  for (const { block, data, shown } of blocksShown(blocks, responses)) {
    if (!shown || block.type !== 'field_grid') continue;
    list(data.fields).forEach((item, i) => {
      const field = isPlainObject(item) ? item : {};
      const key = gridAnswerKey(block.id, field, i);
      if (field.required) required.push({ key, label: String(field.label ?? key) });
    });
  }
  if (blocks.length === 0) {
    for (const field of request.fields ?? []) {
      if (field.required) required.push({ key: field.id, label: field.label });
    }
  }
  return {
    responses: { ...responses },
    required,
    missing: required.filter(({ key }) => isBlank(responses[key])),
  };
}

function cleanValue(value: unknown): unknown | Error {
  if (typeof value === 'string') {
    return value.length > MAX_ANSWER_LENGTH ? new Error('An answer is too long.') : value;
  }
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    if (value.length > MAX_CHOICES || value.some((item) => item.length > MAX_ANSWER_LENGTH)) {
      return new Error('An answer is too long.');
    }
    return value;
  }
  return new Error('An answer is not something this form can hold.');
}

function cleanTable(value: unknown, columns: string[]): unknown | Error {
  if (!Array.isArray(value)) return new Error('A table answer must be a list of rows.');
  if (value.length > MAX_TABLE_ROWS) return new Error('A table has too many rows.');
  const rows: Record<string, string>[] = [];
  for (const row of value) {
    if (!isPlainObject(row)) return new Error('A table row is not something this form can hold.');
    const kept: Record<string, string> = {};
    for (const column of columns) {
      const cell = row[column];
      if (cell == null) continue;
      if (typeof cell !== 'string' && typeof cell !== 'number') {
        return new Error('A table cell is not something this form can hold.');
      }
      const text = String(cell);
      if (text.length > MAX_CELL_LENGTH) return new Error('A table cell is too long.');
      kept[column] = text;
    }
    rows.push(kept);
  }
  return rows;
}

/**
 * The answers worth keeping: only keys the form asks, each in a shape and
 * size it can hold. Unknown keys, blank answers and answers to a question that
 * was hidden are left out; an answer of the wrong kind, or too long, refuses
 * the whole submission.
 */
export function cleanFormAnswers(
  blocks: unknown,
  raw: unknown,
): { answers: Answers } | { error: string } {
  if (!isPlainObject(raw)) return { error: 'The answers must be an object.' };
  const slots = formAnswerSlots(blocks);
  const kept: Array<[string, unknown]> = [];
  for (const [key, value] of Object.entries(raw)) {
    const slot = slots.get(key);
    if (!slot || value == null || value === '') continue;
    const answer = slot.kind === 'table' ? cleanTable(value, slot.columns) : cleanValue(value);
    if (answer instanceof Error) return { error: answer.message };
    if (answer !== undefined) kept.push([key, answer]);
  }
  // fromEntries defines own properties, so even a key named __proto__ stays data.
  return { answers: requestAnswerState({ blocks }, Object.fromEntries(kept)).responses };
}
