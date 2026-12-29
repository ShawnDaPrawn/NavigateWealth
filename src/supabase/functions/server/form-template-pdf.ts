/**
 * A provider's PDF form: the boxes on it, and a copy with a client's details
 * written into them.
 */

import {
  PDFButton,
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFSignature,
  PDFTextField,
} from 'npm:pdf-lib@1.17.1';
import type { PDFField } from 'npm:pdf-lib@1.17.1';
import { FnaIntakeError } from './fna-intake-errors.ts';
import { isLockedPdf } from './pdf-password.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { sameAnswer } from '../../../shared/client-profile/profileAnswers.ts';
import { autoMapTemplateFields } from '../../../shared/form-prefill/template-field-mapping.ts';
import type { FormTemplateField, PrefillMatch } from '../../../shared/form-prefill/types.ts';
import { pdfLetters } from '../../../shared/formatting/pdfLetters.ts';

const log = createModuleLogger('form-template-pdf');

/** The uploaded file's bytes. Throws, in words, for a file no form can be made of. */
export function readUploadedForm(base64Content: string): Uint8Array {
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(base64Content), (char) => char.charCodeAt(0));
  } catch {
    throw new FnaIntakeError('The file did not arrive whole. Upload it again.', 400);
  }
  assertCanBeFilled(bytes);
  return bytes;
}

function assertCanBeFilled(bytes: Uint8Array): void {
  const text = new TextDecoder('latin1').decode(bytes);
  // Readers take a file whose first line stands anywhere in its first kilobyte.
  if (!text.slice(0, 1024).includes('%PDF-')) {
    throw new FnaIntakeError('This file is not a PDF.', 400);
  }
  // Many providers lock their forms against changes. Its boxes came out with
  // garbled names, and the filled copy was a file nobody could open.
  if (isLockedPdf(text)) {
    throw new FnaIntakeError(
      'This PDF is locked against changes, so nothing can be filled in on it. Unlock it with the PDF Decryptor (Resources, Tools), and upload the unlocked copy.',
      400,
    );
  }
}

/** The boxes a value can be written into, those that say what they ask for linked. */
export async function boxesOf(bytes: Uint8Array): Promise<FormTemplateField[]> {
  try {
    const pdf = await PDFDocument.load(bytes);
    const boxes = pdf
      .getForm()
      .getFields()
      .filter((box) => !(box instanceof PDFButton || box instanceof PDFSignature))
      .map((box, index) => ({
        id: `field_${index}`,
        name: box.getName(),
        label: box.getName().replace(/[_\-.]+/g, ' '),
        type: kindOf(box),
      }));
    return autoMapTemplateFields(boxes).fields;
  } catch (error) {
    log.warn('PDF field extraction failed', { error: String(error) });
    return [];
  }
}

function kindOf(box: PDFField): FormTemplateField['type'] {
  if (box instanceof PDFTextField) return 'text';
  return box instanceof PDFCheckBox ? 'checkbox' : 'unknown';
}

/** Writes a value into a box. A box that cannot take it stays as it is. */
function write(box: PDFField | undefined, value: unknown): boolean {
  try {
    if (box instanceof PDFTextField) {
      // Throws when the box holds fewer characters: half an ID number is none.
      box.setText(pdfLetters(String(value)));
      return true;
    }
    if (box instanceof PDFCheckBox) {
      if (/^(true|yes|1)$/i.test(String(value))) box.check();
      else if (/^(false|no|0)$/i.test(String(value))) box.uncheck();
      else return false;
      return true;
    }
    if (
      box instanceof PDFRadioGroup ||
      box instanceof PDFDropdown ||
      box instanceof PDFOptionList
    ) {
      const option = box.getOptions().find((offered) => sameAnswer(offered, value));
      if (option === undefined) return false;
      box.select(option);
      return true;
    }
  } catch (error) {
    log.warn('A box of a form did not take its value', { error: String(error) });
  }
  return false;
}

export async function fillBoxes(
  bytes: Uint8Array,
  fields: FormTemplateField[],
  matches: PrefillMatch[],
): Promise<{ filledBytes: Uint8Array; filledFields: string[]; unresolvedFields: string[] }> {
  assertCanBeFilled(bytes);
  const pdf = await PDFDocument.load(bytes);
  const form = pdf.getForm();
  const values = new Map(matches.map((match) => [match.formField, match.proposedValue]));

  const filledFields: string[] = [];
  const unresolvedFields: string[] = [];
  for (const { name } of fields) {
    const filled = values.has(name) && write(form.getFieldMaybe(name), values.get(name));
    (filled ? filledFields : unresolvedFields).push(name);
  }
  return { filledBytes: await pdf.save(), filledFields, unresolvedFields };
}
