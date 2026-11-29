/**
 * LegalDocumentsManager — Render / Characterization Test (Phase 4)
 * ===============================================================
 *
 * Locks the baseline render + data-fetch contract of LegalDocumentsManager
 * (1,321 lines — a Phase 6 decomposition target) so a regression during the
 * eventual extraction fails CI.
 *
 * Contract pinned here:
 *   • fetches the document list on mount via resourcesApi.getLegalDocuments();
 *   • lists each document under its group, with status, last updated and one
 *     action, and narrows the list by search, "Needs attention" and group;
 *   • one line about the old format while any document still uses it;
 *   • a document opens as a page of its own (?legalDoc=<slug>), with a
 *     not-found state.
 *
 * The detail query is left pending (queryFn never resolves) so the detail panel
 * renders its loading skeleton rather than the heavy DetailShell/DraftEditor —
 * keeping this a focused, fast render contract. RichTextEditor and the PDF
 * dialog are stubbed (they only mount inside DetailShell, and pull DOM-/PDF-
 * heavy deps); sonner is stubbed.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { LEGAL_MIGRATION_PRIORITY_SLUGS } from '@/shared/legal-documents-registry';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type {
  LegalDocumentDefinitionResponse,
  LegalDocumentDetailResponse,
} from '@/components/admin/modules/resources/types';

const { getLegalDocuments, getLegalDocument, migratePriorityLegalDocuments } = vi.hoisted(() => ({
  getLegalDocuments: vi.fn(),
  // Never resolves → detail query stays in its loading state (skeleton),
  // so the heavy DetailShell never mounts.
  getLegalDocument: vi.fn(() => new Promise<LegalDocumentDetailResponse>(() => {})),
  migratePriorityLegalDocuments: vi.fn(),
}));

vi.mock('@/components/admin/modules/resources/api', () => ({
  resourcesApi: { getLegalDocuments, getLegalDocument, migratePriorityLegalDocuments },
}));

vi.mock('@/components/admin/modules/publications/RichTextEditor', () => ({
  RichTextEditor: () => <div data-testid="rich-text-editor-stub" />,
}));

vi.mock('@/components/shared/LegalDocumentPdfDialog', () => ({
  LegalDocumentPdfDialog: () => <div data-testid="legal-pdf-dialog-stub" />,
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

import LegalDocumentsManager from '../LegalDocumentsManager';

const PRIORITY_SLUG = LEGAL_MIGRATION_PRIORITY_SLUGS[0];

const DOCS: LegalDocumentDefinitionResponse[] = [
  {
    id: 'doc-1',
    slug: 'privacy-policy',
    title: 'Privacy Policy',
    section: 'privacy-data-protection',
    description: 'How we handle personal data.',
    status: 'published',
    renderMode: 'versioned_document',
    currentPublishedVersionId: 'v-1',
    currentDraftVersionId: null,
    legacyResourceId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  },
  {
    id: 'doc-2',
    slug: 'terms-of-use',
    title: 'Terms of Use',
    section: 'legal-notices',
    description: 'The terms governing use of the platform.',
    status: 'draft',
    renderMode: 'legacy_resource',
    currentPublishedVersionId: null,
    currentDraftVersionId: null,
    legacyResourceId: 'legacy-2',
    createdAt: '2026-01-03T00:00:00.000Z',
    updatedAt: '2026-01-04T00:00:00.000Z',
  },
];

function renderWithClient(initial = '/') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <QueryClientProvider client={queryClient}>
        <LegalDocumentsManager />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  getLegalDocuments.mockResolvedValue(DOCS);
  getLegalDocument.mockImplementation(() => new Promise<LegalDocumentDetailResponse>(() => {}));
});

describe('LegalDocumentsManager', () => {
  it('lists documents under their group with status and when each was last updated', async () => {
    renderWithClient();
    const privacy = within(await screen.findByRole('group', { name: /Privacy/ }));
    expect(privacy.getByText('Privacy Policy')).toBeTruthy();
    expect(privacy.getByText('How we handle personal data.')).toBeTruthy();
    expect(privacy.getByText('Published')).toBeTruthy();
    expect(privacy.getByText('Updated 2 Jan 2026')).toBeTruthy();
    const notices = within(screen.getByRole('group', { name: /Legal notices/i }));
    expect(notices.getByText('Not published')).toBeTruthy();
    expect(notices.getByText('Old format')).toBeTruthy();
    expect(screen.getByText('1 of 2 published')).toBeTruthy();
    // One primary action per row.
    expect(screen.getAllByRole('button', { name: /^Open / })).toHaveLength(2);
  });

  it('says how many documents still use the old format, and prepares priority drafts', async () => {
    getLegalDocuments.mockResolvedValue([DOCS[0], { ...DOCS[1], slug: PRIORITY_SLUG }]);
    migratePriorityLegalDocuments.mockResolvedValue({ migrated: ['a'], skipped: [], failed: [] });
    renderWithClient();
    expect(await screen.findByText('1 of 2 documents still use the old format.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Prepare priority drafts' }));
    await waitFor(() => expect(migratePriorityLegalDocuments).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Priority migration drafts prepared', {
        description: '1 migrated, 0 skipped.',
      }),
    );

    migratePriorityLegalDocuments.mockResolvedValue({ migrated: [], skipped: [], failed: ['x'] });
    fireEvent.click(screen.getByRole('button', { name: 'Prepare priority drafts' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    migratePriorityLegalDocuments.mockRejectedValue(new Error('Server said no'));
    fireEvent.click(screen.getByRole('button', { name: 'Prepare priority drafts' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Could not run priority migration', {
        description: 'Server said no',
      }),
    );
  });

  it('says nothing about the old format once every document is versioned', async () => {
    getLegalDocuments.mockResolvedValue([DOCS[0]]);
    renderWithClient();
    await screen.findByText('Privacy Policy');
    expect(screen.queryByText(/still use the old format/)).toBeNull();
  });

  it('narrows the list to what needs attention, and by group', async () => {
    getLegalDocuments.mockResolvedValue([
      DOCS[0],
      DOCS[1],
      { ...DOCS[0], id: 'doc-3', slug: 'paia', title: 'PAIA Manual', currentDraftVersionId: 'v-9' },
    ]);
    renderWithClient();
    await screen.findByText('Privacy Policy');
    expect(screen.getByText('Published · unpublished changes')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Needs attention' }));
    expect(screen.queryByText('Privacy Policy')).toBeNull();
    expect(screen.getByText('PAIA Manual')).toBeTruthy();
    expect(screen.getByText('Terms of Use')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByText('Privacy Policy')).toBeTruthy();

    fireEvent.keyDown(screen.getByRole('button', { name: '+ Group' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: /Legal notices/i }));
    await waitFor(() => expect(screen.queryByText('Privacy Policy')).toBeNull());
    expect(screen.getByText('Terms of Use')).toBeTruthy();
  });

  it('fetches the document list on mount and lists each document', async () => {
    renderWithClient();

    await waitFor(() => {
      expect(getLegalDocuments).toHaveBeenCalledTimes(1);
    });

    await waitFor(() => {
      expect(screen.getByText('Privacy Policy')).toBeTruthy();
      expect(screen.getByText('Terms of Use')).toBeTruthy();
    });
    // No document opens until one is chosen.
    expect(getLegalDocument).not.toHaveBeenCalled();
  });

  it('filters the list by search', async () => {
    renderWithClient();
    await waitFor(() => expect(screen.getByText('Privacy Policy')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Search legal documents'), {
      target: { value: 'terms' },
    });
    expect(screen.queryByText('Privacy Policy')).toBeNull();
    expect(screen.getByText('Terms of Use')).toBeTruthy();
  });

  it('opens a document as a page with a back link', async () => {
    renderWithClient();
    await waitFor(() => expect(screen.getByText('Terms of Use')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Open Terms of Use' }));

    await waitFor(() => expect(getLegalDocument).toHaveBeenCalledWith('terms-of-use'));
    expect(screen.getByRole('button', { name: /Back to legal/ })).toBeTruthy();
    expect(screen.queryByText('Privacy Policy')).toBeNull();
  });

  it('opens the document named in the address', async () => {
    renderWithClient('/?legalDoc=privacy-policy');
    await waitFor(() => expect(getLegalDocument).toHaveBeenCalledWith('privacy-policy'));
  });

  it('says so when the linked document does not exist', async () => {
    getLegalDocument.mockRejectedValue(new Error('Not found'));
    renderWithClient('/?legalDoc=gone');
    expect(await screen.findByText('Legal document not found')).toBeTruthy();
  });
});

describe('LegalDocumentsManager — failed list load', () => {
  it('shows "Unable to load legal documents", not an empty list', async () => {
    getLegalDocuments.mockRejectedValue(new Error('Request failed (400)'));
    renderWithClient();
    expect(await screen.findByText('Unable to load legal documents')).toBeTruthy();
    expect(screen.queryByText('No legal documents match your search.')).toBeNull();
  });
});

describe('LegalDocumentsManager — failed document load', () => {
  it('a failed load is "Unable to load", not "not found"', async () => {
    getLegalDocument.mockRejectedValue(new Error('Request failed (400)'));
    renderWithClient('/?legalDoc=privacy-policy');
    expect(await screen.findByText('Unable to load this legal document')).toBeTruthy();
    expect(screen.queryByText('Legal document not found')).toBeNull();
  });
});
