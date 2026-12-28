import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor } from '@/test/utils';
import { toast } from 'sonner';
import { PolicyDocumentUpload, type PolicyDocumentMeta } from '../PolicyDocumentUpload';

const { api, getUser, invalidate } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
  getUser: vi.fn(),
  invalidate: vi.fn(),
}));
vi.mock('@/utils/api', () => ({ api }));
vi.mock('@/utils/supabase/client', () => ({ createClient: () => ({ auth: { getUser } }) }));
vi.mock('@/shared/api/clientPolicies', () => ({ invalidateClientPolicies: invalidate }));
vi.mock('sonner', () => ({
  toast: { loading: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));
vi.mock('../ExtractionHistoryPanel', () => ({ ExtractionHistoryPanel: () => null }));
vi.mock('../PolicyDocumentViewer', () => ({ PolicyDocumentViewer: () => null }));

const ids = { policyId: 'policy/2', clientId: 'client-1' };
const current: PolicyDocumentMeta = {
  storageKey: 'file-1',
  fileName: 'existing.pdf',
  fileSize: 800,
  mimeType: 'application/pdf',
  provider: 'Example',
  productType: 'Retirement',
  documentType: 'policy_schedule',
  uploadDate: '2026-01-15T10:20:30Z',
  uploadedBy: 'staff-1',
};
const changed = vi.fn();
const applied = vi.fn();

function open(existingDocument?: PolicyDocumentMeta) {
  return renderWithQueryClient(
    <PolicyDocumentUpload
      {...ids}
      existingDocument={existingDocument}
      onDocumentChange={changed}
      onApplyExtractedData={applied}
    />,
  );
}

function drop(file: File) {
  const area = screen.getByText(/^Drop a/);
  fireEvent.dragOver(area);
  fireEvent.drop(area, { dataTransfer: { files: [file] } });
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockResolvedValue({ data: { user: { id: 'staff-1' } } });
});
afterEach(() => vi.restoreAllMocks());

describe('policy document lifecycle', () => {
  it('rejects a misleading extension and files over 20 MB without replacing a saved document', () => {
    open(current);
    drop(new File(['text'], 'report.pdf', { type: 'text/plain' }));
    expect(toast.error).toHaveBeenCalledWith('Only PDF files are accepted');
    const oversized = new File([], 'large.pdf', { type: 'application/pdf' });
    Object.defineProperty(oversized, 'size', { value: 20 * 1024 * 1024 + 1 });
    drop(oversized);
    expect(toast.error).toHaveBeenCalledWith('File exceeds maximum size of 20MB');
    screen.getByText(current.fileName);
    expect(screen.queryByRole('button', { name: 'Replace' })).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
  });

  it('submits the chosen PDF and policy identifiers once, refreshing only after upload', async () => {
    const upload = Promise.withResolvers<void>();
    api.post.mockReturnValueOnce(upload.promise);
    const { container } = open();
    const file = new File(['%PDF-1.7'], 'policy.pdf', { type: 'application/pdf' });
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
    click('Upload');
    await waitFor(() => expect(api.post).toHaveBeenCalledOnce());
    const [path, body] = api.post.mock.calls[0] as [string, FormData];
    expect(path).toBe('/integrations/policy-documents/upload');
    expect(body.get('file')).toBe(file);
    expect(Object.fromEntries(body)).toMatchObject({
      ...ids,
      documentType: 'policy_schedule',
      uploadedBy: 'staff-1',
    });
    const busy = screen.getByRole<HTMLButtonElement>('button', { name: /Uploading/ });
    expect(busy.disabled).toBe(true);
    fireEvent.click(busy);
    expect(changed).not.toHaveBeenCalled();
    upload.resolve();
    await screen.findByText(/^Drop a PDF/);
    expect(api.post).toHaveBeenCalledOnce();
    expect(changed).toHaveBeenCalledOnce();
    expect(screen.queryByText(file.name)).toBeNull();
  });

  it('keeps a failed replacement available for retry and never deletes the original separately', async () => {
    api.post.mockRejectedValueOnce(new Error('Storage offline')).mockResolvedValueOnce({});
    open(current);
    const replacement = new File(['%PDF-1.7'], 'revised.pdf', { type: 'application/pdf' });
    drop(replacement);
    screen.getByText(/will replace the existing document/);
    click('Replace');
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Storage offline', expect.anything()),
    );
    expect(changed).not.toHaveBeenCalled();
    screen.getByText(replacement.name);
    click('Replace');
    await waitFor(() => expect(changed).toHaveBeenCalledOnce());
    expect(api.post).toHaveBeenCalledTimes(2);
    expect(api.delete).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Policy document replaced', expect.anything());
  });

  it('encodes the download request and notifies the parent only after confirmed removal', async () => {
    const url = 'https://files.example.com/requested.pdf';
    const tab = { close: vi.fn(), location: { replace: vi.fn() } };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    api.get.mockResolvedValueOnce({ url });
    api.delete.mockRejectedValueOnce(new Error('Delete failed')).mockResolvedValueOnce({});
    open(current);
    fireEvent.click(screen.getByTitle('Open in new tab'));
    await waitFor(() => expect(tab.location.replace).toHaveBeenCalledWith(url));
    expect(api.get).toHaveBeenCalledWith(
      '/integrations/policy-documents/download?policyId=policy%2F2&clientId=client-1',
    );
    fireEvent.click(screen.getByTitle('Remove document'));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Delete failed', expect.anything()),
    );
    expect(changed).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTitle('Remove document'));
    await waitFor(() => expect(changed).toHaveBeenCalledOnce());
    expect(api.delete).toHaveBeenLastCalledWith('/integrations/policy-documents', {
      body: JSON.stringify(ids),
    });
  });
});

