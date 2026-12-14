/** Some mobile browsers offer Web Share but reject .vcf attachments. */
export function contactShareData(file: File, text: string): ShareData | undefined {
  if (typeof navigator.share !== 'function') return;
  try {
    if (navigator.canShare?.({ files: [file] })) return { files: [file] };
    if (!navigator.canShare || navigator.canShare({ text })) return { text };
  } catch {
    // A restricted WebView can deny even the capability check.
  }
}

/** Call from the user gesture. Cancelling must never start a second share or download. */
export async function shareContact(data: ShareData) {
  try {
    await navigator.share(data);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    throw error;
  }
}
