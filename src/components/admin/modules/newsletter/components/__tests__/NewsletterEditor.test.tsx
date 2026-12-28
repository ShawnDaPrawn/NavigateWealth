import { describe, expect, it, vi, beforeEach } from 'vitest';
import { useLocation, useNavigate } from 'react-router';
import { asksBeforeClosing, fireEvent, renderInRouter, screen, waitFor } from '@/test/utils';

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
  create: { mutateAsync: vi.fn(async () => ({ id: 'new-1' })), isPending: false },
  update: { mutateAsync: vi.fn(async () => ({ id: 'new-1' })), isPending: false },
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
    renderInRouter(<NewsletterEditor onCreated={vi.fn()} onCancel={vi.fn()} />);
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
    renderInRouter(<NewsletterEditor onCreated={vi.fn()} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'T' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'D' } });
    // Clearing the audience must NOT block the draft: a newsletter can go to
    // the website without being emailed to anyone.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Newsletter Contacts' }));
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }));
    await waitFor(() => expect(hooks.create.mutateAsync).toHaveBeenCalled());
  });

  it('defaults the issue month to this month and offers the website switch', () => {
    renderInRouter(<NewsletterEditor onCreated={vi.fn()} onCancel={vi.fn()} />);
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
    const { container } = renderInRouter(
      <NewsletterEditor onCreated={onCreated} onCancel={vi.fn()} />,
    );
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
    const { container } = renderInRouter(
      <NewsletterEditor onCreated={onCreated} onCancel={vi.fn()} />,
    );
    fill(container);
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/not a PDF/));
    expect(onCreated).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /retry pdf upload/i })).toBeTruthy();
    // Leaving now loses the PDF, not the newsletter.
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('alertdialog').textContent).toContain('is saved, but not its PDF');
    fireEvent.click(screen.getByRole('button', { name: 'Stay on Page' }));

    fireEvent.click(screen.getByRole('button', { name: /retry pdf upload/i }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('new-1'));
    // The draft was created once; only the upload ran twice.
    expect(hooks.create.mutateAsync).toHaveBeenCalledTimes(1);
    expect(hooks.upload.mutateAsync).toHaveBeenCalledTimes(2);
  });

  it('saves what was changed between the failed upload and the retry', async () => {
    hooks.upload.mutateAsync.mockRejectedValueOnce(new Error('The file is not a PDF.'));
    const onCreated = vi.fn();
    const { container } = renderInRouter(
      <NewsletterEditor onCreated={onCreated} onCancel={vi.fn()} />,
    );
    fill(container);
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/not a PDF/));
    expect(hooks.update.mutateAsync).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'October issue' } });
    hooks.update.mutateAsync.mockRejectedValueOnce(new Error('No connection'));
    fireEvent.click(screen.getByRole('button', { name: /retry pdf upload|save draft/i }));
    await waitFor(() => expect(hooks.update.mutateAsync).toHaveBeenCalledOnce());
    expect(onCreated).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /retry pdf upload|save draft/i }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('new-1'));
    expect(hooks.update.mutateAsync).toHaveBeenLastCalledWith({
      id: 'new-1',
      patch: expect.objectContaining({ title: 'October issue' }),
    });
    expect(hooks.create.mutateAsync).toHaveBeenCalledTimes(1);
  });

  it('can save a draft without a PDF', async () => {
    const onCreated = vi.fn();
    const { container } = renderInRouter(
      <NewsletterEditor onCreated={onCreated} onCancel={vi.fn()} />,
    );
    fill(container, false);
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('new-1'));
    expect(hooks.upload.mutateAsync).not.toHaveBeenCalled();
  });

  it('asks before a newsletter that is not stored is left, and not once it is', async () => {
    const onCancel = vi.fn();
    function Page() {
      const navigate = useNavigate();
      const { search } = useLocation();
      return (
        <>
          <output>{search}</output>
          <NewsletterEditor
            onCreated={(id) => void navigate(`?campaign=${id}`)}
            onCancel={onCancel}
          />
        </>
      );
    }
    const { container } = renderInRouter(<Page />);
    const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
    press('Cancel');
    expect(onCancel).toHaveBeenCalledTimes(1);

    fill(container);
    expect(asksBeforeClosing()).toBe(true);
    press('Cancel');
    expect(screen.getByRole('alertdialog').textContent).toContain('This newsletter is not saved');
    expect(onCancel).toHaveBeenCalledTimes(1);
    press('Stay on Page');
    press(/save draft/i);
    expect(await screen.findByText('?campaign=new-1')).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
