/**
 * "Show when" rules on a form's blocks: whether a block is shown, given the
 * answers so far, and how the rule reads in plain words.
 *
 * Used wherever a form is filled in (Type answers on a form's page, the
 * admin's interactive renderer and the client request pages) so a rule means
 * the same thing everywhere. Pure: no React, no I/O.
 */

import { choiceAnswerKey, gridAnswerKey, yesNoAnswerKey } from './answerKeys.ts';

export type VisibilityOperator =
  'equals' | 'not_equals' | 'contains' | 'not_empty' | 'is_empty' | 'greater_than' | 'less_than';

export interface VisibilityCondition {
  /** The answer key the condition reads. */
  fieldKey: string;
  operator: VisibilityOperator;
  /** Compared against the answer; not used by is_empty / not_empty. */
  value?: string | number;
}

export interface VisibilityRule {
  /** True: shown when any condition holds. False: only when all hold. */
  matchAny: boolean;
  conditions: VisibilityCondition[];
}

/** The parts of a block a rule needs, whichever renderer holds it. */
export interface RuledBlock {
  id: string;
  type: string;
  data: Record<string, unknown>;
  visibilityRule?: VisibilityRule;
}

/** An answer a rule can read: its key, its question and any fixed choices. */
export interface AnswerField {
  key: string;
  label: string;
  options?: string[];
  /** The block the answer belongs to. */
  blockId: string;
}

/** Operators in the words the builder shows. */
export const VISIBILITY_OPERATORS: { value: VisibilityOperator; label: string }[] = [
  { value: 'equals', label: 'is' },
  { value: 'not_equals', label: 'is not' },
  { value: 'contains', label: 'contains' },
  { value: 'not_empty', label: 'is answered' },
  { value: 'is_empty', label: 'is blank' },
  { value: 'greater_than', label: 'is more than' },
  { value: 'less_than', label: 'is less than' },
];

/** Does this operator compare against a value? */
export function operatorNeedsValue(operator: VisibilityOperator): boolean {
  return operator !== 'not_empty' && operator !== 'is_empty';
}

function isRule(value: unknown): value is VisibilityRule {
  return (
    !!value && typeof value === 'object' && Array.isArray((value as VisibilityRule).conditions)
  );
}

/**
 * The rule saved on a block, as written. Early versions of the builder kept it
 * in `data.__visibilityRule`; the block's own `visibilityRule` wins.
 */
export function storedRule(block: RuledBlock): VisibilityRule | undefined {
  if (isRule(block.visibilityRule)) return block.visibilityRule;
  const legacy = block.data?.__visibilityRule;
  return isRule(legacy) ? legacy : undefined;
}

/**
 * The rule that applies to a block: the stored rule without conditions that
 * name no question yet. A rule still being written hides nothing.
 */
export function activeRule(block: RuledBlock): VisibilityRule | undefined {
  const rule = storedRule(block);
  if (!rule) return undefined;
  const conditions = rule.conditions.filter((c) => !!c && !!c.fieldKey);
  return conditions.length > 0 ? { matchAny: !!rule.matchAny, conditions } : undefined;
}

// The server discards blank answers. An untouched, cleared or whitespace-only
// input must therefore have the same meaning while the user is still typing.
function answerText(value: unknown): string {
  const text = value == null ? '' : String(value);
  return text.trim() ? text : '';
}

function conditionHolds(condition: VisibilityCondition, answers: Record<string, unknown>): boolean {
  const text = answerText(
    Object.hasOwn(answers, condition.fieldKey) ? answers[condition.fieldKey] : undefined,
  );
  const expected = String(condition.value ?? '');
  switch (condition.operator) {
    case 'equals':
      return text === expected;
    case 'not_equals':
      return text !== expected;
    case 'contains':
      return text.toLowerCase().includes(expected.toLowerCase());
    case 'not_empty':
      return text.length > 0;
    case 'is_empty':
      return text.length === 0;
    case 'greater_than':
      return text !== '' && Number(text) > Number(condition.value ?? 0);
    case 'less_than':
      return text !== '' && Number(text) < Number(condition.value ?? 0);
    default:
      return true;
  }
}

/** Whether a rule lets its block show, given the answers so far. No rule: shown. */
export function evaluateVisibility(
  rule: VisibilityRule | undefined,
  answers: Record<string, unknown>,
): boolean {
  if (!rule || rule.conditions.length === 0) return true;
  return rule.matchAny
    ? rule.conditions.some((c) => conditionHolds(c, answers))
    : rule.conditions.every((c) => conditionHolds(c, answers));
}

