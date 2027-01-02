/**
 * DocumentsTab — Render / Characterization Test (Phase 4)
 * =======================================================
 *
 * Locks the render + data-fetch + filter behavior of DocumentsTab (a Phase 6
 * decomposition target, now split into DocumentStatsCards / DocumentFiltersBar /
 * DocumentList / *Dialog sub-components). Rendering WITH documents exercises
 * those extracted children transitively, so a regression during/after the split
 * fails CI.
 *
 * Notes:
 *   • react-quill-new is stubbed with a controlled textarea because
 *     Quill uses DOM APIs jsdom doesn't fully implement.
 *   • useAuth is mocked (no AuthProvider needed).
 *   • The centralized `api` client is mocked (Phase 6a routed the component's
 *     raw, anon-key fetches through it); we assert it fetches the client's
 *     documents on mount.
 *   • The tab now renders TWO api.get consumers — the document list and the AI
 *     summary timeline — and child effects run before parent effects, so a
 *     `mockResolvedValueOnce` would be consumed by whichever fires first. The
 *     mock is therefore routed BY ENDPOINT (`mockDocuments` below) rather than
 *     by call order; order-based stubbing here is a trap, not a shortcut.
 *   • The category filter is a Radix Select (unreliable under jsdom pointer
 *     events), so filtering is exercised via the plain search input instead.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render as rtlRender, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import type { ComponentProps, ReactElement } from 'react';
import { toast } from 'sonner';
import type { UploadDocumentDialog } from '../UploadDocumentDialog';

function Location() {
  return <output data-testid="search">{useLocation().search}</output>;
}
function render(ui: ReactElement, url = '/') {
  return rtlRender(
    <MemoryRouter initialEntries={[url]}>
      {ui}
      <Location />
    </MemoryRouter>,
  );
}

vi.mock('react-quill-new', () => ({
  default: ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
    <textarea aria-label="Message" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

vi.mock('sonner', () => ({
  toast: { loading: vi.fn(), dismiss: vi.fn(), error: vi.fn(), success: vi.fn() },
}));

vi.mock('../UploadDocumentDialog', () => ({
  UploadDocumentDialog: ({
    open,
    onOpenChange,
    onUploaded,
    onLinkAdded,
  }: ComponentProps<typeof UploadDocumentDialog>) =>
    open && (
      <>
        <button
          onClick={() => {
            onUploaded([makeDoc({ id: 'recent', title: 'New file' })], ['recent']);
            onOpenChange(false);
          }}
        >
          Finish upload
        </button>
        <button
          onClick={() => {
            onLinkAdded(makeDoc({ type: 'link', title: 'New link', id: 'url' }));
            onOpenChange(false);
          }}
        >
          Finish link
        </button>
      </>
    ),
}));

vi.mock('@/components/auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'admin-1', email: 'admin@test.co' } }),
}));

vi.mock('@/utils/api', () => ({
  api: {
    get: vi.fn().mockResolvedValue({ documents: [] }),
    post: vi.fn().mockResolvedValue({}),
    patch: vi.fn().mockResolvedValue({}),
    delete: vi.fn().mockResolvedValue({}),
  },
  APIError: class APIError extends Error {},
}));

import { NO_DOCUMENT_PASSWORD } from '../documentsUtils';
import { DocumentsTab } from '@/components/admin/modules/client-management/components/DocumentsTab';
import { api } from '@/utils/api';
import type { DocumentItem } from '@/components/admin/modules/client-management/components/documentsUtils';

const selectedClient = {
  id: 'client-1',
  firstName: 'Test',
  lastName: 'Client',
  email: 'test@example.com',
};

function makeDoc(over: Partial<DocumentItem> = {}): DocumentItem {
  return {
    id: 'doc-1',
    userId: 'client-1',
    type: 'document',
    title: 'Policy Schedule',
    uploadDate: '2024-06-01T00:00:00.000Z',
    productCategory: 'Life',
    policyNumber: 'POL-1',
    status: 'viewed',
    isFavourite: false,
    uploadedBy: 'admin-1',
    fileName: 'policy.pdf',
    fileSize: 1024,
    ...over,
  };
}

/**
 * Route the mocked api.get by path: documents to the list, everything else
 * (the summary timeline) to an empty timeline.
 */
