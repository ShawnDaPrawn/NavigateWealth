import type { Quill } from 'react-quill-new';
import { toast } from 'sonner';
import { communicationApi } from './api';

/** The email's text column is about this wide; an image never prints wider. */
const DISPLAY_WIDTH = 560;
/** Twice the printed width, so it is sharp on a phone. */
const MAX_WIDTH = DISPLAY_WIDTH * 2;

export const COMPOSER_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

/** The image at email size, and the width to print it at. */
export async function prepareEmailImage(file: File): Promise<{ file: File; width: number }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const width = Math.min(bitmap.width, DISPLAY_WIDTH);
    // A GIF may be animated and a canvas keeps one frame. Email needs PNG or
    // JPEG for the rest: Outlook does not draw WebP.
    if (file.type === 'image/gif') return { file, width };
    if (bitmap.width <= MAX_WIDTH && file.type !== 'image/webp' && file.size < 500_000) {
      return { file, width };
    }
    const scale = Math.min(1, MAX_WIDTH / bitmap.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image processing is not supported in this browser');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Could not process image'))),
        type,
        0.85,
      ),
    );
    const name = file.name.replace(/\.\w+$/, '') + (type === 'image/jpeg' ? '.jpg' : '.png');
    return { file: new File([blob], name, { type }), width };
  } finally {
    bitmap.close();
  }
}

const IMAGE_FAILED = 'Could not add the image. Try again, or use a PNG or JPEG.';

/** Store an image and say where it is and how wide to print it. */
async function storeImage(original: File): Promise<{ url: string; width: number }> {
  const { file, width } = await prepareEmailImage(original);
  const { url } = await communicationApi.uploadFile(file);
  if (!url) throw new Error('The upload returned no address for the image');
  return { url, width };
}

function insertStoredImage(quill: Quill, index: number, image: { url: string; width: number }) {
  quill.insertEmbed(index, 'image', image.url, 'user');
  quill.formatText(index, 1, 'width', String(image.width), 'user');
}

/**
 * Put picked, pasted or dropped images into the message as links to a stored
 * file. Quill's own handler writes the whole file into the HTML as text: a
 * phone photo made the message 5 MB, every keystroke re-rendered all of it,
 * and Gmail does not show images sent that way.
 */
export async function insertEmailImages(
  quill: Quill,
  range: { index: number; length: number },
  files: File[],
): Promise<void> {
  const toastId = toast.loading(files.length > 1 ? 'Adding images' : 'Adding image');
  try {
    const images = await Promise.all(files.map(storeImage));
    // The message may have been edited while the upload ran.
    let index = Math.min(range.index, quill.getLength() - 1);
    for (const image of images) insertStoredImage(quill, index++, image);
    quill.setSelection(index, 0, 'silent');
    toast.success(files.length > 1 ? 'Images added' : 'Image added', { id: toastId });
  } catch (error) {
    console.error('Failed to add image', error);
    toast.error(IMAGE_FAILED, { id: toastId });
  }
}

/** The first image whose file is written into the message itself, if any. */
function findEmbeddedImage(quill: Quill): { index: number; src: string } | null {
  let index = 0;
  for (const { insert } of quill.getContents().ops) {
    if (typeof insert === 'string') {
      index += insert.length;
      continue;
    }
    if (typeof insert?.image === 'string' && insert.image.startsWith('data:')) {
      return { index, src: insert.image };
    }
    index += 1;
  }
  return null;
}

function fileFromDataUrl(src: string): File {
  const [head, data] = src.split(',');
  const type = head.slice('data:'.length).split(';')[0];
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  return new File([bytes], `pasted-image.${type.split('/')[1]}`, { type });
}

/**
 * Store the images that came inside pasted text, and link to them where they
 * stand. Quill hands only picked and dropped files to the uploader; these it
 * leaves in the HTML, where one photo makes the message too large to send. An
 * image that cannot be stored is taken out, and the admin is told.
 */
export async function storeEmbeddedImages(quill: Quill): Promise<void> {
  if (!findEmbeddedImage(quill)) return;
  const toastId = toast.loading('Adding images');
  let failed = false;
  for (let found = findEmbeddedImage(quill); found; found = findEmbeddedImage(quill)) {
    const { src } = found;
    const stored = await Promise.resolve(src)
      .then(fileFromDataUrl)
      .then(storeImage)
      .catch((error: unknown) => {
        console.error('Failed to store a pasted image', error);
        failed = true;
        return null;
      });
    // The message may have been edited while the upload ran.
    const now = findEmbeddedImage(quill);
    if (now?.src !== src) continue;
    quill.deleteText(now.index, 1, 'user');
    if (stored) insertStoredImage(quill, now.index, stored);
  }
  if (failed) toast.error(IMAGE_FAILED, { id: toastId });
  else toast.success('Images added', { id: toastId });
}