/** Whether a block is shown, given the answers so far. */
export function isBlockVisible(block: RuledBlock, answers: Record<string, unknown>): boolean {
  return evaluateVisibility(activeRule(block), answers);
}

/** Request forms also support the original condition on a whole section. */
export function isRequestBlockVisible(
  block: RuledBlock,
  answers: Record<string, unknown>,
): boolean {
  if (!isBlockVisible(block, answers)) return false;
  const { conditionVariable: key, conditionValue, conditionOperator } = block.data ?? {};
  if (block.type !== 'container' || typeof key !== 'string' || !key) return true;
  return sectionConditionHolds(
    conditionOperator,
    conditionValue,
    Object.hasOwn(answers, key) ? answers[key] : undefined,
  );
}

/** Evaluate a section the same way on a request and on its completed printout. */
export function sectionConditionHolds(
  conditionOperator: unknown,
  conditionValue: unknown,
  actualValue: unknown,
): boolean {
  const answer = answerText(actualValue);
  const present = answer !== '';
  switch (conditionOperator ?? 'equals') {
    case 'equals':
      return answer === String(conditionValue ?? '');
    case 'not_equals':
      return answer !== String(conditionValue ?? '');
    case 'exists':
      return present;
    case 'not_exists':
      return !present;
    default:
      return true;
  }
}

/**
 * Every answer a rule can read, in the order the form asks them, with the
 * keys the fill renderers write (`answerKeys.ts`): a details grid's field key
 * or field_<block>_<n>, radio_<block>, comp_<block>. Walks into sections.
 */
export function collectAnswerFields(blocks: RuledBlock[]): AnswerField[] {
  const out: AnswerField[] = [];
  const walk = (list: RuledBlock[]) => {
    for (const block of list) {
      const data = block.data ?? {};
      if (block.type === 'field_grid') {
        const fields = (data.fields as { key?: string; label?: string }[] | undefined) ?? [];
        fields.forEach((field, index) => {
          out.push({
            key: gridAnswerKey(block.id, field, index),
            label: field.label?.trim() || `Field ${index + 1}`,
            blockId: block.id,
          });
        });
      } else if (block.type === 'radio_options') {
        out.push({
          key: choiceAnswerKey(block),
          label: String(data.label ?? '').trim() || 'Choice',
          options: ((data.options as string[] | undefined) ?? []).filter(Boolean),
          blockId: block.id,
        });
      } else if (block.type === 'compliance_question') {
        out.push({
          key: yesNoAnswerKey(block),
          label: String(data.question ?? '').trim() || 'Yes or no question',
          options: ['Yes', 'No'],
          blockId: block.id,
        });
      } else if (block.type === 'container' && Array.isArray(data.blocks)) {
        walk(data.blocks as RuledBlock[]);
      }
    }
  };
  walk(blocks);
  return out;
}

function conditionText(condition: VisibilityCondition, fields: AnswerField[]): string {
  const question = fields.find((f) => f.key === condition.fieldKey)?.label ?? condition.fieldKey;
  const words = VISIBILITY_OPERATORS.find((o) => o.value === condition.operator)?.label ?? 'is';
  if (!operatorNeedsValue(condition.operator)) return `${question} ${words}`;
  const value = String(condition.value ?? '');
  const shown =
    condition.operator === 'greater_than' || condition.operator === 'less_than'
      ? value
      : `“${value}”`;
  return `${question} ${words} ${shown}`;
}

/** The rule in plain words: "Shown when Smoker is “Yes” and Age is more than 60". */
export function ruleText(rule: VisibilityRule, fields: AnswerField[]): string {
  const joiner = rule.matchAny ? ' or ' : ' and ';
  return `Shown when ${rule.conditions.map((c) => conditionText(c, fields)).join(joiner)}`;
}

/**
 * The block with this rule saved where it belongs, on the block itself, and
 * the early `data.__visibilityRule` copy removed. No rule clears both.
 */
export function withRule<T extends RuledBlock>(block: T, rule: VisibilityRule | undefined): T {
  const { __visibilityRule: _legacy, ...data } = block.data ?? {};
  const next = { ...block, data } as T;
  if (rule) next.visibilityRule = rule;
  else delete next.visibilityRule;
  return next;
}
