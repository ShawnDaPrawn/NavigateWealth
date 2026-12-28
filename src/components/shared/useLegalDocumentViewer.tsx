/**
 * Opens a legal document in a window over the page.
 *
 * The window is fetched along with the first document: it brings the PDF layouts
 * and the HTML cleaner with it, and the portal's footer, which opens it, stands on
 * every page.
 */
import { Suspense, useCallback, useState } from 'react';
import { toast } from 'sonner';
import { projectId, publicAnonKey } from '../../utils/supabase/info';
import { LegalDocumentWindow } from './LegalDocumentWindow';

export interface FormBlock {
  type: string;
  id?: string;
  data?: {
    number?: string;
    title?: string;
    content?: string;
    columns?: number;
    fields?: Array<{ label?: string; key?: string }>;
    signatories?: Array<{ label?: string; key?: string }>;
    hasColumnHeaders?: boolean;
    columnHeaders?: string[];
    hasRowHeaders?: boolean;
    rowHeaders?: string[];
    rows?: Array<{ id?: string; cells?: Array<{ value?: string }> }>;
    showDate?: boolean;
  };
}

interface LegalDocumentResponse {
  available: boolean;
  slug: string;
  document?: {
    slug?: string;
    id: string;
    title: string;
    description?: string;
    blocks: FormBlock[];
    version: string;
    updatedAt: string;
    effectiveDate?: string | null;
    section?: string | null;
    toc?: Array<{ id: string; title: string; level: number }>;
    contentHtml?: string | null;
    renderMode?: 'legacy_resource' | 'versioned_document';
    pdfConfig?: {
      pageSize: 'A4' | 'A3';
      orientation: 'portrait' | 'landscape';
    };
  };
}

export type LegalDocument = LegalDocumentResponse['document'];

const BASE_URL = `https://${projectId}.supabase.co/functions/v1/make-server-91ed8379`;

export function useLegalDocumentViewer() {
  const [open, setOpen] = useState(false);
  const [document, setDocument] = useState<LegalDocument | null>(null);
  const [loadingSlug, setLoadingSlug] = useState<string | null>(null);

  const openDocument = useCallback(async (slug: string) => {
    setLoadingSlug(slug);

    try {
      const [res] = await Promise.all([
        fetch(`${BASE_URL}/resources/legal/${slug}`, {
          headers: { Authorization: `Bearer ${publicAnonKey}` },
        }),
        import('./LegalDocumentViewer'),
      ]);

      if (!res.ok) {
        throw new Error(`Failed to fetch document (${res.status})`);
      }

      const data: LegalDocumentResponse = await res.json();

      if (!data.available || !data.document) {
        toast.info('This document is not yet available. Please check back later.', {
          description: 'This document is being prepared and will be available soon.',
        });
        return;
      }

      setDocument({ ...data.document, slug: data.slug });
      setOpen(true);
    } catch (error) {
      console.error('Error fetching legal document:', error);
      toast.error('Unable to load document. Please try again later.');
    } finally {
      setLoadingSlug(null);
    }
  }, []);

  return {
    openDocument,
    /** The document being fetched: its link says "Loading". */
    loadingSlug,
    /** Stands anywhere on the page. */
    documentWindow: document && (
      <Suspense fallback={null}>
        <LegalDocumentWindow open={open} onOpenChange={setOpen} document={document} />
      </Suspense>
    ),
  };
}
