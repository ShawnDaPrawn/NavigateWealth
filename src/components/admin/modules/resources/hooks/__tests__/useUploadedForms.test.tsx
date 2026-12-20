/**
 * The uploaded PDFs as the forms page lists them. Saving a PDF's links
 * replaces that form in the list at once, so its page counts the boxes linked
 * and fills them without reading the list again.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { FormTemplateRecord } from '@/shared/form-prefill/types';
import { useUploadedForms } from '../useUploadedForms';

const api = vi.hoisted(() => ({
  listFormTemplates: vi.fn(),
  updateTemplateMappings: vi.fn(),
  uploadFormTemplate: vi.fn(),
  updateFormTemplate: vi.fn(),
  deleteFormTemplate: vi.fn(),
}));
vi.mock('@/services/form-prefill-api', () => api);

const template = (over: Partial<FormTemplateRecord> = {}): FormTemplateRecord => ({
  id: 't-1',
  name: 'Allan Gray application',
  fileName: 'allan-gray.pdf',
  mimeType: 'application/pdf',
  storagePath: 'form-templates/t-1/allan-gray.pdf',
  status: 'draft',
  fields: [
    { id: 'f1', name: 'Name', label: 'Name', type: 'text' },
    { id: 'f2', name: 'Fund', label: 'Fund', type: 'text' },
  ],
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-18T10:00:00.000Z',
  ...over,
});

function renderUploads() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useUploadedForms(), { wrapper });
}

beforeEach(() => {
  vi.clearAllMocks();
  api.listFormTemplates.mockResolvedValue([template(), template({ id: 't-2', name: 'Discovery' })]);
});

describe('useUploadedForms', () => {
  it('saves the links and replaces that form in the list, without reading it again', async () => {
    const linked = template({
      fields: [
        { id: 'f1', name: 'Name', label: 'Name', type: 'text', canonicalKey: 'profile_first_name' },
        { id: 'f2', name: 'Fund', label: 'Fund', type: 'text' },
      ],
      updatedAt: '2026-12-20T09:00:00.000Z',
    });
    api.updateTemplateMappings.mockResolvedValue(linked);
    const { result } = renderUploads();
    await waitFor(() => expect(result.current.forms).toHaveLength(2));

    await act(async () => {
      await result.current.link('t-1', linked.fields);
    });

    expect(api.updateTemplateMappings).toHaveBeenCalledWith('t-1', linked.fields);
    await waitFor(() =>
      expect(result.current.forms[0].upload?.fields[0].canonicalKey).toBe('profile_first_name'),
    );
    expect(result.current.forms[0].updatedAt).toBe('2026-12-20T09:00:00.000Z');
    expect(result.current.forms[1].name).toBe('Discovery');
    expect(api.listFormTemplates).toHaveBeenCalledTimes(1);
  });

  it('leaves the list as it was when the links cannot be saved', async () => {
    api.updateTemplateMappings.mockRejectedValue(new Error('Forbidden'));
    const { result } = renderUploads();
    await waitFor(() => expect(result.current.forms).toHaveLength(2));

    await expect(result.current.link('t-1', [])).rejects.toThrow('Forbidden');
    expect(result.current.forms[0].upload?.fields).toHaveLength(2);
  });
});
