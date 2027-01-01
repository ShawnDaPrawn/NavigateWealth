/**
 * A generated picture as a file: what it is called, and saving it.
 *
 * The name takes its extension from where the picture is stored: new pictures
 * are JPEG, those drawn before 2027 are PNG.
 */
export function pictureFilename(name: string, storagePath: string): string {
  const extension = /\.(jpe?g|png|webp)$/i.exec(storagePath)?.[1].toLowerCase() ?? 'jpg';
  return `navigate-wealth-${name}.${extension}`;
}

/** Hand a picture to the browser's downloads. */
export function saveFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Fetch a picture. Throws when its link no longer works, which `fetch` does not. */
export async function fetchPicture(signedUrl: string): Promise<Blob> {
  const response = await fetch(signedUrl);
  if (!response.ok) throw new Error(`The picture could not be read (${response.status})`);
  return response.blob();
}
