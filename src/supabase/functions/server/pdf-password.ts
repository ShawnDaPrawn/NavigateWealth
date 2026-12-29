/**
 * Does a PDF need a password before it can be opened?
 *
 * WHY "TO OPEN" AND NOT "ENCRYPTED"
 * ---------------------------------
 * Many provider PDFs are encrypted with only an owner password: anyone can
 * open and read them, and the encryption just restricts printing or copying.
 * OpenAI reads those. A PDF with a user password (a password to OPEN it, often
 * the client's ID number on a provider quote) it rejects outright, as "badly
 * formatted or corrupted". Both behaviours were checked live on 2026-12-11. So
 * a plain "/Encrypt is present" test would wrongly skip readable files: the
 * question is whether an empty password opens it, which is what a PDF reader
 * answers. pdfjs is that reader, and it already runs in this function for the
 * e-sign field scan and linked knowledge PDFs.
 *
 * FAILS OPEN. Anything other than a clear password refusal (a parse error, the
 * library failing to load) answers false: the file is sent as before, and if
 * the provider rejects it the summariser's retry ladder still handles it. This
 * check can only ever save a doomed request, never cost a good one.
 */

/** The slice of pdfjs this module uses. */
interface PdfJs {
  getDocument(params: { data: Uint8Array; isEvalSupported: boolean }): {
    promise: Promise<{ destroy(): Promise<void> }>;
  };
}

export type PdfJsLoader = () => Promise<PdfJs>;

/** Same pdfjs build the e-sign field scan and kb-link fetcher load. */
const loadPdfJs: PdfJsLoader = async () =>
  // deno-lint-ignore no-explicit-any
  (await import('npm:pdfjs-dist@4.8.69/legacy/build/pdf.mjs')) as any;

/** pdfjs's error for "this document needs a password". */
function isPasswordError(error: unknown): boolean {
  return Boolean(
    error &&
    typeof error === 'object' &&
    (error as { name?: unknown }).name === 'PasswordException',
  );
}

/** True only when the PDF cannot be opened without a password. */
export async function needsPasswordToOpen(
  bytes: ArrayBuffer,
  load: PdfJsLoader = loadPdfJs,
): Promise<boolean> {
  try {
    const pdfjs = await load();
    // A copy: pdfjs may transfer (detach) the buffer it is given, and the
    // caller still needs these bytes to send them on.
    const data = new Uint8Array(bytes.slice(0));
    const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
    await doc.destroy().catch(() => {});
    return false;
  } catch (error) {
    return isPasswordError(error);
  }
}

/**
 * Whether a PDF is locked at all, be it only against changes: pdf-lib cannot
 * write into it, and saves a broken file. `text` is the file read as latin1,
 * one character for each byte.
 */
export function isLockedPdf(text: string): boolean {
  return /\/Encrypt\s*(?:\d+\s+\d+\s+R|<<)/.test(text);
}
