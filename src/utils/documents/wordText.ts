/**
 * The text of a Word document (.docx), read in the browser.
 *
 * A .docx is a zip with the text in `word/document.xml`. The browser can
 * unpack that by itself, so no library is needed for it.
 */

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
/** The end record is 22 bytes, and a comment of up to 65,535 may follow it. */
const LOOK_BACK = 22 + 65_535;

const DOCUMENT = 'word/document.xml';
const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

/** One file out of a zip; null when it is not in there. */
async function unpack(zip: ArrayBuffer, wanted: string): Promise<string | null> {
  const view = new DataView(zip);
  let end = zip.byteLength - 22;
  const first = Math.max(0, zip.byteLength - LOOK_BACK);
  while (end >= first && view.getUint32(end, true) !== END_OF_DIRECTORY) end -= 1;
  if (end < first) return null;
  const files = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  for (let n = 0; n < files && view.getUint32(at, true) === DIRECTORY_ENTRY; n += 1) {
    const packed = view.getUint16(at + 10, true) !== 0;
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(zip, at + 46, nameLength));
    if (name === wanted) {
      const local = view.getUint32(at + 42, true);
      const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const bytes = new Blob([new Uint8Array(zip, from, size)]);
      const plain = packed
        ? bytes.stream().pipeThrough(new DecompressionStream('deflate-raw'))
        : bytes.stream();
      return new Response(plain).text();
    }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return null;
}

/** What a paragraph says: its texts, with tabs and line breaks where they stand. */
function paragraphText(paragraph: Element): string {
  let text = '';
  for (const node of paragraph.getElementsByTagNameNS(WORD, '*')) {
    if (node.localName === 't') text += node.textContent ?? '';
    else if (node.localName === 'tab') text += ' ';
    else if (node.localName === 'br' || node.localName === 'cr') text += '\n';
  }
  return text;
}

/** Empty when it is not a Word document, or has no text. */
export async function wordToText(file: Blob): Promise<string> {
  const xml = await unpack(await file.arrayBuffer(), DOCUMENT);
  if (!xml) return '';
  const body = new DOMParser()
    .parseFromString(xml, 'application/xml')
    .getElementsByTagNameNS(WORD, 'body')[0];
  if (!body) return '';
  const lines = (parent: Element): string[] =>
    [...parent.children].flatMap((node) => {
      if (node.namespaceURI !== WORD) return [];
      if (node.localName === 'p') return [paragraphText(node)];
      // A table row reads as one line: "Premium | R1 480.50".
      if (node.localName === 'tr') {
        const cells = [...node.children].filter(({ localName }) => localName === 'tc');
        return [cells.map((cell) => lines(cell).join(' ').trim()).join(' | ')];
      }
      return lines(node);
    });
  return lines(body).join('\n');
}
