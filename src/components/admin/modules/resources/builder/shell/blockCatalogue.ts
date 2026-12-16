/**
 * The builder's words for its blocks: the groups the Add rail shows, each
 * block's plain name and a line on what it is for, and a one-line summary of
 * a placed block for the Outline. The registry keeps each block's code; this
 * keeps how the builder talks about it.
 */
import { BLOCK_REGISTRY, type BlockDefinition } from '../registry';
import type { BlockType, FieldGridItem, FormBlock } from '../types';
import { activeRule, collectAnswerFields } from '@/shared/forms/blockVisibility';

type Category = BlockDefinition['category'];

/** The Add rail's groups, in order, named by what an adviser is adding. */
export const BLOCK_GROUPS: { category: Category; name: string }[] = [
  { category: 'data_entry', name: 'Questions' },
  { category: 'client_data', name: 'Client record' },
  { category: 'layout', name: 'Layout' },
  { category: 'content', name: 'Text' },
  { category: 'tables', name: 'Tables' },
  { category: 'signatures', name: 'Signing' },
  { category: 'compliance', name: 'Compliance' },
  { category: 'admin', name: 'Office' },
];

const WORDS: Partial<Record<BlockType, { name: string; hint: string }>> = {
  field_grid: {
    name: 'Details grid',
    hint: 'Questions with an answer box each, two to four across',
  },
  radio_options: { name: 'Single choice', hint: 'One answer from a list' },
  checkbox_table: { name: 'Tick grid', hint: 'Rows of tick boxes under column headings' },
  comb_input: { name: 'Character boxes', hint: 'One box per character, for ID and tax numbers' },
  client_summary: {
    name: 'Client summary',
    hint: 'The client’s details, filled in from the record',
  },
  address_block: { name: 'Address', hint: 'Physical and postal address' },
  bank_details: { name: 'Bank details', hint: 'For debit orders and payouts' },
  section_header: { name: 'Section heading', hint: 'The numbered bar that starts a section' },
  container: { name: 'Conditional section', hint: 'Blocks shown only when an answer matches' },
  page_break: { name: 'Page break', hint: 'Start a new page' },
  spacer: { name: 'Space or line', hint: 'Room between blocks, or a rule across the page' },
  text: { name: 'Text', hint: 'Paragraphs, lists and disclaimers' },
  instructional_callout: { name: 'Note', hint: 'An instruction or warning, set apart' },
  fine_print: { name: 'Fine print', hint: 'Small text in columns' },
  image_asset: { name: 'Image', hint: 'A logo or diagram' },
  table: { name: 'Table', hint: 'Rows and columns of client data' },
  repeater: { name: 'Repeating rows', hint: 'A table that takes as many rows as needed' },
  beneficiary_table: { name: 'Beneficiaries', hint: 'Who is nominated, and their share' },
  financial_table: { name: 'Assets and liabilities', hint: 'Amounts with totals' },
  signature: { name: 'Signatures', hint: 'Signature, name and date boxes' },
  non_breaking_signature: {
    name: 'Signatures kept together',
    hint: 'Never split across two pages',
  },
  witness_signature: { name: 'Witnessed signature', hint: 'The signatory and two witnesses' },
  clause_initial: { name: 'Initial here', hint: 'Wording with a box for initials' },
  compliance_question: { name: 'Yes or no question', hint: 'With room for details when needed' },
  risk_profile: { name: 'Risk profile', hint: 'Where the client sits on the risk scale' },
  smart_clause: { name: 'Clause', hint: 'A numbered clause that can use client details' },
  office_use: { name: 'For office use', hint: 'Internal checks, not for the client' },
};

/** The builder's name for a block type. */
export function blockName(type: BlockType | string): string {
  return WORDS[type as BlockType]?.name ?? BLOCK_REGISTRY[type]?.label ?? type;
}

/** What a block type is for, in one line. */
export function blockHint(type: BlockType | string): string {
  return WORDS[type as BlockType]?.hint ?? BLOCK_REGISTRY[type]?.description ?? '';
}

