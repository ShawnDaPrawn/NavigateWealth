/**
 * FormsWorkspace with the PDFs uploaded as a provider made them: listed and
 * ticked beside the built forms, archived and deleted, uploaded, opened on
 * their own page, and downloaded in one PDF with built forms.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within, renderWithQueryClient } from '@/test/utils';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { toast } from 'sonner';
import { printPdfPreview } from '@/components/shared/pdf/pdfPrint';
import { form, resetState, sheetState, state } from './formsWorkspaceStubs';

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

// A data router, as the app's: the link page asks before unsaved links are lost.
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

describe('FormsWorkspace: uploaded PDFs', () => {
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

  beforeEach(() => {
    state.uploads.forms = [UPLOADED];
  });

  it('lists an uploaded PDF with the built forms, to tick or open on its own', async () => {
    renderWorkspace();
    const row = screen.getByRole('button', { name: 'Allan Gray application' }).closest('tr')!;
    expect(within(row).getByText('Uploaded PDF')).toBeTruthy();
    // It is not built here, so it has no Edit; it ticks like any other form.
    expect(within(row).queryByRole('button', { name: /^Edit/ })).toBeNull();
    expect(
      within(row).getByRole('checkbox', { name: 'Select Allan Gray application' }),
    ).toBeTruthy();

    // Every form ticks the three built ones in use and the uploaded PDF.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select every form' }));
    expect(await screen.findByText('4 forms selected')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Clear the selection' })).toBeTruthy();

    fireEvent.click(within(row).getByRole('button', { name: 'Allan Gray application' }));
    expect(await screen.findByText('Uploaded page: Allan Gray application')).toBeTruthy();
    expect(where()).toContain('form=up-1');
  });

  it('archives and deletes an uploaded PDF, which has no Duplicate', async () => {
    renderWorkspace();
    let menu = await openMenu('More actions for Allan Gray application');
    expect(menu.queryByRole('menuitem', { name: 'Duplicate' })).toBeNull();
    fireEvent.click(menu.getByRole('menuitem', { name: 'Archive' }));
    await waitFor(() => expect(state.uploads.setArchived).toHaveBeenCalledWith('up-1', true));
    expect(state.updateResource).not.toHaveBeenCalled();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Form archived'));

    menu = await openMenu('More actions for Allan Gray application');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Delete' }));
    const confirm = within(await screen.findByRole('alertdialog'));
    fireEvent.click(confirm.getByRole('button', { name: 'Delete form' }));
    await waitFor(() => expect(state.uploads.remove).toHaveBeenCalledWith('up-1'));
    expect(state.deleteResource).not.toHaveBeenCalled();
  });

  it('says when archiving fails', async () => {
    state.uploads.setArchived.mockRejectedValueOnce(new Error('Server down'));
    renderWorkspace();
    const menu = await openMenu('More actions for Allan Gray application');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Archive' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('The form could not be archived', {
        description: 'Server down',
      }),
    );
  });

  it('uploads a form and opens its page', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Upload a form' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Finish the upload' }));
    await waitFor(() => expect(where()).toContain('form=up-new'));
    expect(toast.success).toHaveBeenCalledWith('Form uploaded', {
      description: '1 of 2 boxes are linked to the client record.',
    });
  });

  it('opens an uploaded PDF alone on its own page, ready to fill', async () => {
    renderWorkspace('/?form=up-1&fill=client');
    expect(await screen.findByText('Uploaded page: Allan Gray application (filling)')).toBeTruthy();
  });

  it('opens the practice’s forms first, then the uploaded PDFs ticked with them', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Allan Gray application' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select POPIA notice' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Preview and download' }));
    await waitFor(() => expect(decodeURIComponent(where())).toContain('form=form-2,up-1'));
  });

  it('downloads built and uploaded forms as one PDF, filled for the same client', async () => {
    renderWorkspace('/?form=form-1,up-1&fill=client');
    expect(await screen.findByText(/Form body: Client consent form for nobody/)).toBeTruthy();
    expect(screen.getByText('Sheets: Allan Gray application for nobody')).toBeTruthy();
    expect(screen.queryByText(/Uploaded page/)).toBeNull();

    // The client picker loads on its own (React.lazy in FormView), after the
    // form and the sheets can have shown; wait for it, as every other test
    // that picks a client does.
    fireEvent.click(await screen.findByRole('button', { name: 'Pick Thandi' }));
    expect(await screen.findByText('Sheets: Allan Gray application for Thandi')).toBeTruthy();
    expect(screen.getByText(/Form body: Client consent form for Thandi/)).toBeTruthy();
    // Each fill note says which form it is about.
    expect(screen.getByText('Allan Gray application: filled for Thandi')).toBeTruthy();
    expect(screen.getByText(/^Client consent form: /)).toBeTruthy();

    const download = screen.getByRole('button', { name: 'Download PDF' });
    await waitFor(() => expect(download.hasAttribute('disabled')).toBe(false));
    fireEvent.click(download);
    expect(printPdfPreview).toHaveBeenCalledTimes(1);
    const printed = vi.mocked(printPdfPreview).mock.calls[0][0];
    expect(printed.title).toBe('2 forms - Thandi Mokoena');
    expect(printed.root?.textContent).toContain('Form body: Client consent form for Thandi');
    expect(printed.root?.textContent).toContain('Sheets: Allan Gray application for Thandi');
  });

  it('will not download the forms while an uploaded PDF among them cannot be drawn', async () => {
    sheetState.value = 'failed';
    renderWorkspace('/?form=form-1,up-1');
    expect(await screen.findByText('Sheets: Allan Gray application for nobody')).toBeTruthy();
    const download = screen.getByRole('button', { name: 'Download PDF' });
    await waitFor(() =>
      expect(download.getAttribute('title')).toBe('A form could not be drawn: see below'),
    );
    expect(download.hasAttribute('disabled')).toBe(true);
  });

  it('waits for the uploaded PDFs before opening several forms with one of them', () => {
    state.uploads.forms = [];
    state.uploads.loading = true;
    renderWorkspace('/?form=form-1,up-1');
    expect(screen.queryByText(/Form body: Client consent form/)).toBeNull();
  });

  it('will not open several forms without the uploaded PDFs that could not load', () => {
    state.uploads.forms = [];
    state.uploads.error = 'Forbidden';
    renderWorkspace('/?form=form-1,up-1');
    // The PDF would download without the Allan Gray application, and say nothing.
    expect(screen.queryByText(/Form body: Client consent form/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Download PDF' })).toBeNull();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Not every form could load');
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(state.uploads.refresh).toHaveBeenCalled();
    expect(state.refresh).toHaveBeenCalled();
  });

  it('will not open several forms without the built forms that could not load', () => {
    state.forms = [];
    state.error = 'Request failed (500)';
    renderWorkspace('/?form=form-1,up-1');
    expect(screen.queryByText(/Sheets: Allan Gray application/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Download PDF' })).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('Not every form could load');
  });

  it('says an uploaded PDF could not load, not that it does not exist', () => {
    state.uploads.forms = [];
    state.uploads.error = 'Forbidden';
    renderWorkspace('/?form=up-1');
    expect(screen.queryByText('Form not found')).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('Unable to open the form');
  });

  it('links an uploaded PDF’s boxes on a page of its own, then returns to the form', async () => {
    state.uploads.forms = [
      {
        ...UPLOADED,
        upload: {
          id: 'up-1',
          fields: [{ id: 'f1', name: 'Surname', label: 'Surname', type: 'text' }],
        },
      },
    ];
    renderWorkspace('/?form=up-1');
    fireEvent.click(await screen.findByRole('button', { name: 'Link the boxes' }));
    await waitFor(() => expect(where()).toBe('?link=up-1'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Link the boxes' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Surname'), {
      target: { value: 'profile_last_name' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(where()).toBe('?form=up-1'));
    expect(state.uploads.link).toHaveBeenCalledWith('up-1', [
      {
        id: 'f1',
        name: 'Surname',
        label: 'Surname',
        type: 'text',
        canonicalKey: 'profile_last_name',
      },
    ]);
  });

  it('waits for the uploaded PDFs before opening a link page', async () => {
    state.uploads.forms = [];
    state.uploads.loading = true;
    renderWorkspace('/?link=up-1');
    expect(await screen.findByText('Opening the form')).toBeTruthy();
    expect(screen.queryByText('Form not found')).toBeNull();
  });

  it('still lists the built forms when the uploaded PDFs cannot load', () => {
    state.uploads.forms = [];
    state.uploads.error = 'Forbidden';
    renderWorkspace();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('The uploaded PDFs could not load');
    expect(screen.getByText('Client consent form')).toBeTruthy();
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(state.uploads.refresh).toHaveBeenCalled();
  });
});
