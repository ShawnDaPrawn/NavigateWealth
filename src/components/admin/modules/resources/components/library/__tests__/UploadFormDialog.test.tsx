/**
 * Uploading a provider's PDF to the forms page: a PDF only, of 10 MB or less,
 * named from its file unless a name is typed, and its page opened once it is
 * uploaded. A failed upload says why and keeps the dialog open.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { uploadedToForm, fileToBase64 } from '../../../hooks/useUploadedForms';
import { MAX_UPLOAD_BYTES, nameFromFile } from '../formLibrary';
import { UploadFormDialog } from '../UploadFormDialog';

const upload = vi.fn();
const onUploaded = vi.fn();
const onOpenChange = vi.fn();

const pdf = (name = 'allan-gray_new business.pdf', size = 4) => {
  const file = new File(['%PDF'], name, { type: 'application/pdf' });
  if (size !== 4) Object.defineProperty(file, 'size', { value: size });
  return file;
};

const renderDialog = () =>
  render(
    <UploadFormDialog open onOpenChange={onOpenChange} upload={upload} onUploaded={onUploaded} />,
  );

const choose = (file: File) =>
  fireEvent.change(screen.getByLabelText('PDF'), { target: { files: [file] } });

const uploadButton = () => screen.getByRole('button', { name: 'Upload' }) as HTMLButtonElement;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('UploadFormDialog', () => {
  it('names the form from its file and uploads it, then opens its page', async () => {
    const created = { id: 't-9', name: 'allan gray new business', fields: [] };
    upload.mockResolvedValue(created);
    renderDialog();
    expect(uploadButton().disabled).toBe(true);
    const file = pdf();
    choose(file);
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe(
      'allan gray new business',
    );
    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: '  Allan Gray: new business  ' },
    });
    fireEvent.click(uploadButton());
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith(created));
    expect(upload).toHaveBeenCalledWith(file, 'Allan Gray: new business');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('keeps a name already typed when the file is chosen', () => {
    renderDialog();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Discovery Life' } });
    choose(pdf());
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Discovery Life');
  });

  it('takes a PDF only, of 10 MB or less', () => {
    renderDialog();
    choose(new File(['x'], 'scan.png', { type: 'image/png' }));
    expect(screen.getByRole('alert').textContent).toContain('Choose a PDF.');
    expect(uploadButton().disabled).toBe(true);

    choose(pdf('big.pdf', MAX_UPLOAD_BYTES + 1));
    expect(screen.getByRole('alert').textContent).toContain('10 MB or less');
    expect(uploadButton().disabled).toBe(true);

    choose(pdf('ok.PDF'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(uploadButton().disabled).toBe(false);
  });

  it('says why an upload failed and stays open', async () => {
    upload.mockRejectedValue(new Error('Rate limit exceeded'));
    renderDialog();
    choose(pdf());
    fireEvent.click(uploadButton());
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The form could not be uploaded: Rate limit exceeded',
    );
    expect(onUploaded).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(uploadButton().disabled).toBe(false);
  });
});

describe('an uploaded form as a row of the forms page', () => {
  it('is an uploaded PDF, archived when its template is', () => {
    const template = {
      id: 't-1',
      name: 'Allan Gray application',
      fileName: 'a.pdf',
      mimeType: 'application/pdf',
      storagePath: 'p',
      status: 'draft' as const,
      fields: [],
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '',
    };
    const row = uploadedToForm(template);
    expect(row).toMatchObject({
      id: 't-1',
      name: 'Allan Gray application',
      renderer: 'uploaded',
      status: 'published',
      updatedAt: '2026-12-01T10:00:00.000Z',
      description: '',
      upload: template,
    });
    expect(uploadedToForm({ ...template, archived: true }).status).toBe('archived');
  });

  it('names a form from its file, and sends the file as base64', async () => {
    expect(nameFromFile('discovery__life-application.PDF')).toBe('discovery life application');
    expect(await fileToBase64(new Blob(['%PDF-1.7']))).toBe(btoa('%PDF-1.7'));
  });
});
