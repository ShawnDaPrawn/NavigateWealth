/**
 * The text of a file, whatever alphabet it was saved in. Excel and Notepad on
 * Windows often save one in the Windows alphabet. Read as UTF-8, every accented
 * letter in it is lost: "André" becomes "Andr\uFFFD", in a signer's name, on a
 * screening list and in a password alike.
 */
export function textOf(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  const text = new TextDecoder().decode(bytes);
  // Of a text in the Windows alphabet nearly every accented letter is lost; of a
  // UTF-8 file that is damaged somewhere, only that spot.
  let lost = 0;
  let read = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0xfffd) lost += 1;
    else if (code > 0x7f) read += 1;
  }
  return lost > read ? new TextDecoder('windows-1252').decode(bytes) : text;
}

/** The text of a file that a person chose. */
export async function fileText(file: Blob): Promise<string> {
  return textOf(new Uint8Array(await file.arrayBuffer()));
}
