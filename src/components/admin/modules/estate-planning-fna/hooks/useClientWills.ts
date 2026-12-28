import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../../../utils/api';

export interface WillSummary {
  id: string;
  clientId: string;
  clientName: string;
  type: 'last_will' | 'living_will';
  status: 'draft' | 'published' | 'finalized' | 'signed' | 'archived';
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
  publishedBy?: string;
  finalizedAt?: string;
  finalizedBy?: string;
  signedDocumentPath?: string;
  signedDocumentFileName?: string;
  signedDocumentFileSize?: number;
  signedAt?: string;
  signedBy?: string;
  version: string;
  createdBy?: string;
  /** The name behind `createdBy`, which holds a sign-in id. */
  createdByName?: string;
  /** What the will says: the form's answers, or a text (see `writtenWill`). */
  data?: unknown;
}

const time = (will: WillSummary) => new Date(will.updatedAt).getTime();

/**
 * A client's wills, the most recent first, and why they could not be loaded.
 * That is not "none": somebody told that a client has no will may draft a
 * second one.
 */
export function useClientWills(clientId: string) {
  const [wills, setWills] = useState<WillSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const newest = useRef(0);

  const loadWills = useCallback(async (): Promise<void> => {
    // Only the newest load fills the list: the client may have changed meanwhile.
    const load = ++newest.current;
    setIsLoading(true);
    let list: WillSummary[] = [];
    let reason: string | null = null;
    try {
      const result = await api.get<{ success?: boolean; data?: WillSummary[]; error?: string }>(
        `/estate-planning-fna/wills/client/${clientId}`,
      );
      if (!result.success) throw new Error(result.error || 'The server refused the list');
      list = [...(result.data ?? [])].sort((a, b) => time(b) - time(a));
    } catch (failure) {
      console.error('The wills could not be loaded:', failure);
      reason = failure instanceof Error ? failure.message : 'Unknown error';
    }
    if (load !== newest.current) return;
    setWills(list);
    setError(reason);
    setIsLoading(false);
  }, [clientId]);

  useEffect(() => {
    void loadWills();
  }, [loadWills]);

  return { wills, setWills, isLoading, error, loadWills };
}