export interface CatalogueGroup {
  name: string;
  blocks: BlockDefinition[];
}

/** The Add rail's groups, filtered by a search over names and hints. */
export function blockCatalogue(query = ''): CatalogueGroup[] {
  const needle = query.trim().toLowerCase();
  const all = Object.values(BLOCK_REGISTRY);
  return BLOCK_GROUPS.map(({ category, name }) => ({
    name,
    blocks: all.filter((def) => {
      if ((def.category || 'admin') !== category) return false;
      if (!needle) return true;
      return [blockName(def.type), blockHint(def.type), def.label, name]
        .join(' ')
        .toLowerCase()
        .includes(needle);
    }),
  })).filter((group) => group.blocks.length > 0);
}

function plain(html: unknown): string {
  return String(html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The first sentence of a paragraph, so a long clause stays a line or two. */
function firstSentence(text: string): string {
  const end = text.search(/[.!?](\s|$)/);
  return end === -1 ? text : text.slice(0, end + 1);
}

function listOf(labels: string[]): string {
  const named = labels.map((l) => l.trim()).filter(Boolean);
  if (named.length <= 3) return named.join(', ');
  return `${named.slice(0, 3).join(', ')} and ${named.length - 3} more`;
}

/** What a placed block says, in a line, for the Outline. Empty when it says nothing. */
export function blockSummary(block: FormBlock): string {
  const data = block.data ?? {};
  switch (block.type) {
    case 'section_header':
      return plain(data.title);
    case 'field_grid':
      return listOf(((data.fields as { label?: string }[]) ?? []).map((f) => f.label ?? ''));
    case 'radio_options':
      return plain(data.label);
    case 'compliance_question':
      return plain(data.question);
    case 'signature':
    case 'non_breaking_signature':
      return listOf(((data.signatories as { label?: string }[]) ?? []).map((s) => s.label ?? ''));
    case 'container': {
      const count = ((data.blocks as FormBlock[]) ?? []).length;
      return `${count} block${count === 1 ? '' : 's'} inside`;
    }
    case 'text':
    case 'fine_print':
    case 'smart_clause':
    case 'clause_initial':
    case 'instructional_callout':
      return firstSentence(plain(data.content ?? data.text ?? data.title));
    default:
      return plain(data.title ?? data.label);
  }
}

/** A section heading's number as the page shows it, or none. */
export function sectionNumberOf(block: FormBlock): string {
  return block.type === 'section_header' ? plain(block.data?.number).replace(/\.$/, '') : '';
}

/** A section heading as a place: "Section 2 · Personal details". */
export function headingLabel(heading: FormBlock): string {
  const number = sectionNumberOf(heading);
  return [number ? `Section ${number}` : 'Section', blockSummary(heading)]
    .filter(Boolean)
    .join(' · ');
}

/** Where a block sits, for the inspector: "Section 2 · Personal details". */
export function sectionContext(blocks: FormBlock[], id: string): string {
  const index = blocks.findIndex((b) => b.id === id);
  for (let i = index - 1; i >= 0; i -= 1) {
    if (blocks[i].type === 'section_header') return headingLabel(blocks[i]);
  }
  return '';
}

/** What the form holds, counted across sections. */
export function formCounts(blocks: FormBlock[]) {
  const flat: FormBlock[] = [];
  const walk = (list: FormBlock[]) =>
    list.forEach((b) => {
      flat.push(b);
      if (b.type === 'container' && Array.isArray(b.data.blocks))
        walk(b.data.blocks as FormBlock[]);
    });
  walk(blocks);
  const gridFields = flat
    .filter((b) => b.type === 'field_grid')
    .flatMap((b) => (b.data.fields as FieldGridItem[] | undefined) ?? []);
  return {
    sections: flat.filter((b) => b.type === 'section_header').length,
    questions: collectAnswerFields(blocks).length,
    required: gridFields.filter((f) => f.required).length,
    pages: blocks.filter((b) => b.type === 'page_break').length + 1,
    rules: flat.filter((b) => !!activeRule(b)).length,
  };
}
