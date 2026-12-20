/**
 * FormsWorkspace's packs: forms ticked together kept under a name, listed
 * above the forms, opened in one step to fill from one client and download
 * as one PDF, and deleted. A pack whose form has gone still opens, and says so.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within, renderWithQueryClient } from '@/test/utils';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { toast } from 'sonner';
import { printPdfPreview } from '@/components/shared/pdf/pdfPrint';
import { form, resetState, state } from './formsWorkspaceStubs';

type Stubs = typeof import('./formsWorkspaceStubs');
// Each mocked module's stand-in, from the module both FormsWorkspace test files share.
const stub = vi.hoisted(
  () => (name: keyof Stubs) => async () => (await import('./formsWorkspaceStubs'))[name],
);
vi.mock('@/components/admin/modules/resources/hooks/useUploadedForms', stub('uploadedFormsModule'));
vi.mock('@/components/admin/modules/resources/hooks/useFormPacks', stub('formPacksModule'));
vi.mock('@/components/admin/modules/resources/hooks/useResources', stub('resourcesModule'));
vi.mock('@/components/admin/modules/personnel/hooks/usePermissions', stub('permissionsModule'));
vi.mock('sonner', stub('sonnerModule'));
vi.mock('@/components/shared/pdf/pdfPrint', stub('pdfPrintModule'));
vi.mock(
  '@/components/admin/modules/resources/templates/letterDocxExport',
  stub('letterDocxModule'),
);
vi.mock('@/components/admin/modules/resources/builder/FormBuilder', stub('builderModule'));
vi.mock(
  '@/components/admin/modules/resources/builder/shell/SendFormDialog',
  stub('sendDialogModule'),
);
vi.mock(
  '@/components/admin/modules/resources/components/library/UploadedFormView',
  stub('uploadedViewModule'),
);
vi.mock(
  '@/components/admin/modules/resources/components/library/UploadFormDialog',
  stub('uploadDialogModule'),
);
vi.mock(
  '@/components/admin/modules/resources/components/library/UploadedSheets',
  stub('uploadedSheetsModule'),
);
vi.mock(
  '@/components/admin/modules/resources/components/library/UploadedFillNote',
  stub('fillNoteModule'),
);
vi.mock(
  '@/components/admin/modules/resources/components/DynamicFormRenderer',
  stub('formRendererModule'),
);
vi.mock(
  '@/components/admin/modules/resources/components/LetterRenderer',
  stub('letterRendererModule'),
);
vi.mock('@/components/shared/ClientPicker', stub('clientPickerModule'));

import { FormsWorkspace } from '../FormsWorkspace';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.search}</div>;
}

// A data router, as the app's.
function renderWorkspace(initial = '/') {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <>
            <FormsWorkspace />
            <LocationProbe />
          </>
        ),
      },
    ],
    { initialEntries: [initial] },
  );
  return renderWithQueryClient(<RouterProvider router={router} />);
}

const where = () => screen.getByTestId('location').textContent ?? '';

const openMenu = async (name: string | RegExp) => {
  fireEvent.keyDown(screen.getByRole('button', { name }), { key: 'Enter' });
  return within(await screen.findByRole('menu'));
};

beforeEach(resetState);

const UPLOADED = form({
  id: 'up-1',
  name: 'Allan Gray application',
  category: 'Uploaded',
  description: '',
  renderer: 'uploaded',
  blocks: undefined,
  status: 'published',
  upload: { id: 'up-1', fields: [] },
});

const PACK = {
  id: 'pack-1',
  name: 'New business Allan Gray',
  formIds: ['form-1', 'form-2', 'up-1'],
};

beforeEach(() => {
  state.uploads.forms = [UPLOADED];
});

describe('FormsWorkspace: packs', () => {
  it('keeps the ticked forms as a pack, the built forms first', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Allan Gray application' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Client consent form' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save as a pack' }));

    const dialog = within(await screen.findByRole('dialog', { name: 'Save as a pack' }));
    expect(dialog.getByText('2 forms, in the order they print')).toBeTruthy();
    const listed = dialog.getAllByRole('listitem').map((item) => item.textContent);
    expect(listed).toEqual(['Client consent form', 'Allan Gray application']);
    const save = dialog.getByRole('button', { name: 'Save pack' });
    expect(save.hasAttribute('disabled')).toBe(true);

    fireEvent.change(dialog.getByLabelText('Name'), {
      target: { value: '  New business Allan Gray ' },
    });
    fireEvent.click(save);
    await waitFor(() =>
      expect(state.packs.create).toHaveBeenCalledWith('New business Allan Gray', [
        'form-1',
        'up-1',
      ]),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(toast.success).toHaveBeenCalledWith('Pack saved', {
      description: '“New business Allan Gray” opens its 2 forms together, at the top of this page.',
    });
    // The selection is spent: the bar goes.
    expect(screen.queryByRole('region', { name: 'Selected forms' })).toBeNull();
  });

  it('says why a pack could not be saved, and keeps what was typed', async () => {
    state.packs.create.mockRejectedValueOnce(
      new Error('A pack called “New business” already exists. Choose another name.'),
    );
    renderWorkspace();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select every form' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save as a pack' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Save as a pack' }));
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'New business' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save pack' }));
    expect((await dialog.findByRole('alert')).textContent).toBe(
      'A pack called “New business” already exists. Choose another name.',
    );
    expect((dialog.getByLabelText('Name') as HTMLInputElement).value).toBe('New business');
    expect(dialog.getByRole('button', { name: 'Save pack' }).hasAttribute('disabled')).toBe(false);
  });

  it('offers a pack for two forms or more, to those who may create', async () => {
    const { unmount } = renderWorkspace();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select POPIA notice' }));
    expect(await screen.findByText('1 form selected')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save as a pack' })).toBeNull();
    unmount();

    state.can = false;
    renderWorkspace();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select every form' }));
    expect(await screen.findByText('4 forms selected')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save as a pack' })).toBeNull();
  });

  it('lists each pack above the forms, naming its forms in order', () => {
    state.packs.packs = [PACK];
    renderWorkspace();
    const packs = within(screen.getByRole('region', { name: 'Packs' }));
    expect(packs.getByRole('button', { name: 'New business Allan Gray' })).toBeTruthy();
    expect(packs.getByText('3 forms')).toBeTruthy();
    expect(
      packs.getByText('Client consent form, POPIA notice, Allan Gray application'),
    ).toBeTruthy();
  });

  it('says when the server stopped short of every pack, on the list and a link past it', async () => {
    state.packs.packs = [PACK];
    state.packs.truncated = true;
    const { unmount } = renderWorkspace();
    expect(
      within(screen.getByRole('region', { name: 'Packs' })).getByText(
        'Only the first 1 packs by name are listed. Delete packs no longer used to see the rest.',
      ),
    ).toBeTruthy();
    unmount();

    renderWorkspace('/?pack=pack-9');
    expect(await screen.findByText('Pack not found')).toBeTruthy();
    expect(screen.getByText(/Only the first 1 packs by name could be read/)).toBeTruthy();
  });

  it('shows no packs section until there is a pack', () => {
    renderWorkspace();
    expect(screen.queryByRole('region', { name: 'Packs' })).toBeNull();
  });

  it('opens a pack under its name, and downloads its forms as one PDF named for it', async () => {
    state.packs.packs = [PACK];
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'New business Allan Gray' }));
    await waitFor(() => expect(where()).toBe('?pack=pack-1'));

    expect(screen.getByRole('heading', { level: 1, name: 'New business Allan Gray' })).toBeTruthy();
    expect(
      screen.getByText(
        'A pack of 3 forms. They download as one PDF, each form starting on a new page.',
      ),
    ).toBeTruthy();
    expect(await screen.findByText(/Form body: Client consent form for nobody/)).toBeTruthy();
    expect(screen.getByText(/Form body: POPIA notice for nobody/)).toBeTruthy();
    expect(screen.getByText('Sheets: Allan Gray application for nobody')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'A client’s details' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pick Thandi' }));
    expect(await screen.findByText('Sheets: Allan Gray application for Thandi')).toBeTruthy();
    const download = screen.getByRole('button', { name: 'Download PDF' });
    await waitFor(() => expect(download.hasAttribute('disabled')).toBe(false));
    fireEvent.click(download);
    expect(vi.mocked(printPdfPreview).mock.calls[0][0].title).toBe(
      'New business Allan Gray - Thandi Mokoena',
    );
  });

  it('opens a pack ready to fill with a client’s details', async () => {
    state.packs.packs = [PACK];
    renderWorkspace();
    fireEvent.click(
      screen.getByRole('button', { name: 'Fill New business Allan Gray with a client’s details' }),
    );
    await waitFor(() => expect(where()).toBe('?pack=pack-1&fill=client'));
    expect(await screen.findByRole('button', { name: 'Pick Thandi' })).toBeTruthy();
  });

  it('says when a pack’s form is no longer on the forms page, and opens the rest', async () => {
    state.packs.packs = [{ ...PACK, formIds: ['form-1', 'gone-1', 'up-1'] }];
    renderWorkspace();
    const packs = within(screen.getByRole('region', { name: 'Packs' }));
    expect(packs.getByText('3 forms · 1 no longer on the forms page')).toBeTruthy();
    expect(packs.getByText('Client consent form, Allan Gray application')).toBeTruthy();

    fireEvent.click(packs.getByRole('button', { name: 'New business Allan Gray' }));
    expect(
      await screen.findByText(
        'One form in this pack is no longer on the forms page, so the PDF leaves it out.',
      ),
    ).toBeTruthy();
    expect(screen.getByText(/A pack of 2 forms/)).toBeTruthy();
  });

  it('does not call a form gone while the uploaded PDFs cannot load', async () => {
    state.packs.packs = [PACK];
    state.uploads.forms = [];
    state.uploads.error = 'Server down';
    renderWorkspace();
    const packs = within(screen.getByRole('region', { name: 'Packs' }));
    expect(packs.getByText('3 forms')).toBeTruthy();
    expect(packs.queryByText(/no longer/)).toBeNull();

    fireEvent.click(packs.getByRole('button', { name: 'New business Allan Gray' }));
    expect(await screen.findByText('Not every form in the pack could load')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Download PDF' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(state.packs.refresh).toHaveBeenCalled();
    expect(state.uploads.refresh).toHaveBeenCalled();
    expect(state.refresh).toHaveBeenCalled();
  });

  it('waits for the packs, then says when a pack is not found or has no form left', async () => {
    state.packs.loading = true;
    const { unmount } = renderWorkspace('/?pack=pack-1');
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    unmount();

    state.packs.loading = false;
    const second = renderWorkspace('/?pack=pack-9');
    expect(await screen.findByText('Pack not found')).toBeTruthy();
    second.unmount();

    state.packs.packs = [{ ...PACK, formIds: ['gone-1', 'gone-2'] }];
    renderWorkspace('/?pack=pack-1');
    expect(await screen.findByText('None of the pack’s forms is on the forms page')).toBeTruthy();
  });

  it('says when the packs could not load, on the forms page and a pack’s', async () => {
    state.packs.error = 'Server down';
    const { unmount } = renderWorkspace();
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain('The packs could not load.');
    fireEvent.click(within(notice).getByRole('button', { name: 'Try again' }));
    expect(state.packs.refresh).toHaveBeenCalledTimes(1);
    // The forms still list.
    expect(screen.getByRole('button', { name: 'POPIA notice' })).toBeTruthy();
    unmount();

    renderWorkspace('/?pack=pack-1');
    expect(await screen.findByText('Unable to open the pack')).toBeTruthy();
  });

  it('deletes a pack after asking, leaving its forms', async () => {
    state.packs.packs = [PACK];
    renderWorkspace();
    const menu = await openMenu('More actions for New business Allan Gray');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Delete pack' }));
    const confirm = within(await screen.findByRole('alertdialog'));
    expect(confirm.getByText(/Its forms stay on the forms page/)).toBeTruthy();
    fireEvent.click(confirm.getByRole('button', { name: 'Delete pack' }));
    await waitFor(() => expect(state.packs.remove).toHaveBeenCalledWith('pack-1'));
    expect(toast.success).toHaveBeenCalledWith('Pack deleted');
    expect(state.deleteResource).not.toHaveBeenCalled();
    expect(state.uploads.remove).not.toHaveBeenCalled();
  });

  it('says when a pack could not be deleted', async () => {
    state.packs.packs = [PACK];
    state.packs.remove.mockRejectedValueOnce(new Error('Server down'));
    renderWorkspace();
    const menu = await openMenu('More actions for New business Allan Gray');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Delete pack' }));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete pack' }),
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('The pack could not be deleted', {
        description: 'Server down',
      }),
    );
  });
});
