import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { toast } from 'sonner';
import { api } from '@/utils/api/client';

interface ResidenceProof {
  proofOfResidenceUploaded: true;
  proofOfResidencePath: string;
  proofOfResidenceFileName: string;
}

/** A picked file that was not stored. It is kept, so that it can be sent again. */
export interface UnstoredFile {
  name: string;
  retry: () => void;
}

export type StoreFile = (
  recordId: string,
  file: File,
  onStored: (path: string) => void,
) => Promise<void>;

/**
 * Keep the previous proof intact until private storage confirms the replacement.
 * `storeFile` does the same for the other files on a profile.
 */
export function useProofOfResidenceUpload(
  ownerId: string | undefined,
  onUploaded: (proof: ResidenceProof) => void,
) {
  // By the record each file is for: a newer choice replaces only its own.
  const requests = useRef(new Map<string, AbortController>());
  const [uploading, setUploading] = useState(false);
  const [unstoredFiles, setUnstoredFiles] = useState<Record<string, UnstoredFile>>({});

  /** Give up on what is being stored, and on what was refused: one record's, or all. */
  const cancelUpload = useCallback((recordId?: string) => {
    for (const [id, request] of [...requests.current]) {
      if (recordId !== undefined && id !== recordId) continue;
      request.abort();
      requests.current.delete(id);
    }
    setUploading(requests.current.size > 0);
    setUnstoredFiles((files) =>
      Object.fromEntries(Object.entries(files).filter(([id]) => recordId && id !== recordId)),
    );
  }, []);

  // Invalidate late responses when the profile closes or its owner changes.
  useEffect(() => cancelUpload, [ownerId, cancelUpload]);

  const handleProofOfResidenceUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    event.currentTarget.value = ''; // Permit retrying the same file after an error.
    await storeFile('proof-of-residence', file, (path) =>
      onUploaded({
        proofOfResidenceUploaded: true,
        proofOfResidencePath: path,
        proofOfResidenceFileName: file.name,
      }),
    );
  };

  /** Store a file for one record. `onStored` runs only once storage has it. */
  const storeFile: StoreFile = async (recordId, file, onStored) => {
    if (!ownerId) {
      toast.error('Unable to identify the profile. Please reload and try again.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('File size must be less than 5MB');
      return;
    }
    if (!['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'].includes(file.type)) {
      toast.error('Please upload a PDF, JPG, or PNG file');
      return;
    }

    requests.current.get(recordId)?.abort();
    const controller = new AbortController();
    requests.current.set(recordId, controller);
    setUploading(true);
    setUnstoredFiles(({ [recordId]: _sentAgain, ...others }) => others);
    try {
      const body = new FormData();
      body.append('file', file);
      body.append('userId', ownerId);
      const { success, path } = await api.post<{ success: boolean; path: string }>(
        '/profile/upload',
        body,
        {
          signal: controller.signal,
          retryTransientFailures: false,
        },
      );
      if (controller.signal.aborted) return;
      // The profile route stores each object as <owner>/<timestamp>_<safe name>.
      if (
        success !== true ||
        typeof path !== 'string' ||
        !path.startsWith(ownerId + '/') ||
        !/^[^/]+\/[^/]+$/.test(path) ||
        path.includes('..')
      ) {
        throw new Error('Invalid upload receipt');
      }
      onStored(path);
    } catch {
      if (controller.signal.aborted) return;
      const what = recordId === 'proof-of-residence' ? 'Proof of residence' : file.name;
      toast.error(`${what} upload failed. Please try again.`);
      const retry = () => void storeFile(recordId, file, onStored);
      setUnstoredFiles((files) => ({ ...files, [recordId]: { name: file.name, retry } }));
    } finally {
      if (requests.current.get(recordId) === controller) {
        requests.current.delete(recordId);
        setUploading(requests.current.size > 0);
      }
    }
  };

  return { handleProofOfResidenceUpload, storeFile, unstoredFiles, uploading, cancelUpload };
}
