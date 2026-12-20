/**
 * Linking an uploaded PDF's boxes to the client record, on its own page: each
 * box by the page it is on, the detail that fills it, "Link what matches", and
 * saving, which returns to the form's page. Leaving unsaved links asks first,
 * however the page is left: its own links or the browser's Back.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
import type { FormTemplateRecord } from '@/shared/form-prefill/types';
import { uploadedToForm } from '../../../hooks/useUploadedForms';
import { LinkBoxesView } from '../LinkBoxesView';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const TEMPLATE: FormTemplateRecord = {
  id: 't-1',
  name: 'Allan Gray application',
  fileName: 'allan-gray.pdf',
  mimeType: 'application/pdf',
  storagePath: 'form-templates/t-1/allan-gray.pdf',
  status: 'draft',
  fields: [
    {
      id: 'f1',
      name: 'Name',
      label: 'Name',
      type: 'text',
      page: 1,
      canonicalKey: 'profile_first_name',
    },
    { id: 'f2', name: 'Surname', label: 'Surname', type: 'text', page: 1 },
    { id: 'f3', name: 'Fund', label: 'Fund choice', type: 'text', page: 2 },
    { id: 'f4', name: 'Consent', label: 'Consent', type: 'checkbox', page: 2 },
  ],
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-18T10:00:00.000Z',
};

const save = vi.fn();
const onBack = vi.fn();
const onHome = vi.fn();
const onRetry = vi.fn();

// The form's page was open before this one, so the browser's Back returns to it.
function renderPage(
  over: Partial<Parameters<typeof LinkBoxesView>[0]> = {},
  template: FormTemplateRecord = TEMPLATE,
) {
  function Page() {
    const navigate = useNavigate();
    return (
      <LinkBoxesView
        form={uploadedToForm(template)}
        loading={false}
        error={null}
        onRetry={onRetry}
        canEdit
        rootLabel="Forms"
        save={save}
        onBack={() => {
          onBack();
          navigate('/?form=t-1');
        }}
        onHome={() => {
          onHome();
          navigate('/');
        }}
        {...over}
      />
    );
  }
  function Screen() {
    const { search } = useLocation();
    return search.startsWith('?link=') ? <Page /> : <p>Left for {search || 'the forms'}</p>;
  }
  const router = createMemoryRouter([{ path: '/', element: <Screen /> }], {
    initialEntries: ['/?form=t-1', '/?link=t-1'],
    initialIndex: 1,
  });
  return { router, ...render(<RouterProvider router={router} />) };
}

const box = (label: string) => screen.getByLabelText(label) as HTMLSelectElement;
const saveButton = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;

beforeEach(() => {
  vi.clearAllMocks();
  save.mockImplementation(async (_id: string, fields: FormTemplateRecord['fields']) => ({
    ...TEMPLATE,
    fields,
    updatedAt: '2026-12-20T09:00:00.000Z',
  }));
});

describe('LinkBoxesView', () => {
  it('lists each box under its page, with the detail that fills it', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Link the boxes' })).toBeTruthy();
    expect(
      screen.getByText('Allan Gray application · 1 of 4 boxes linked to the client record'),
    ).toBeTruthy();
    const first = within(screen.getByRole('region', { name: 'Page 1' }));
    expect(first.getByText('1 of 2 boxes linked')).toBeTruthy();
    expect((first.getByLabelText('Name') as HTMLSelectElement).value).toBe('profile_first_name');
    expect((first.getByLabelText('Surname') as HTMLSelectElement).value).toBe('');
    const second = within(screen.getByRole('region', { name: 'Page 2' }));
    expect(second.getByText(/tick box/)).toBeTruthy();
    // Nothing has changed, so there is nothing to save.
    expect(saveButton().disabled).toBe(true);
  });

  it('saves the links chosen, says how many are linked, and returns to the form', async () => {
    renderPage();
    fireEvent.change(box('Surname'), { target: { value: 'profile_last_name' } });
    fireEvent.change(box('Name'), { target: { value: '' } });
    expect(
      screen.getByText('Allan Gray application · 1 of 4 boxes linked to the client record'),
    ).toBeTruthy();
    fireEvent.click(saveButton());
    // Saved, nothing is left unsaved: it leaves without asking.
    expect(await screen.findByText('Left for ?form=t-1')).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    const [id, fields] = save.mock.calls[0];
    expect(id).toBe('t-1');
    expect(fields.map((field: { canonicalKey?: string }) => field.canonicalKey)).toEqual([
      undefined,
      'profile_last_name',
      undefined,
      undefined,
    ]);
    expect(toast.success).toHaveBeenCalledWith('Boxes linked', {
      description: '1 of 4 boxes are linked to the client record.',
    });
  });

  it('links what matches a detail on the record, to check before saving', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Link what matches' }));
    expect(box('Surname').value).toBe('profile_last_name');
    // A box already linked keeps its link; one that matches nothing stays blank.
    expect(box('Name').value).toBe('profile_first_name');
    expect(box('Fund choice').value).toBe('');
    expect(toast.success).toHaveBeenCalledWith('Linked 1 box', {
      description: 'Check each one, then save.',
    });
    expect(save).not.toHaveBeenCalled();
    expect(saveButton().disabled).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Link what matches' }));
    expect(toast.info).toHaveBeenCalledWith('No other box matches a detail on the client record');
  });

  it('stays on the page when the links cannot be saved', async () => {
    save.mockRejectedValueOnce(new Error('Server down'));
    renderPage();
    fireEvent.change(box('Surname'), { target: { value: 'profile_last_name' } });
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('The links could not be saved', {
        description: 'Server down',
      }),
    );
    expect(onBack).not.toHaveBeenCalled();
    expect(box('Surname').value).toBe('profile_last_name');
    expect(saveButton().disabled).toBe(false);
  });

  it('leaves at once when nothing has changed', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Allan Gray application' }));
    expect(await screen.findByText('Left for ?form=t-1')).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('asks before leaving links not saved, by its own link or the browser’s Back', async () => {
    const { router } = renderPage();
    fireEvent.change(box('Surname'), { target: { value: 'profile_last_name' } });

    fireEvent.click(screen.getByRole('button', { name: 'Back to Allan Gray application' }));
    let ask = within(await screen.findByRole('alertdialog'));
    expect(ask.getByText(/The links chosen on this page are not saved/)).toBeTruthy();
    fireEvent.click(ask.getByRole('button', { name: 'Stay on Page' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(box('Surname').value).toBe('profile_last_name');

    await act(async () => {
      await router.navigate(-1);
    });
    ask = within(await screen.findByRole('alertdialog'));
    fireEvent.click(ask.getByRole('button', { name: 'Discard Changes' }));
    expect(await screen.findByText('Left for ?form=t-1')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });

  it('saves the links and leaves, when asked on the way out (a tab changed)', async () => {
    const { router } = renderPage();
    fireEvent.change(box('Surname'), { target: { value: 'profile_last_name' } });
    await act(async () => {
      await router.navigate('/?tab=legal');
    });
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: /Save & Leave/ }),
    );
    expect(await screen.findByText('Left for ?tab=legal')).toBeTruthy();
    expect(save).toHaveBeenCalledWith('t-1', expect.any(Array));
  });

  it('keeps a link to a detail it does not list', () => {
    renderPage(
      {},
      {
        ...TEMPLATE,
        fields: [
          { id: 'f1', name: 'Tax', label: 'Tax number', type: 'text', canonicalKey: 'legacy_tax' },
        ],
      },
    );
    expect(box('Tax number').value).toBe('legacy_tax');
    // One page not numbered: the boxes are not grouped by page.
    expect(screen.getByRole('region', { name: 'Boxes' })).toBeTruthy();
  });

  it('says a PDF with no boxes prints as it is', () => {
    renderPage({}, { ...TEMPLATE, fields: [] });
    expect(screen.getByText('This PDF has no boxes to fill: it prints as it is.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('waits for the form, then says when it cannot load or does not exist', () => {
    const waiting = renderPage({ form: undefined, loading: true });
    expect(screen.getByText('Opening the form')).toBeTruthy();
    waiting.unmount();

    const failed = renderPage({ form: undefined, error: 'Forbidden' });
    expect(screen.getByText('Unable to open the form')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
    failed.unmount();

    renderPage({ form: undefined });
    expect(screen.getByText('Form not found')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to forms' }));
    expect(onHome).toHaveBeenCalled();
  });

  it('does not let someone who may not edit forms link the boxes', () => {
    renderPage({ canEdit: false });
    expect(screen.getByText('You cannot link this form’s boxes')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});
