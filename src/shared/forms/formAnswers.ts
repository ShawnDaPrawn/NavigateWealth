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
  visibilityRule?: VisibilityRule;
  data?: Record<string, unknown>;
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
  return answerLayout(blocks).slots;
}

function answerLayout(blocks: unknown, responses?: Answers) {
  const slots = new Map<string, AnswerSlot>();
  const required: { key: string; label: string }[] = [];
  const value = (key: string) => {
    if (key) slots.set(key, { kind: 'value' });
  };
  const walk = (items: unknown[]) => {
    for (const block of items) {
      if (!isBlock(block)) continue;
      const data = block.data ?? {};
      if (responses && !isRequestBlockVisible({ ...block, data }, responses)) continue;
      switch (block.type) {
        case 'field_grid':
          list(data.fields).forEach((field, i) => {
            const item = isPlainObject(field) ? field : {};
            const key = gridAnswerKey(block.id, item, i);
            value(key);
            if (item.required) required.push({ key, label: String(item.label ?? key) });
          });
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
  return { slots, required };
}

interface RequestQuestions {
  blocks?: unknown;
  fields?: { id: string; label: string; required?: boolean }[];
}

function blank(value: unknown): boolean {
  return (
    value == null ||
    (typeof value === 'string' && !value.trim()) ||
    (Array.isArray(value) && value.length === 0)
  );
}

/**
 * The same answers drive the counter, the rendered questions, the POST and the
 * server's final check. Keep drafts separate so undoing a choice restores text.
 */
export function requestAnswerState(request: RequestQuestions, draft: Answers) {
  if (!Array.isArray(request.blocks) || !request.blocks.length) {
    const required = (request.fields ?? [])
      .filter((f) => f.required)
      .map((f) => ({ key: f.id, label: f.label }));
    const missing = required.filter(({ key }) => blank(draft[key]) || draft[key] === false);
    return { responses: draft, required, missing };
  }
  const known = formAnswerSlots(request.blocks);
  const candidates = Object.entries(draft).filter(([key]) => known.has(key));
  let responses = Object.fromEntries(candidates);
  let layout = answerLayout(request.blocks, responses);
  // A hidden answer can hide or reveal another field, including an earlier
  // one. Reconsider the original values until the visible keys stop changing.
  // After the longest possible chain, only drop keys so a cyclic rule cannot
  // keep alternating or submit a hidden answer.
  for (let pass = 0; ; pass++) {
    const source = pass < candidates.length ? candidates : Object.entries(responses);
    const visible = source.filter(([key]) => layout.slots.has(key));
    if (
      visible.length === Object.keys(responses).length &&
      visible.every(([key]) => Object.hasOwn(responses, key))
    )
      break;
    responses = Object.fromEntries(visible);
    layout = answerLayout(request.blocks, responses);
  }
  const { required } = layout;
  const missing = required.filter(({ key }) => {
    const value = responses[key];
    return (
      !Object.hasOwn(responses, key) ||
      (typeof value !== 'string' && typeof value !== 'number') ||
      blank(value)
    );
  });
  return { responses, required, missing };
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
 * size it can hold. Unknown keys and blank answers are left out; an answer of
 * the wrong kind, or too long, refuses the whole submission.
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
    if (!slot || value == null || (typeof value === 'string' && !value.trim())) continue;
    const answer = slot.kind === 'table' ? cleanTable(value, slot.columns) : cleanValue(value);
    if (answer instanceof Error) return { error: answer.message };
    if (answer !== undefined) kept.push([key, answer]);
  }
  // fromEntries defines own properties, so even a key named __proto__ stays data.
  const { responses, missing } = requestAnswerState({ blocks }, Object.fromEntries(kept));
  if (missing.length) return { error: 'Please fill in all required fields.' };
  return { answers: responses };
}