function mockDocuments(documents: DocumentItem[]) {
  vi.mocked(api.get).mockImplementation(async (endpoint: string) => {
    if (endpoint.includes('client-document-summaries')) {
      return { success: true, summaries: [], batches: [], canEdit: false, canGenerate: false };
    }
    return { documents };
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockDocuments([]);
});

describe('DocumentsTab', () => {
  it('renders the Documents & links view and fetches documents for the client', async () => {
    render(<DocumentsTab selectedClient={selectedClient} />);

    expect(screen.getByRole('tab', { name: /Documents & links/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add document or link' })).toBeTruthy();

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith(expect.stringContaining('/documents/client-1'));
    });
  });

  it('shows the empty state when the client has no documents', async () => {
    render(<DocumentsTab selectedClient={selectedClient} />);

    await waitFor(() => {
      expect(screen.getByText(/No documents yet/i)).toBeTruthy();
    });
  });

  it('shows a guard message when no client is selected', () => {
    render(<DocumentsTab selectedClient={undefined as unknown as typeof selectedClient} />);
    expect(screen.getByText(/Select a client to view their documents/i)).toBeTruthy();
  });

  it('renders fetched documents in the list', async () => {
    mockDocuments([
      makeDoc({ id: 'a', title: 'Policy Schedule' }),
      makeDoc({
        id: 'b',
        title: 'ID Copy',
        productCategory: 'General',
        policyNumber: 'GEN-2',
        fileName: 'id.pdf',
      }),
    ]);

    render(<DocumentsTab selectedClient={selectedClient} />);

    await waitFor(() => {
      expect(screen.getByText('Policy Schedule')).toBeTruthy();
      expect(screen.getByText('ID Copy')).toBeTruthy();
    });
  });

  it('filters the rendered list by the search query', async () => {
    mockDocuments([
      makeDoc({ id: 'a', title: 'Policy Schedule', fileName: 'policy.pdf' }),
      makeDoc({ id: 'b', title: 'ID Copy', fileName: 'id.pdf', policyNumber: 'GEN-2' }),
    ]);

    render(<DocumentsTab selectedClient={selectedClient} />);
    await waitFor(() => expect(screen.getByText('ID Copy')).toBeTruthy());

    fireEvent.change(screen.getByPlaceholderText(/search by title/i), {
      target: { value: 'policy' },
    });

    await waitFor(() => {
      expect(screen.queryByText('ID Copy')).toBeNull();
    });
    expect(screen.getByText('Policy Schedule')).toBeTruthy();
    // DocumentList shows a "(Showing X of Y)" count once a filter narrows the set.
    expect(screen.getByText(/showing 1 of 2/i)).toBeTruthy();
  });

  it('re-fetches when Refresh is clicked', async () => {
    render(<DocumentsTab selectedClient={selectedClient} />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());

    const before = vi.mocked(api.get).mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh documents' }));

    await waitFor(() => {
      expect(vi.mocked(api.get).mock.calls.length).toBeGreaterThan(before);
    });
  });

  it('shows the activity timeline as a second view kept in the address', async () => {
    render(<DocumentsTab selectedClient={selectedClient} />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Activity timeline' }));
    await waitFor(() => expect(screen.getByTestId('search').textContent).toBe('?dview=timeline'));
    expect(screen.queryByRole('button', { name: 'Add document or link' })).toBeNull();
  });

  it('offers Email documents to client only when there are documents', async () => {
    render(<DocumentsTab selectedClient={selectedClient} />);
    const email = screen.getByRole('button', { name: 'Email documents to client' });
    expect((email as HTMLButtonElement).disabled).toBe(true);
  });

  it('lets the adviser choose which documents to email, and requires one', async () => {
    mockDocuments([makeDoc(), makeDoc({ id: 'doc-2', title: 'ID Copy' })]);
    render(<DocumentsTab selectedClient={selectedClient} />);
    await waitFor(() => expect(screen.getByText('ID Copy')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Email documents to client' }));
    expect(await screen.findByText('Documents to attach')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Send email' }));
    expect(await screen.findByText('Choose at least one document to attach')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /ID Copy/ }));
    expect(screen.queryByText('Choose at least one document to attach')).toBeNull();
  });

  it('shows an error, not "No documents yet", when the list fails to load', async () => {
    vi.mocked(api.get).mockImplementation(async (endpoint: string) => {
      if (endpoint.includes('client-document-summaries')) {
        return { success: true, summaries: [], batches: [], canEdit: false, canGenerate: false };
      }
      throw new Error('400 Bad Request');
    });
    render(<DocumentsTab selectedClient={selectedClient} />);
    expect(await screen.findByText("Couldn't load documents", {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByText(/No documents yet/i)).toBeNull();
  }, 15000);
});

describe('client document actions', () => {
  const link = makeDoc({
    id: 'link',
    title: 'Client portal',
    type: 'link',
    url: 'https://client.example.test',
  });
  const identity = { email: 'recipient@example.test' };
  const client = {
    ...selectedClient,
    email: '',
    idNumber: 'client-reference',
    profile: { personalInformation: identity },
  };
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const action = (title: string) => fireEvent.click(screen.getByTitle(title));
  const send = 'Email documents to client';
  const pack = [
    makeDoc({ id: 'terms', title: 'Terms', packId: 'pack', packTitle: 'Welcome' }),
    makeDoc({
      id: 'cover',
      title: 'Cover',
      packId: 'pack',
      packTitle: 'Welcome',
      subcategory: 'Benefits',
    }),
  ];
  const cc = () => fireEvent.click(screen.getByLabelText(/CC info/));
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens a link or a file for staff and leaves it New until the client opens it', async () => {
    const tab = { close: vi.fn(), location: { replace: vi.fn() } };
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    mockDocuments([link, makeDoc({ status: 'new' })]);
    render(<DocumentsTab selectedClient={client} />);
    await screen.findByText('New');
    action('Open Link');
    expect(open).toHaveBeenCalledWith(link.url, '_blank');
    vi.mocked(api.get).mockRejectedValueOnce(new Error('expired'));
    action('Download');
    // The tab opens with the press, and closes again when there is no file to show.
    expect(open).toHaveBeenLastCalledWith('', '_blank');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to download document'));
    expect(tab.close).toHaveBeenCalledOnce();
    const url = 'https://download.example.test/signed';
    vi.mocked(api.get).mockResolvedValueOnce({ url });
    action('Download');
    await waitFor(() => expect(tab.location.replace).toHaveBeenCalledWith(url));
    expect(api.get).toHaveBeenCalledWith('/documents/client-1/doc-1/download');
    expect(api.patch).not.toHaveBeenCalled();
    expect(screen.getByText('New')).toBeTruthy();
  });

  it('keeps an unsuccessful email editable, excludes links and resets the selection after success', async () => {
    mockDocuments([makeDoc(), link]);
    render(<DocumentsTab selectedClient={client} />);
    await screen.findByText('Policy Schedule');
    click('Add document or link');
    click('Finish upload');
    click('Yes, Notify Client');
    const documents = within(screen.getByRole('dialog'));
    expect(documents.queryByRole('checkbox', { name: /Client portal/ })).toBeNull();
    expect(documents.getByRole('checkbox', { name: /New file/ }).getAttribute('aria-checked')).toBe(
      'true',
    );
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Please review' } });
    cc();
    vi.mocked(api.post).mockRejectedValueOnce(new Error('Retry delivery'));
    click('Send email');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Retry delivery'));
    expect(screen.getByDisplayValue('Please review')).toBeTruthy();
    click('Send email');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.post).toHaveBeenLastCalledWith('/documents/client-1/email', {
      ...identity,
      documentIds: ['recent'],
      customMessage: 'Please review',
      ccAdmin: true,
      isHtml: true,
    });
    click(send);
    expect(screen.getByText(/0 selected/)).toBeTruthy();
    expect(screen.getByLabelText(/CC info/).getAttribute('aria-checked')).toBe('false');
  });

  it('offers no email for links alone and clears newly uploaded attachments when skipped', async () => {
    render(<DocumentsTab selectedClient={client} />);
    await screen.findByText('No documents yet');
    click('Add First Item');
    click('Finish link');
    expect(screen.getByText('New link')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: send }).disabled).toBe(true);
    click('Add document or link');
    click('Finish upload');
    click('Skip');
    click(send);
    expect(screen.getByText(/0 selected/)).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('blocks both new and repeat deliveries without the ID required for encryption', async () => {
    mockDocuments(pack);
    render(<DocumentsTab selectedClient={selectedClient} />);
    await screen.findByText('Welcome');
    action('Resend Pack');
    click('Send Email');
    expect(toast.error).toHaveBeenCalledWith(NO_DOCUMENT_PASSWORD);
    click('Cancel');
    click(send);
    fireEvent.click(screen.getByLabelText(/Terms/));
    click('Send email');
    expect(toast.error).toHaveBeenCalledTimes(2);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('resends only the selected pack after a failed attempt', async () => {
    mockDocuments([makeDoc(), ...pack]);
    render(
      <DocumentsTab
        selectedClient={{ ...client, profile: undefined, personalInformation: identity }}
      />,
    );
    await screen.findByText('Welcome');
    action('Resend Pack');
    cc();
    const reason = 'Terms.pdf could not be read, so nothing was sent.';
    vi.mocked(api.post).mockRejectedValueOnce(new Error(reason));
    click('Send Email');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(reason));
    click('Send Email');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.post).toHaveBeenLastCalledWith('/documents/client-1/email', {
      ...identity,
      emailType: 'resend',
      documentIds: ['cover', 'terms'],
      ccAdmin: true,
      isHtml: true,
      customMessage: 'Please find attached the documents you requested.',
    });
  });

  it('removes only the confirmed document on a successful retry', async () => {
    mockDocuments(pack);
    render(<DocumentsTab selectedClient={client} />);
    fireEvent.click(await screen.findByText('Welcome'));
    expect(screen.getByText('Other Documents')).toBeTruthy();
    fireEvent.click(screen.getAllByTitle('Delete')[0]);
    expect(api.delete).not.toHaveBeenCalled();
    vi.mocked(api.delete).mockRejectedValueOnce(new Error('Cannot delete'));
    click('Delete');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Cannot delete'));
    expect(screen.getByText('Cover')).toBeTruthy();
    click('Delete');
    await waitFor(() => expect(screen.queryByText('Cover')).toBeNull());
    expect(api.delete).toHaveBeenLastCalledWith('/documents/client-1/cover');
    expect(screen.getByText('Terms')).toBeTruthy();
  });

  it('deletes a document and a pack once, however often the button is pressed', async () => {
    mockDocuments(pack);
    render(<DocumentsTab selectedClient={client} />);
    fireEvent.click(await screen.findByText('Welcome'));
    const press = async (name: string) => {
      const answer = Promise.withResolvers<object>();
      vi.mocked(api.delete).mockClear().mockReturnValue(answer.promise);
      click(name);
      click('Deleting');
      expect(api.delete).toHaveBeenCalledTimes(1);
      answer.resolve({});
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    };
    fireEvent.click(screen.getAllByTitle('Delete')[0]);
    await press('Delete');
    action('Delete Entire Pack');
    await press('Delete Pack');
    expect(screen.queryByText('Welcome')).toBeNull();
  });

  it('refreshes after partial deletion and removes only the remaining pack members on retry', async () => {
    const single = makeDoc();
    mockDocuments([single, ...pack]);
    render(<DocumentsTab selectedClient={client} />);
    fireEvent.click(await screen.findByText('Welcome'));
    action('Delete Entire Pack');
    expect(api.delete).not.toHaveBeenCalled();
    mockDocuments([single, pack[0]]);
    vi.mocked(api.delete).mockRejectedValueOnce(new Error('busy'));
    click('Delete Pack');
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Failed to delete some documents in the pack'),
    );
    await waitFor(() => {
      expect(screen.queryByText('Cover')).toBeNull();
      expect(screen.getByText('Terms')).toBeTruthy();
    });
    click('Delete Pack');
    await waitFor(() => expect(screen.queryByText('Welcome')).toBeNull());
    expect(api.delete).toHaveBeenCalledTimes(3);
    expect(api.delete).toHaveBeenCalledWith('/documents/client-1/cover');
    expect(api.delete).toHaveBeenLastCalledWith('/documents/client-1/terms');
    expect(screen.getByText(single.title)).toBeTruthy();
  });
});
