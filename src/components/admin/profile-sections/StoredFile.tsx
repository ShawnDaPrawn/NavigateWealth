import { Download, Eye } from 'lucide-react';
import { toast } from 'sonner';
import type { UnstoredFile } from '../../../hooks/useProofOfResidenceUpload';
import { FILE_NOT_STORED, isStoredFile } from '../../../shared/client-profile';
import { api } from '../../../utils/api/client';
import { openDocument } from '../../../utils/platform/openDocument';
import { Button } from '../../ui/button';

interface StoredFileActionsProps {
  clientId: string | undefined;
  /** The document or bank account that holds the file, or `proof-of-residence`. */
  recordId: string;
  path: unknown;
  fileName: string | undefined;
}

/** Open the file on a profile record, or say that it was never stored. */
export function StoredFileActions({ clientId, recordId, path, fileName }: StoredFileActionsProps) {
  if (!isStoredFile(path)) return <p className="text-xs text-orange-600">{FILE_NOT_STORED}</p>;

  const name = fileName || 'document';
  const open = async (download: boolean) => {
    try {
      await openDocument(async () => {
        const { url } = await api.get<{ url: string }>(
          `/profile/stored-file/${clientId}/${encodeURIComponent(recordId)}`,
        );
        // Storage sends the file as a download when the link names it.
        return download ? `${url}&download=${encodeURIComponent(name)}` : url;
      }, name);
    } catch {
      toast.error('The file could not be opened. Save any changes, then try again.');
    }
  };

  return (
    <div className="flex gap-2 flex-shrink-0 flex-wrap">
      <Button variant="outline" size="sm" onClick={() => open(false)}>
        <Eye className="h-4 w-4 mr-1.5" />
        View
      </Button>
      <Button variant="outline" size="sm" onClick={() => open(true)}>
        <Download className="h-4 w-4 mr-1.5" />
        Download
      </Button>
    </div>
  );
}

/** A picked file that was not stored, and a way to send it again. */
export function UnstoredFileNotice({ file }: { file: UnstoredFile | undefined }) {
  if (!file) return null;
  return (
    <p role="alert" className="text-xs text-red-600">
      {file.name} was not stored.
      <Button variant="link" size="sm" onClick={file.retry}>
        Try again
      </Button>
    </p>
  );
}
