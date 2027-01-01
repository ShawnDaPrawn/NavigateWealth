/**
 * A file an adviser adds to a record, made ready to send: its text is read here,
 * in the browser, and goes along with it. A scan or a photo has no text; it is
 * kept with the record and the assistant is not told what it says.
 */
import { normaliseExtractedText, pdfToText } from '../../../../../utils/documents/pdfText';
import { wordToText } from '../../../../../utils/documents/wordText';
import { logger } from '../../../../../utils/logger';

const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** By the end of the name: Windows does not always say what kind a file is. */
const KINDS: Record<string, string> = {
  pdf: 'application/pdf',
  docx: WORD,
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
};

export const SOURCE_ACCEPT = Object.keys(KINDS)
  .map((ending) => `.${ending}`)
  .join(',');

/** As the `advice-records` function has it. */
const MAX_BYTES = 15 * 1024 * 1024;

const kindOf = (file: File) => KINDS[file.name.split('.').pop()?.toLowerCase() ?? ''];

/** Why a file cannot be added; null when it can. */
export function sourceProblem(file: File): string | null {
  if (!kindOf(file)) {
    return /\.doc$/i.test(file.name)
      ? `${file.name} is an old Word file. Save it as .docx or PDF first.`
      : `${file.name} is not a PDF, a Word document or a picture.`;
  }
  if (file.size === 0) return `${file.name} is empty.`;
  if (file.size > MAX_BYTES) return `${file.name} is larger than 15 MB.`;
  return null;
}

export async function readSource(file: File): Promise<{ file: File; text: string }> {
  const type = kindOf(file);
  let text = '';
  try {
    if (type === KINDS.pdf) ({ text } = await pdfToText(file));
    else if (type === WORD) text = await wordToText(file);
  } catch (error) {
    // A locked or damaged file is kept as it is, and shown as one without text.
    logger.error('A file for a Record of Advice could not be read', error);
  }
  return {
    file: file.type === type ? file : new File([file], file.name, { type }),
    text: normaliseExtractedText(text),
  };
}
