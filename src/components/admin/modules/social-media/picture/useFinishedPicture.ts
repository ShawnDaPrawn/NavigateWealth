/**
 * A picture with its words, kept up to date on a canvas while they are typed,
 * and handed over as a file when it is used.
 */
import { useCallback, useEffect, useState } from 'react';
import { fetchPicture } from '../pictureFile';
import { drawPicture, loadWhiteLogo, picturesFontsReady } from './drawPicture';
import { hasWords, type PictureWords } from './pictureLayout';

interface Loaded {
  url: string;
  picture: ImageBitmap;
  logo: HTMLImageElement | null;
}

export function useFinishedPicture(
  url: string | null,
  size: { width: number; height: number },
  words: PictureWords,
) {
  // State and not a ref: a canvas that is mounted anew is empty and must be painted.
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const withWords = hasWords(words);
  const ready = withWords && loaded?.url === url;
  const needed = withWords && url !== null && loaded?.url !== url && failedUrl !== url;

  useEffect(() => {
    if (!needed || !url) return;
    let wanted = true;
    // Fetched rather than taken from an <img>: a canvas that has drawn a
    // picture from another host cannot be read back.
    Promise.all([fetchPicture(url).then(createImageBitmap), loadWhiteLogo(), picturesFontsReady()])
      .then(([picture, logo]) => wanted && setLoaded({ url, picture, logo }))
      .catch(() => wanted && setFailedUrl(url));
    return () => {
      wanted = false;
    };
  }, [needed, url]);

  const { width, height } = size;
  const { headline, support, logo, at } = words;
  useEffect(() => {
    if (!ready || !loaded || !canvas) return;
    drawPicture(
      canvas,
      loaded.picture,
      { width, height },
      { headline, support, logo, at },
      loaded.logo,
    );
  }, [canvas, ready, loaded, width, height, headline, support, logo, at]);

  /** The finished picture. Without words it is the drawn one, byte for byte. */
  const toBlob = useCallback(async (): Promise<Blob> => {
    if (!url) throw new Error('There is no picture yet.');
    if (!withWords) return fetchPicture(url);
    if (!ready || !canvas) throw new Error('The words are not on the picture yet.');
    return new Promise((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('The picture could not be made.'))),
        'image/jpeg',
        0.92,
      ),
    );
  }, [url, withWords, ready, canvas]);

  return {
    canvasRef: setCanvas,
    /** The canvas is shown in place of the picture. */
    showCanvas: ready,
    /** The words could not be set on this picture. */
    failed: withWords && failedUrl === url && url !== null,
    /** Load the picture again after it failed. */
    retry: () => setFailedUrl(null),
    /** It can be used as it is shown. */
    usable: url !== null && (!withWords || ready),
    toBlob,
  };
}
