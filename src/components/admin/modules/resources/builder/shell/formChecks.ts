/**
 * What to look at before a form goes out: questions without a label,
 * sections with nothing in them, two questions saving to one answer, and a
 * "show when" rule that asks about a question no longer on the form. These
 * are checks, not errors: the form still saves.
 *
 * A key from the client record (`@/shared/product-keys`) may appear more than
 * once: the client's name printed in two places is one answer on purpose.
 */
import { ALL_PRODUCT_KEYS } from '@/shared/product-keys';
import { activeRule, collectAnswerFields } from '@/shared/forms/blockVisibility';
import type { FieldGridItem, FormBlock } from '../types';
import { blockName, headingLabel, sectionContext } from './blockCatalogue';

export interface FormCheck {
  id: string;
  /** The block to open. A block inside a conditional section opens the section. */
  blockId: string;
  /** What to fix: "Field 3 has no label". */
  problem: string;
  /** Where: "Details grid · Section 2 · Lifestyle". */
  where: string;
}

const RECORD_KEYS = new Set(ALL_PRODUCT_KEYS.map((key) => key.id));
/** Blocks that do not count as content of a section. */
const NOT_CONTENT = new Set(['page_break', 'spacer', 'section_header']);

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const joinAnd = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

interface Owner {
  label: string;
  blockId: string;
  where: string;
}

/** The answer keys a block names itself; keys made from the block's id are unique. */
function namedKeys(block: FormBlock): { key: string; label: string }[] {
  const data = block.data ?? {};
  switch (block.type) {
    case 'field_grid':
      return ((data.fields as FieldGridItem[] | undefined) ?? [])
        .filter((field) => text(field.key))
        .map((field) => ({ key: text(field.key), label: text(field.label) || 'A field' }));
    case 'radio_options':
      return text(data.key) ? [{ key: text(data.key), label: text(data.label) || 'A choice' }] : [];
    case 'compliance_question':
      return text(data.key)
        ? [{ key: text(data.key), label: text(data.question) || 'A yes or no question' }]
        : [];
    case 'signature':
      return ((data.signatories as { label?: string; key?: string }[] | undefined) ?? [])
        .filter((signatory) => text(signatory.key))
        .map((signatory) => ({
          key: text(signatory.key),
          label: text(signatory.label) || 'A signature',
        }));
    case 'repeater':
      return text(data.variableName)
        ? [{ key: text(data.variableName), label: text(data.title) || 'A repeating table' }]
        : [];
    default:
      return [];
  }
}

/** A question that has nothing to say what it asks. */
function unlabelled(block: FormBlock): string[] {
  const data = block.data ?? {};
  if (block.type === 'field_grid') {
    return ((data.fields as FieldGridItem[] | undefined) ?? []).flatMap((field, index) =>
      text(field.label) ? [] : [`Field ${index + 1} has no label`],
    );
  }
  if (block.type === 'radio_options' && !text(data.label)) return ['The question has no wording'];
  if (block.type === 'compliance_question' && !text(data.question)) {
    return ['The question has no wording'];
  }
  return [];
}

export function formChecks(blocks: FormBlock[]): FormCheck[] {
  const checks: FormCheck[] = [];
  const answerKeys = new Set(collectAnswerFields(blocks).map((field) => field.key));
  const owners = new Map<string, Owner[]>();

  const where = (block: FormBlock, topId: string) =>
    [blockName(block.type), sectionContext(blocks, topId)].filter(Boolean).join(' · ');
  const add = (kind: string, blockId: string, problem: string, place: string) =>
    checks.push({ id: `${kind}:${blockId}:${checks.length}`, blockId, problem, where: place });

  const visit = (block: FormBlock, topId: string) => {
    const place = where(block, topId);
    for (const problem of unlabelled(block)) add('label', topId, problem, place);

    const rule = activeRule(block);
    if (rule?.conditions.some((condition) => !answerKeys.has(condition.fieldKey))) {
      add('rule', topId, 'Show when asks about a question that is not on this form', place);
    }

    for (const { key, label } of namedKeys(block)) {
      if (RECORD_KEYS.has(key)) continue;
      owners.set(key, [...(owners.get(key) ?? []), { label, blockId: topId, where: place }]);
    }

    if (block.type === 'container') {
      const children = (block.data?.blocks as FormBlock[] | undefined) ?? [];
      if (children.length === 0) add('empty', topId, 'Nothing in this conditional section', place);
      children.forEach((child) => visit(child, topId));
    }
  };

  blocks.forEach((block, index) => {
    if (block.type === 'section_header') {
      const next = blocks.slice(index + 1);
      const end = next.findIndex((b) => b.type === 'section_header');
      const content = (end === -1 ? next : next.slice(0, end)).some(
        (b) => !NOT_CONTENT.has(b.type),
      );
      if (!content) add('empty', block.id, 'Nothing in this section', headingLabel(block));
    }
    visit(block, block.id);
  });

  // One check per set of blocks sharing keys, so a copied grid is one check.
  const shared = new Map<string, { keys: string[]; list: Owner[] }>();
  for (const [key, list] of owners) {
    if (list.length < 2) continue;
    const id = list.map((owner) => owner.blockId).join(' ');
    const group = shared.get(id) ?? { keys: [], list };
    group.keys.push(key);
    shared.set(id, group);
  }
  for (const { keys, list } of shared.values()) {
    const opens = list[list.length - 1].blockId;
    if (keys.length === 1) {
      const count = list.length === 2 ? 'Two' : String(list.length);
      add(
        'key',
        opens,
        `${count} questions save to the same answer key, ${keys[0]}`,
        list.map((owner) => `${owner.label} (${owner.where})`).join('; '),
      );
    } else {
      add(
        'key',
        opens,
        `${keys.length} answer keys are each used more than once: ${joinAnd(keys)}`,
        [...new Set(list.map((owner) => owner.where))].join('; '),
      );
    }
  }
  return checks;
}
