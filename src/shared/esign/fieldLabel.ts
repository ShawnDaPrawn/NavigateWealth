/** What each kind of field on a document is called. */
const KINDS: Record<string, string> = {
  signature: 'Signature',
  initials: 'Initials',
  text: 'Text',
  date: 'Date',
  checkbox: 'Checkbox',
  attachment: 'Attachment',
  auto_date: 'Date signed',
  dropdown: 'Dropdown',
  radio: 'Radio buttons',
  note: 'Note',
};

/**
 * What a placed field is called, to whoever prepares the document and to its
 * signers: the name it was given when it was placed ("ID number"), or else its
 * kind ("Date signed", never the stored code).
 */
export function fieldLabel(field: { type: string; metadata?: object }): string {
  const given = (field.metadata as { label?: unknown } | undefined)?.label;
  return (typeof given === 'string' && given.trim()) || (KINDS[field.type] ?? 'Field');
}