describe('reviewing extracted financial values', () => {
  const extraction = {
    status: 'completed',
    extractedData: { overallConfidence: 0.92, benefits: [] },
  };
  const fieldMappings = [
    {
      schemaFieldId: 'premium',
      schemaFieldName: 'Premium',
      value: 0,
      currentValue: 600,
      confidence: 0.85,
    },
    { schemaFieldId: 'cover', schemaFieldName: 'Cover', value: 950000, confidence: 0.9 },
    { schemaFieldId: 'fee', schemaFieldName: 'Fee', value: 99, confidence: 0.84 },
    { schemaFieldId: 'balance', schemaFieldName: 'Balance', value: null, confidence: 0.95 },
  ];

  it('keeps a zero premium, omits missing values and copies only fields accepted by the server', async () => {
    api.post
      .mockResolvedValueOnce({ extraction, fieldMappings })
      .mockResolvedValueOnce({ appliedFields: ['premium'], skippedLockedFields: ['cover'] });
    const { queryClient } = open(current);
    click('Extract Data');
    await screen.findByText('3 of 4 fields selected');
    click('Apply Selected');
    await waitFor(() => expect(applied).toHaveBeenCalledExactlyOnceWith({ premium: 0 }));
    expect(api.post).toHaveBeenLastCalledWith('/integrations/policy-extraction/apply', {
      ...ids,
      fieldsToApply: { premium: 0, cover: 950000 },
    });
    expect(invalidate).toHaveBeenCalledWith(queryClient, ids.clientId);
    expect(toast.warning).toHaveBeenCalledWith(
      expect.stringContaining('1 locked field skipped'),
      expect.anything(),
    );
  });

  it('ticks a value once per press, on its box or anywhere on its row, and never a locked one', async () => {
    api.post
      .mockResolvedValueOnce({ extraction, fieldMappings })
      .mockResolvedValueOnce({ lockedFields: ['cover'] });
    open(current);
    click('Extract Data');
    const box = await screen.findByRole('checkbox', { name: 'Fee' });
    const isTicked = () => box.getAttribute('aria-checked');
    const before = isTicked();
    // The box has no action of its own: the press goes on to its row.
    fireEvent.click(box);
    expect(isTicked()).not.toBe(before);
    fireEvent.click(screen.getByText('Fee'));
    expect(isTicked()).toBe(before);

    click('Lock Cover');
    await screen.findByText('Locked');
    const locked = screen.getByRole<HTMLButtonElement>('checkbox', { name: 'Cover' });
    expect([locked.disabled, locked.getAttribute('aria-checked')]).toEqual([true, 'false']);
    expect(screen.getByRole('button', { name: 'Lock Cover' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('does not claim values were applied when every one of them was locked meanwhile', async () => {
    api.post
      .mockResolvedValueOnce({ extraction, fieldMappings })
      .mockResolvedValueOnce({ appliedFields: [], skippedLockedFields: ['premium', 'cover'] });
    open(current);
    click('Extract Data');
    await screen.findByText('3 of 4 fields selected');
    click('Apply Selected');
    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(
        '0 fields applied, 2 locked fields skipped',
        expect.anything(),
      ),
    );
    expect(applied).toHaveBeenCalledWith({});
  });

  it('keeps newly locked values out of both bulk selection actions and allows explicit low-confidence review', async () => {
    api.post
      .mockResolvedValueOnce({ extraction, fieldMappings })
      .mockResolvedValueOnce({ lockedFields: ['cover'] })
      .mockResolvedValueOnce({ appliedFields: ['premium', 'fee'] });
    open(current);
    click('Extract Data');
    await screen.findByText('Cover');
    fireEvent.click(screen.getAllByTitle(/^Lock field/)[1]);
    await screen.findByText('Locked');
    expect(api.post).toHaveBeenLastCalledWith('/integrations/policy-extraction/lock-fields', {
      ...ids,
      fieldIds: ['cover'],
      action: 'lock',
    });
    click('High Only');
    screen.getByText('2 of 4 fields selected');
    click('Select All');
    screen.getByText('3 of 4 fields selected');
    click('Apply Selected');
    await waitFor(() => expect(applied).toHaveBeenCalledWith({ premium: 0, fee: 99 }));
    expect(api.post).toHaveBeenLastCalledWith('/integrations/policy-extraction/apply', {
      ...ids,
      fieldsToApply: { premium: 0, fee: 99 },
    });
  });
});
