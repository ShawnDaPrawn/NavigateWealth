import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { toast } from 'sonner';
import { api } from '@/utils/api/client';

interface ResidenceProof {
  proofOfResidenceUploaded: true;
  proofOfResidencePath: string;
  proofOfResidenceFileName: string;
}

/** Keep the previous proof intact until private storage confirms the replacement. */
export function useProofOfResidenceUpload(
  ownerId: string | undefined,
  onUploaded: (proof: ResidenceProof) => void,
) {
  const request = useRef<AbortController | null>(null);
  const [uploading, setUploading] = useState(false);

  const cancelUpload = useCallback(() => {
    request.current?.abort();
    request.current = null;
    setUploading(false);
  }, []);

  // Invalidate late responses when the profile closes or its owner changes.
  useEffect(() => {
    setUploading(false);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [ownerId]);

  const handleProofOfResidenceUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    event.currentTarget.value = ''; // Permit retrying the same file after an error.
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

    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setUploading(true);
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
      onUploaded({
        proofOfResidenceUploaded: true,
        proofOfResidencePath: path,
        proofOfResidenceFileName: file.name,
      });
    } catch {
      if (!controller.signal.aborted)
        toast.error('Proof of residence upload failed. Please try again.');
    } finally {
      if (request.current === controller) {
        request.current = null;
        setUploading(false);
      }
    }
  };

  return { handleProofOfResidenceUpload, uploading, cancelUpload };
}
