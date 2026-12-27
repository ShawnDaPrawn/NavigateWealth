/**
 * Open an envelope's document or its certificate in a new tab.
 *
 * The tab opens with the press and is then sent to the file. Browsers block a
 * tab that a page opens later, once the server has answered.
 */
import { toast } from 'sonner';
import { openDocument } from '../../../../../utils/platform/openDocument';
import { esignApi } from '../api';

/** The server answered, without a link to the file. */
class NoLinkError extends Error {}

async function openFile(
  request: () => Promise<{ url?: string }>,
  fileName: string,
  reason: (error: unknown) => string,
) {
  try {
    await openDocument(async () => {
      const { url } = await request();
      if (!url) throw new NoLinkError();
      return url;
    }, fileName);
  } catch (error) {
    console.error(`Failed to open ${fileName}:`, error);
    toast.error(reason(error));
  }
}

export const openEnvelopeDocument = (envelopeId: string) =>
  openFile(
    () => esignApi.getDocumentUrl(envelopeId),
    'document.pdf',
    (error) =>
      error instanceof NoLinkError
        ? 'Document URL not available'
        : 'Unable to preview document. Please try again.',
  );

export const openEnvelopeCertificate = (envelopeId: string) =>
  openFile(
    () => esignApi.getCertificateUrl(envelopeId),
    'certificate.pdf',
    (error) => {
      if (error instanceof NoLinkError) return 'Certificate not available';
      const { status, message } = (error ?? {}) as { status?: number; message?: string };
      return status === 404 || message?.includes('not found')
        ? 'Completion certificate has not been generated yet'
        : 'Unable to download certificate. Please try again.';
    },
  );
