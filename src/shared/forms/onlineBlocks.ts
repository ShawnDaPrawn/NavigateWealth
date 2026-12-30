/**
 * Which parts of a form can be filled in or read online: on a form's page in the
 * admin (InteractiveFormRenderer) and on the page a client opens from a link
 * (RequestCompletionBlocks). Both draw the same ones; the others only print.
 */
export const DRAWN_ONLINE: ReadonlySet<string> = new Set([
  'text',
  'fine_print',
  'smart_clause',
  'section_header',
  'field_grid',
  'radio_options',
  'checkbox_table',
  'table',
  'compliance_question',
  'signature',
  'instructional_callout',
  'spacer',
  'page_break',
  'container',
  'repeater',
]);

interface Part {
  type: string;
  data?: Record<string, unknown>;
}

/**
 * The kinds of block that somebody who opens this form from a link does not get
 * to see, each once. The office's own checks are not for them anyway.
 */
export function leftOutOnline(blocks: readonly Part[]): string[] {
  const kinds = blocks.flatMap(({ type, data }) =>
    type === 'container' ? leftOutOnline((data?.blocks as Part[] | undefined) ?? []) : [type],
  );
  return [...new Set(kinds)].filter((kind) => !DRAWN_ONLINE.has(kind) && kind !== 'office_use');
}
