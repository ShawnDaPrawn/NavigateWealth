/**
 * The key each answer on a built form is saved under. A question with a key
 * of its own uses it; one without gets a key made from its block's id.
 *
 * The fill renderers (Type answers on a form's page, the client's request page)
 * write answers under these keys and the printed form reads them back, so an
 * answer given in one is printed by the other. Pure: no React, no I/O.
 */

interface KeyedBlock {
  id: string;
  data?: Record<string, unknown>;
}

function own(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** A details grid's question: its key, or field_<block>_<n>. */
export function gridAnswerKey(blockId: string, field: { key?: unknown }, index: number): string {
  return own(field.key) || `field_${blockId}_${index}`;
}

/** A choice of options: its key, or radio_<block>. */
export function choiceAnswerKey(block: KeyedBlock): string {
  return own(block.data?.key) || `radio_${block.id}`;
}

/** A yes or no question: its key, or comp_<block>. */
export function yesNoAnswerKey(block: KeyedBlock): string {
  return own(block.data?.key) || `comp_${block.id}`;
}

/** The details given with a yes or no answer. */
export function yesNoDetailsKey(block: KeyedBlock): string {
  return `${yesNoAnswerKey(block)}_details`;
}

/** One box of a tick grid, by row and column: chk_<block>_<row>_<column>. */
export function tickAnswerKey(blockId: string, row: number, column: number): string {
  return `chk_${blockId}_${row}_${column}`;
}

/** A signatory's signature: its key, or sig_<block>_<n>. */
export function signatureAnswerKey(
  blockId: string,
  signatory: { key?: unknown },
  index: number,
): string {
  return own(signatory.key) || `sig_${blockId}_${index}`;
}
