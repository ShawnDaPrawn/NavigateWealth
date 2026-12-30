/**
 * An uploaded form among several opened together: its pages, blank or filled
 * for the chosen client, and whether they are drawn, so the download of all the
 * forms waits for them and never prints without them.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor } from '@/test/utils';

const api = vi.hoisted(() => ({
  getFormTemplateFile: vi.fn(),
  fillFormTemplate: vi.fn(),
  previewTemplatePrefill: vi.fn(),
}));
vi.mock('@/services/form-prefill-api', () => api);

// The preview draws when told to, and says so as the real one does.
vi.mock('@/components/admin/modules/resources/components/library/PdfPreview', () => ({
  PdfPreview: ({
    bytes,
    title,
    onStateChange,
  }: {
    bytes: Uint8Array;
    title: string;
    onStateChange?: (state: string) => void;
  }) => (
    <div>
      <p>
        Pages of {title}: {Array.from(bytes).join(',')}
      </p>
      <button onClick={() => onStateChange?.('drawn')}>Finish drawing</button>
    </div>
  ),
}));

import UploadedSheets from '../UploadedSheets';

const form = {
  id: 'up-1',
  name: 'Allan Gray application',
  category: 'Uploaded',
  renderer: 'uploaded',
  upload: {
    id: 'up-1',
    updatedAt: '2026-12-19T10:00:00.000Z',
    fields: [{ id: 'f1', name: 'first', label: 'First name', canonicalKey: 'profile_first_name' }],
  },
} as never;

const thandi = { id: 'c1', firstName: 'Thandi', lastName: 'Mokoena' } as never;
const sipho = { id: 'c2', firstName: 'Sipho', lastName: 'Dlamini' } as never;

beforeEach(() => {
  vi.clearAllMocks();
  api.getFormTemplateFile.mockResolvedValue({ base64Content: btoa('\x01') });
  api.fillFormTemplate.mockImplementation(async (_id: string, clientId: string) => ({
    filledBase64: btoa(clientId === 'c1' ? '\x02' : '\x03'),
    filledFields: [],
  }));
  api.previewTemplatePrefill.mockResolvedValue({ matches: [], unmatchedFormFields: [] });
});

describe('UploadedSheets', () => {
  it('draws the blank PDF and says when it is drawn', async () => {
    const states: string[] = [];
    renderWithQueryClient(
      <UploadedSheets form={form} client={null} onStateChange={(_, s) => states.push(s)} />,
    );
    expect(screen.getByText('Opening Allan Gray application')).toBeTruthy();
    expect(await screen.findByText('Pages of Allan Gray application: 1')).toBeTruthy();
    expect(states.at(-1)).toBe('drawing');

    fireEvent.click(screen.getByRole('button', { name: 'Finish drawing' }));
    await waitFor(() => expect(states.at(-1)).toBe('drawn'));
  });

  it('fills it for the client, and another client’s copy is not drawn until it is', async () => {
    const states: string[] = [];
    const report = (_: string, s: string) => states.push(s);
    const view = renderWithQueryClient(
      <UploadedSheets form={form} client={thandi} onStateChange={report} />,
    );
    expect(await screen.findByText('Pages of Allan Gray application: 2')).toBeTruthy();
    expect(api.fillFormTemplate).toHaveBeenCalledWith('up-1', 'c1');
    fireEvent.click(screen.getByRole('button', { name: 'Finish drawing' }));
    await waitFor(() => expect(states.at(-1)).toBe('drawn'));

    view.rerender(<UploadedSheets form={form} client={sipho} onStateChange={report} />);
    await waitFor(() => expect(states.at(-1)).toBe('drawing'));
    expect(await screen.findByText('Pages of Allan Gray application: 3')).toBeTruthy();
    expect(states.at(-1)).toBe('drawing');
    fireEvent.click(screen.getByRole('button', { name: 'Finish drawing' }));
    await waitFor(() => expect(states.at(-1)).toBe('drawn'));
  });

  it('says it failed when the PDF cannot load, and tries again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    api.getFormTemplateFile.mockRejectedValueOnce(new Error('Template file not found'));
    const states: string[] = [];
    renderWithQueryClient(
      <UploadedSheets form={form} client={null} onStateChange={(_, s) => states.push(s)} />,
    );
    expect(await screen.findByText('Allan Gray application could not load')).toBeTruthy();
    expect(states.at(-1)).toBe('failed');

    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(await screen.findByText('Pages of Allan Gray application: 1')).toBeTruthy();
    expect(states.at(-1)).toBe('drawing');
  });
});
