import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { expect, it, vi } from 'vitest';
import { DataRouter } from '@/test/DataRouter';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DraftEditor } from '../legal-documents/DraftEditor';
import { AuditList } from '../legal-documents/AuditList';
import { VersionList } from '../legal-documents/VersionList';
import { buildDraftSeed, getDraftGovernance } from '../legal-documents/legalDocumentHelpers';
import { resourceKeys } from '../hooks/queryKeys';
import type { LegalDocumentDetailResponse, LegalDocumentVersionResponse } from '../types';
import { resourcesApi } from '../api';

vi.mock('../api', () => ({ resourcesApi: { updateLegalDocumentDraft: vi.fn() } }));

const timestamp = '2026-08-01T12:00:00Z';
const draft: LegalDocumentVersionResponse = {
  id: 'v2',
  documentId: 'terms',
  slug: 'terms',
  title: 'Client terms',
  section: 'legal-notices',
  versionNumber: '1.10',
  status: 'draft',
  contentFormat: 'normalized_rich_text',
  createdAt: timestamp,
  updatedAt: timestamp,
  publishedAt: null,
  effectiveDate: '2026-09-01',
  createdBy: 'Editor',
  publishedBy: null,
  changeSummary: 'Clarify retention terms',
  blocks: [],
  sourceHtml: '<h1>Retention</h1>',
  normalizedContent: null,
  toc: [],
  pdfConfig: { pageSize: 'A4', orientation: 'portrait' },
};
const live: LegalDocumentVersionResponse = {
  ...draft,
  id: 'v1',
  versionNumber: '1.9',
  status: 'published',
  sourceHtml: '<h1>Terms</h1>',
  publishedAt: timestamp,
};
const detail: LegalDocumentDetailResponse = {
  definition: {
    id: 'terms',
    slug: 'terms',
    title: 'Client terms',
    section: 'legal-notices',
    description: 'Terms',
    status: 'published',
    renderMode: 'versioned_document',
    currentPublishedVersionId: 'v1',
    currentDraftVersionId: 'v2',
    legacyResourceId: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  },
  versions: [draft, live],
  currentPublishedVersion: live,
  currentDraftVersion: draft,
};

it('increments the minor version but requires a fresh effective date and summary for a new draft', () => {
  const seed = buildDraftSeed({ ...detail, currentDraftVersion: null });
  expect(seed).toMatchObject({
    versionNumber: '1.10',
    sourceHtml: live.sourceHtml,
    effectiveDate: '',
    changeSummary: '',
  });
  expect(getDraftGovernance(seed.sourceHtml, '', '', 'A4', 'portrait').blockers).toEqual([
    expect.stringMatching(/effective date/),
    expect.stringMatching(/change summary/),
  ]);
});

it('blocks publication during edits, saves the draft and refreshes all three legal caches', async () => {
  const client = new QueryClient();
  const sourceHtml = '<h1>Retention period</h1>';
  const changed = { ...draft, sourceHtml };
  const result = { ...detail, currentDraftVersion: changed, versions: [changed, live] };
  vi.mocked(resourcesApi.updateLegalDocumentDraft).mockResolvedValue(result);
  render(
    <QueryClientProvider client={client}>
      <DraftEditor detail={detail} />
    </QueryClientProvider>,
    { wrapper: DataRouter },
  );
  const publish = screen.getByRole('button', { name: 'Publish live' });
  expect(publish.hasAttribute('disabled')).toBe(false);
  fireEvent.mouseDown(screen.getByText('HTML / source'), { button: 0 });
  const field = screen.getByPlaceholderText(/Terms of Use/);
  expect((field as HTMLTextAreaElement).value).toBe(draft.sourceHtml);
  fireEvent.change(field, { target: { value: sourceHtml } });
  expect(publish.hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() =>
    expect(client.getQueryData(resourceKeys.legalDocument('terms'))).toEqual(result),
  );
  expect(resourcesApi.updateLegalDocumentDraft).toHaveBeenCalledWith(
    'terms',
    'v2',
    expect.objectContaining({ sourceHtml, versionNumber: '1.10' }),
  );
  expect(client.getQueryData(resourceKeys.legalDocuments())).toEqual([detail.definition]);
  expect(client.getQueryData(resourceKeys.legalDocumentVersions('terms'))).toEqual([changed, live]);
});

it('asks before a changed draft is left, and can save it on the way', async () => {
  const router = createMemoryRouter(
    [
      { path: '/clients', element: <p>The clients</p> },
      { path: '/draft', element: <DraftEditor detail={detail} /> },
    ],
    { initialEntries: ['/draft'] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const openClients = () => act(() => router.navigate('/clients'));
  const saveAndLeave = () =>
    act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Save & Leave' })));
  fireEvent.mouseDown(screen.getByText('HTML / source'), { button: 0 });
  const field = screen.getByPlaceholderText<HTMLTextAreaElement>(/Terms of Use/);
  fireEvent.change(field, { target: { value: '<h1>Changed</h1>' } });

  // A save that is refused keeps the text on the screen.
  vi.mocked(resourcesApi.updateLegalDocumentDraft).mockRejectedValueOnce(new Error('Offline'));
  await openClients();
  await saveAndLeave();
  expect(router.state.location.pathname).toBe('/draft');
  expect(field.value).toBe('<h1>Changed</h1>');

  vi.mocked(resourcesApi.updateLegalDocumentDraft).mockResolvedValue(detail);
  await openClients();
  await saveAndLeave();
  expect(await screen.findByText('The clients')).toBeTruthy();
  expect(resourcesApi.updateLegalDocumentDraft).toHaveBeenLastCalledWith(
    'terms',
    'v2',
    expect.objectContaining({ sourceHtml: '<h1>Changed</h1>' }),
  );
});

it('allows copying the live version and publishing only the active draft, protecting both from archive', () => {
  const onPublish = vi.fn(),
    onDuplicate = vi.fn();
  render(
    <VersionList
      definition={detail.definition}
      versions={detail.versions}
      onPublish={onPublish}
      onDuplicate={onDuplicate}
      onArchive={vi.fn()}
      actionVersionId={null}
    />,
  );
  expect(screen.queryByText('Archive')).toBeNull();
  fireEvent.click(screen.getByText('Publish Draft'));
  fireEvent.click(screen.getByText('Create Draft Copy'));
  expect(onPublish).toHaveBeenCalledWith('v2');
  expect(onDuplicate).toHaveBeenCalledWith('v1');
});

it('distinguishes an audit failure from an empty history and displays the actor and severity on recovery', () => {
  const { rerender } = render(
    <AuditList isLoading={false} entries={[]} error={new Error('Unavailable')} />,
  );
  expect(screen.getByText('Unable to load the audit trail')).toBeTruthy();
  expect(screen.queryByText(/No legal-document audit/)).toBeNull();
  rerender(
    <AuditList
      isLoading={false}
      entries={[
        {
          timestamp,
          actorId: 'a',
          actorRole: 'publisher',
          category: 'document',
          action: 'publish',
          summary: 'Updated client terms',
          id: 'a1',
          severity: 'warning',
        },
      ]}
    />,
  );
  for (const label of ['publisher', 'warning', 'Updated client terms'])
    expect(screen.getByText(label)).toBeTruthy();
});
