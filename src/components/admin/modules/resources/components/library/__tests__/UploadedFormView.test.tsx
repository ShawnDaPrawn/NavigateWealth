/**
 * An uploaded form's page: the PDF as uploaded, or filled from a client's
 * record on the server, and the same bytes downloaded. What filling did is
 * said: how many linked boxes it filled and which details the record lacks.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor } from '@/test/utils';
import { MemoryRouter } from 'react-router';
import { toast } from 'sonner';
import type { FormTemplateRecord } from '@/shared/form-prefill/types';
import { uploadedToForm } from '../../../hooks/useUploadedForms';
import { UploadedFormView } from '../UploadedFormView';

const api = vi.hoisted(() => ({
  getFormTemplateFile: vi.fn(),
  fillFormTemplate: vi.fn(),
  previewTemplatePrefill: vi.fn(),
}));
vi.mock('@/services/form-prefill-api', () => api);
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../../../../shared/pdf/PdfPreview', () => ({
  PdfPreview: ({ bytes, title }: { bytes: Uint8Array; title: string }) => (
    <div>
      Pages of {title}: {new TextDecoder().decode(bytes)}
    </div>
  ),
}));
vi.mock('@/components/shared/ClientPicker', () => ({
  ClientPicker: ({ onSelect }: { onSelect: (client: unknown) => void }) => (
    <button
      onClick={() =>
        onSelect({ id: 'c1', firstName: 'Thandi', lastName: 'Mokoena', email: 't@example.com' })
      }
    >
      Pick Thandi
    </button>
  ),
}));

const TEMPLATE: FormTemplateRecord = {
  id: 't-1',
  name: 'Allan Gray application',
  fileName: 'allan-gray.pdf',
  mimeType: 'application/pdf',
  storagePath: 'form-templates/t-1/allan-gray.pdf',
  status: 'draft',
  fields: [
    { id: 'f1', name: 'Name', label: 'Name', type: 'text', canonicalKey: 'profile_first_name' },
    { id: 'f2', name: 'IDNo', label: 'ID No', type: 'text', canonicalKey: 'profile_id_number' },
    { id: 'f3', name: 'Fund', label: 'Fund', type: 'text' },
  ],
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-18T10:00:00.000Z',
};

const b64 = (text: string) => btoa(text);
const saved: Array<{ name: string; text: string }> = [];

const onLinkBoxes = vi.fn();

const page = (template: FormTemplateRecord, canEdit: boolean) => (
  <MemoryRouter>
    <UploadedFormView
      form={uploadedToForm(template)}
      rootLabel="Forms"
      canEdit={canEdit}
      onBack={vi.fn()}
      onLinkBoxes={onLinkBoxes}
    />
  </MemoryRouter>
);

function renderPage(template: FormTemplateRecord = TEMPLATE, canEdit = true) {
  return renderWithQueryClient(page(template, canEdit));
}

const pickThandi = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'A client’s details' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Pick Thandi' }));
};

beforeEach(() => {
  vi.clearAllMocks();
  saved.length = 0;
  api.getFormTemplateFile.mockResolvedValue({
    base64Content: b64('%PDF-blank'),
    fileName: 'allan-gray.pdf',
  });
  api.fillFormTemplate.mockResolvedValue({
    filledBase64: b64('%PDF-filled'),
    filledFields: ['Name'],
    unresolvedFields: ['IDNo', 'Fund'],
    fileName: 'filled-allan-gray.pdf',
  });
  api.previewTemplatePrefill.mockResolvedValue({
    templateId: 't-1',
    clientId: 'c1',
    matches: [{ formField: 'Name', proposedValue: 'Thandi' }],
    unmatchedFormFields: ['IDNo'],
    resolverVersion: '1.0.0',
  });
  // The download: the blob's text and the file name, as the browser gets them.
  const blobs = new Map<string, Blob>();
  let n = 0;
  vi.stubGlobal('URL', {
    ...URL,
    createObjectURL: (blob: Blob) => {
      const url = `blob:${(n += 1)}`;
      blobs.set(url, blob);
      return url;
    },
    revokeObjectURL: vi.fn(),
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    const blob = blobs.get(this.getAttribute('href') ?? '');
    void blob?.text().then((text) => saved.push({ name: this.download, text }));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('UploadedFormView', () => {
  it('shows the PDF as uploaded and downloads it blank', async () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Allan Gray application' })).toBeTruthy();
    expect(
      screen.getByText(
        /Uploaded PDF · updated 18 Dec 2026 · 2 of 3 boxes linked to the client record/,
      ),
    ).toBeTruthy();
    expect(await screen.findByText('Pages of Allan Gray application: %PDF-blank')).toBeTruthy();
    expect(api.getFormTemplateFile).toHaveBeenCalledWith('t-1');

    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    await waitFor(() =>
      expect(saved).toEqual([{ name: 'Allan Gray application.pdf', text: '%PDF-blank' }]),
    );
    expect(api.fillFormTemplate).not.toHaveBeenCalled();
  });

  it('fills it from a client’s record, says what the record lacks, and downloads that copy', async () => {
    renderPage();
    await pickThandi();
    expect(await screen.findByText('Pages of Allan Gray application: %PDF-filled')).toBeTruthy();
    expect(api.fillFormTemplate).toHaveBeenCalledWith('t-1', 'c1');
    expect(api.previewTemplatePrefill).toHaveBeenCalledWith('t-1', 'c1');
    const summary = screen.getByRole('status');
    expect(summary.textContent).toContain(
      'Filled 1 of 2 linked boxes from Thandi Mokoena’s record.',
    );
    expect(summary.textContent).toContain('Not on the record: ID number.');

    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    await waitFor(() =>
      expect(saved).toEqual([
        { name: 'Allan Gray application - Thandi Mokoena.pdf', text: '%PDF-filled' },
      ]),
    );
    // The copy shown is the copy downloaded: it is not filled again.
    expect(api.fillFormTemplate).toHaveBeenCalledTimes(1);

    // Back to blank shows the PDF as uploaded again.
    fireEvent.click(screen.getByRole('button', { name: 'Blank' }));
    expect(await screen.findByText('Pages of Allan Gray application: %PDF-blank')).toBeTruthy();
  });

  it('counts the boxes that were filled, and names a detail its box did not take', async () => {
    // An ID number on the record, and a box for six characters.
    api.previewTemplatePrefill.mockResolvedValue({
      matches: [
        { formField: 'Name', proposedValue: 'Thandi' },
        { formField: 'IDNo', proposedValue: '8001015009087' },
      ],
      unmatchedFormFields: [],
    });
    renderPage();
    await pickThandi();
    expect((await screen.findByRole('status')).textContent).toBe(
      'Filled 1 of 2 linked boxes from Thandi Mokoena’s record. Could not be filled in: ID number. Write it in on the printed form.',
    );
  });

  it('keeps a copy in the client’s documents when asked, the copy downloaded', async () => {
    api.fillFormTemplate
      .mockResolvedValueOnce({
        filledBase64: b64('%PDF-filled'),
        filledFields: ['Name'],
        fileName: 'f.pdf',
      })
      .mockResolvedValueOnce({
        filledBase64: b64('%PDF-kept'),
        filledFields: ['Name'],
        fileName: 'f.pdf',
        attachedDocument: { documentId: 'd1', filePath: 'p' },
      });
    renderPage();
    await pickThandi();
    await screen.findByText('Pages of Allan Gray application: %PDF-filled');
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'Save a copy to the client’s documents when downloading',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    await waitFor(() =>
      expect(api.fillFormTemplate).toHaveBeenLastCalledWith('t-1', 'c1', {
        attachToDocuments: true,
      }),
    );
    await waitFor(() =>
      expect(saved).toEqual([
        { name: 'Allan Gray application - Thandi Mokoena.pdf', text: '%PDF-kept' },
      ]),
    );
    expect(toast.success).toHaveBeenCalledWith('Saved to the client’s documents');
  });

  it('says a PDF with no linked box fills nothing, and does not ask the server to', async () => {
    renderPage({ ...TEMPLATE, fields: [TEMPLATE.fields[2]] });
    expect(screen.getByText(/no box linked to the client record/)).toBeTruthy();
    await pickThandi();
    expect(screen.getByText(/No box on this PDF is linked to the client record yet/)).toBeTruthy();
    expect(await screen.findByText('Pages of Allan Gray application: %PDF-blank')).toBeTruthy();
    expect(api.fillFormTemplate).not.toHaveBeenCalled();
    expect(screen.queryByRole('checkbox', { name: /Save a copy/ })).toBeNull();
  });

  it('says when the PDF cannot load, and tries again', async () => {
    api.getFormTemplateFile.mockRejectedValueOnce(new Error('Template file not found'));
    renderPage();
    expect(await screen.findByText('The PDF could not load')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Download PDF' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Try again|Retry/ }));
    expect(await screen.findByText('Pages of Allan Gray application: %PDF-blank')).toBeTruthy();
  });

  it('opens the page that links the boxes, for those who may edit', () => {
    const editor = renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Link the boxes' }));
    expect(onLinkBoxes).toHaveBeenCalled();
    editor.unmount();

    const reader = renderPage(TEMPLATE, false);
    expect(screen.queryByRole('button', { name: 'Link the boxes' })).toBeNull();
    reader.unmount();

    // A PDF with no boxes has nothing to link.
    renderPage({ ...TEMPLATE, fields: [] });
    expect(screen.queryByRole('button', { name: 'Link the boxes' })).toBeNull();
  });

  it('fills again once the links are saved, without fetching the PDF again', async () => {
    const { rerender } = renderPage();
    await pickThandi();
    expect(await screen.findByText(/Filled 1 of 2 linked boxes/)).toBeTruthy();
    expect(api.fillFormTemplate).toHaveBeenCalledTimes(1);

    // The links are saved: the form is the same upload, changed later.
    const linked: FormTemplateRecord = {
      ...TEMPLATE,
      fields: TEMPLATE.fields.map((field) =>
        field.id === 'f3' ? { ...field, canonicalKey: 'profile_last_name' } : field,
      ),
      updatedAt: '2026-12-20T09:00:00.000Z',
    };
    rerender(page(linked, true));
    await waitFor(() => expect(api.fillFormTemplate).toHaveBeenCalledTimes(2));
    expect(screen.getByText(/3 of 3 boxes linked to the client record/)).toBeTruthy();
    expect(api.getFormTemplateFile).toHaveBeenCalledTimes(1);
  });
});
