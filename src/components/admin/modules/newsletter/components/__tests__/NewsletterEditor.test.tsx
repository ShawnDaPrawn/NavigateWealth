import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const hooks = vi.hoisted(() => ({
  lists: {
    data: [
      {
        id: 'sys_newsletter_contacts',
        name: 'Newsletter Contacts',
        description: '',
        type: 'system',
        memberCount: 205,
        externalContactCount: 205,
        clientCount: 0,
      },
    ],
    isLoading: false,
  },
  update: { mutateAsync: vi.fn(async () => ({ id: 'new-1' })), isPending: false },
  create: { mutateAsync: vi.fn(async () => ({ id: 'new-1' })), isPending: false },
  upload: { mutateAsync: vi.fn(async () => ({ id: 'new-1' })), isPending: false },
}));

vi.mock('../../hooks/useNewsletterStudio', () => ({
  useStudioLists: () => hooks.lists,
  useCreateCampaign: () => hooks.create,
  useUpdateCampaign: () => hooks.update,
  useUploadCampaignPdf: () => hooks.upload,
}));

import { NewsletterEditor } from '../NewsletterEditor';

function fill(container: HTMLElement, withPdf = true) {
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'September issue' } });
  fireEvent.change(screen.getByLabelText('Description'), {
    target: { value: 'What mattered in September.' },
  });
  if (withPdf) {
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(['%PDF-1.4'], 'sept.pdf', { type: 'application/pdf' })] },
    });
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  hooks.create.mutateAsync.mockResolvedValue({ id: 'new-1' });
  hooks.upload.mutateAsync.mockResolvedValue({ id: 'new-1' });
});

describe('NewsletterEditor', () => {
  it('needs a title and a description, and says so on submit', () => {
    render(<NewsletterEditor onCreated={vi.fn()} onCancel={vi.fn()} />);
    const save = screen.getByRole('button', { name: /save draft/i }) as HTMLButtonElement;
    fireEvent.click(save);
    expect(screen.getByText('Fix 2 fields to save the draft.')).toBeTruthy();
    expect(screen.getByLabelText('Title').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(screen.getByLabelText('Title'));
    expect(hooks.create.mutateAsync).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'T' } });
    expect(screen.getByText('Fix 1 field to save the draft.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'D' } });
    expect(screen.queryByText(/Fix \d field/)).toBeNull();
    expect(save.disabled).toBe(false);
  });

  it('does not need an audience', async () => {
    render(<NewsletterEditor onCreated={vi.fn()} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'T' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'D' } });
    // Clearing the audience must NOT block the draft: a newsletter can go to
    // the website without being emailed to anyone.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Newsletter Contacts' }));
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }));
    await waitFor(() => expect(hooks.create.mutateAsync).toHaveBeenCalled());
  });

  it('defaults the issue month to this month and offers the website switch', () => {
    render(<NewsletterEditor onCreated={vi.fn()} onCancel={vi.fn()} />);
    const now = new Date();
    const expected = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    expect((screen.getByLabelText('Issue month') as HTMLInputElement).value).toBe(expected);
    expect(
      (screen.getByLabelText('Publish on the website') as HTMLInputElement).getAttribute(
        'data-state',
      ),
    ).toBe('checked');
  });

  it('creates the draft, uploads the PDF, then hands the id on', async () => {
    const onCreated = vi.fn();
    const { container } = render(<NewsletterEditor onCreated={onCreated} onCancel={vi.fn()} />);
    fill(container);
    expect(screen.getByText('sept.pdf')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('new-1'));
    expect(hooks.create.mutateAsync).toHaveBeenCalledWith({
      title: 'September issue',
      description: 'What mattered in September.',
      listIds: ['sys_newsletter_contacts'],
      issueMonth: expect.stringMatching(/^\d{4}-\d{2}$/),
      publishToWebsite: true,
    });
    expect(hooks.upload.mutateAsync).toHaveBeenCalledWith({
      id: 'new-1',
      file: expect.objectContaining({ name: 'sept.pdf' }),
    });
  });

  it('keeps the draft and offers a retry when only the PDF upload fails', async () => {
    hooks.upload.mutateAsync.mockRejectedValueOnce(new Error('The file is not a PDF.'));
    const onCreated = vi.fn();
    const { container } = render(<NewsletterEditor onCreated={onCreated} onCancel={vi.fn()} />);
    fill(container);
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/not a PDF/));
    expect(onCreated).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /retry pdf upload/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /retry pdf upload/i }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('new-1'));
    expect(hooks.update.mutateAsync).not.toHaveBeenCalled();
    // The draft was created once; only the upload ran twice.
    expect(hooks.create.mutateAsync).toHaveBeenCalledTimes(1);
    expect(hooks.upload.mutateAsync).toHaveBeenCalledTimes(2);
  });

  it('saves retry edits to the original draft before uploading and keeps them on update failure', async () => {
    hooks.upload.mutateAsync.mockRejectedValueOnce(new Error('Upload interrupted'));
    hooks.update.mutateAsync.mockRejectedValueOnce(new Error('Save interrupted'));
    const onCreated = vi.fn();
    const { container } = render(<NewsletterEditor onCreated={onCreated} onCancel={vi.fn()} />);
    fill(container);
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }));
    const retry = await screen.findByRole('button', { name: /retry PDF/i });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'New issue' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Newsletter Contacts' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Publish on the website' }));
    fireEvent.click(retry);
    await waitFor(() => expect(hooks.update.mutateAsync).toHaveBeenCalledTimes(1));
    expect(hooks.upload.mutateAsync).toHaveBeenCalledTimes(1);
    expect(onCreated).not.toHaveBeenCalled();
    fireEvent.click(retry);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('new-1'));
    expect(hooks.create.mutateAsync).toHaveBeenCalledTimes(1);
    expect(hooks.update.mutateAsync).toHaveBeenLastCalledWith({
      id: 'new-1',
      patch: { title: 'New issue', listIds: [], publishToWebsite: false },
    });
    expect(hooks.upload.mutateAsync).toHaveBeenCalledTimes(2);
  });

  it('can save a draft without a PDF', async () => {
    const onCreated = vi.fn();
    const { container } = render(<NewsletterEditor onCreated={onCreated} onCancel={vi.fn()} />);
    fill(container, false);
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('new-1'));
    expect(hooks.upload.mutateAsync).not.toHaveBeenCalled();
  });
});
