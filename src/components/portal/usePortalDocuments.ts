import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { openDocument } from '../../utils/platform/openDocument';
import { api } from '../../utils/api';
import { clientKeys } from '../../utils/queryKeys';

export interface DocumentItem {
  id: string;
  type: 'document' | 'link';
  title: string;
  uploadDate: string;
  productCategory: string;
  packId?: string;
  packTitle?: string;
  fileName?: string;
  fileSize?: number;
  url?: string;
  status?: 'new' | 'viewed';
  isFavourite?: boolean;
  description?: string;
  policyNumber?: string;
}

export function usePortalDocuments(userId: string, active: boolean) {
  const path = `/documents/${encodeURIComponent(userId)}`;
  const client = useQueryClient();
  const query = useQuery({
    queryKey: clientKeys.documents(userId),
    enabled: !!userId && active,
    retry: false, // The shared API client retries transient errors and refreshes the session.
    staleTime: 0,
    gcTime: 0,
    meta: { persist: false },
    queryFn: async () => {
      const { documents } = await api.get<{ documents: DocumentItem[] }>(path);
      return documents.sort((a, b) => Date.parse(b.uploadDate) - Date.parse(a.uploadDate));
    },
  });

  async function handleDownload(doc: DocumentItem) {
    try {
      if (doc.type === 'link') {
        if (!doc.url || !/^https?:\/\//i.test(doc.url.trim())) throw new Error('Invalid link');
        window.open(doc.url, '_blank', 'noopener,noreferrer');
        return true;
      }
      return await openDocument(async () => {
        const { url } = await api.get<{ url: string }>(
          `${path}/${encodeURIComponent(doc.id)}/download`,
        );
        return url;
      }, doc.fileName || doc.title);
    } catch {
      toast.error('Could not open the document. Please try again.');
      return false;
    }
  }

  async function updateDocument(
    id: string,
    patch: { isFavourite: boolean } | { status: 'viewed' },
  ) {
    const queryKey = clientKeys.documents(userId);
    try {
      await api.patch(`${path}/${encodeURIComponent(id)}`, patch);
      // A focus refetch after the document tab closes may predate this change.
      await client.cancelQueries({ queryKey, exact: true });
      client.setQueryData<DocumentItem[]>(queryKey, (previous) =>
        previous?.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      );
    } catch {
      if ('isFavourite' in patch) toast.error('Could not update favourites. Please try again.');
    }
  }

  return { query, handleDownload, updateDocument };
}
