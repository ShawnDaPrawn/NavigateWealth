/**
 * FormsWorkspace: the forms page, a form's own page (one form or several),
 * the builder as a page in the address, and the row actions. It was the
 * "Forms & documents" tab of Resources and is mounted by Compliance's Forms
 * tab.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within, renderWithQueryClient } from '@/test/utils';
import { MemoryRouter, useLocation } from 'react-router';
import { toast } from 'sonner';
import { printPdfPreview } from '@/components/shared/pdf/pdfPrint';

const form = (over: Record<string, unknown>) => ({
  id: 'form-1',
  name: 'Client consent form',
  category: 'Forms',
  description: 'POPIA and FAIS consents',
  version: '1.0',
  lastUpdated: '1/1/2026',
  updatedAt: '2026-12-17T20:23:59Z',
  downloads: 0,
  size: 'Dynamic',
  isPopular: false,
  fields: [],
  clientTypes: ['Universal'],
  renderer: 'dynamic',
  blocks: [],
  status: 'draft',
  ...over,
});
const FORMS = [
  form({}),
  form({ id: 'form-2', name: 'POPIA notice', description: 'Privacy notice' }),
  form({
    id: 'letter-1',
    name: 'Welcome letter',
    category: 'Letters',
    renderer: 'letter',
    letterMeta: { subject: 'Welcome' },
  }),
  form({ id: 'old-1', name: 'Old risk form', status: 'archived' }),
  form({ id: 'legal-1', name: 'Privacy policy', category: 'Legal' }),
];

const state = vi.hoisted(() => ({
  forms: [] as unknown[],
  error: null as string | null,
  loading: false,
  can: true,
  superAdmin: false,
  deleteResource: vi.fn(),
  duplicateResource: vi.fn(),
  updateResource: vi.fn(),
  refresh: vi.fn(),
  uploads: {
    forms: [] as unknown[],
    loading: false,
    error: null as string | null,
    refresh: vi.fn(),
    upload: vi.fn(),
    setArchived: vi.fn(),
    remove: vi.fn(),
  },
}));

vi.mock('@/components/admin/modules/resources/hooks/useUploadedForms', () => ({
  useUploadedForms: () => state.uploads,
}));

vi.mock('@/components/admin/modules/resources/hooks/useResources', () => ({
  useResources: () => ({
    error: state.error,
    forms: state.forms,
    loading: state.loading,
    deleteResource: state.deleteResource,
    duplicateResource: state.duplicateResource,
    updateResource: state.updateResource,
    refresh: state.refresh,
  }),
}));
vi.mock('@/components/admin/modules/personnel/hooks/usePermissions', () => ({
  useCurrentUserPermissions: () => ({
    canDo: () => state.can,
    isSuperAdmin: state.superAdmin,
    isLoading: false,
  }),
}));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('@/components/shared/pdf/pdfPrint', () => ({ printPdfPreview: vi.fn(() => true) }));
const exportLetterAsDocx = vi.hoisted(() => vi.fn());
vi.mock('@/components/admin/modules/resources/templates/letterDocxExport', () => ({
  exportLetterAsDocx,
}));
// Leaving passes the form as saved, as the builder does: the one it opened
// with, or nothing for a new form left empty. "Leave with a new form" is a
// new form saved as `form-new`.
vi.mock('@/components/admin/modules/resources/builder/FormBuilder', () => ({
  FormBuilder: ({
    mode,
    initialData,
    onBack,
    onSave,
  }: {
    mode: string;
    initialData?: { id: string; category: string };
    onBack: (saved?: { id: string; category: string }) => void;
    onSave: () => void;
  }) => (
    <div>
      <p>Builder stub: {mode}</p>
      <button onClick={onSave}>Save in builder</button>
      <button
        onClick={() =>
          onBack(initialData && { id: initialData.id, category: initialData.category })
        }
      >
        Leave builder
      </button>
      <button onClick={() => onBack({ id: 'form-new', category: 'Forms' })}>
        Leave with a new form
      </button>
      <button onClick={() => onBack({ id: 'legal-2', category: 'Legal' })}>
        Leave with a legal source
      </button>
    </div>
  ),
}));
vi.mock('@/components/admin/modules/resources/builder/shell/SendFormDialog', () => ({
  SendFormDialog: ({ open, formName }: { open: boolean; formName: string }) =>
    open ? <div role="dialog">Send {formName}</div> : null,
}));
vi.mock('@/components/admin/modules/resources/components/library/UploadedFormView', () => ({
  UploadedFormView: ({ form, startFilling }: { form: { name: string }; startFilling: boolean }) => (
    <div>
      Uploaded page: {form.name}
      {startFilling ? ' (filling)' : ''}
    </div>
  ),
}));
vi.mock('@/components/admin/modules/resources/components/library/UploadFormDialog', () => ({
  UploadFormDialog: ({
    open,
    onUploaded,
  }: {
    open: boolean;
    onUploaded: (template: unknown) => void;
  }) =>
    open ? (
      <div role="dialog">
        <button
          onClick={() =>
            onUploaded({
              id: 'up-new',
              name: 'Discovery application',
              fields: [
                { id: 'f1', name: 'first', label: 'first', type: 'text', canonicalKey: 'x' },
                { id: 'f2', name: 'other', label: 'other', type: 'text' },
              ],
            })
          }
        >
          Finish the upload
        </button>
      </div>
    ) : null,
}));
vi.mock('@/components/admin/modules/resources/components/DynamicFormRenderer', () => ({
  default: ({ formName, data }: { formName: string; data: Record<string, unknown> }) => (
    <div>
      Form body: {formName} for {JSON.stringify(data).includes('Thandi') ? 'Thandi' : 'nobody'}
    </div>
  ),
}));
vi.mock('@/components/admin/modules/resources/components/LetterRenderer', () => ({
  LetterRenderer: ({ formName }: { formName: string }) => <div>Letter body: {formName}</div>,
}));
vi.mock('@/components/shared/ClientPicker', () => ({
  ClientPicker: ({ onSelect }: { onSelect: (c: unknown) => void }) => (
    <button
      onClick={() =>
        onSelect({
          id: 'c1',
          firstName: 'Thandi',
          lastName: 'Mokoena',
          email: 't@example.com',
          profile: {
            personalInformation: { idNumber: '8001015009087' },
            contactInformation: { cellphone: '0825550142' },
            residentialAddress: { streetAddress: '1 Main Rd', city: 'Cape Town' },
          },
        })
      }
    >
      Pick Thandi
    </button>
  ),
}));

import { FormsWorkspace } from '../FormsWorkspace';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.search}</div>;
}

function renderWorkspace(initial = '/') {
  return renderWithQueryClient(
    <MemoryRouter initialEntries={[initial]}>
      <FormsWorkspace />
      <LocationProbe />
    </MemoryRouter>,
  );
}

const where = () => screen.getByTestId('location').textContent ?? '';

const openMenu = async (name: string | RegExp) => {
  fireEvent.keyDown(screen.getByRole('button', { name }), { key: 'Enter' });
  return within(await screen.findByRole('menu'));
};

beforeEach(() => {
  vi.clearAllMocks();
  state.forms = FORMS;
  state.error = null;
  state.loading = false;
  state.can = true;
  state.superAdmin = false;
  state.deleteResource.mockResolvedValue(undefined);
  state.duplicateResource.mockResolvedValue(undefined);
  state.updateResource.mockResolvedValue(undefined);
  state.refresh.mockReset();
  state.refresh.mockResolvedValue(undefined);
  state.uploads.forms = [];
  state.uploads.loading = false;
  state.uploads.error = null;
  state.uploads.setArchived.mockResolvedValue(undefined);
  state.uploads.remove.mockResolvedValue(undefined);
});

describe('FormsWorkspace: the forms page', () => {
  it('lists the forms in use by name, with their kind and date, and the create actions', () => {
    renderWorkspace();
    expect(screen.getByRole('heading', { name: 'Forms' })).toBeTruthy();
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('button')[0].textContent)).toEqual([
      'Client consent form',
      'POPIA notice',
      'Welcome letter',
    ]);
    // The legal documents' sources belong to Legal; an archived form waits on its own shelf.
    expect(screen.queryByText('Privacy policy')).toBeNull();
    expect(screen.queryByText('Old risk form')).toBeNull();
    expect(screen.getByText('3 forms')).toBeTruthy();
    expect(within(rows[0]).getByText('Built form')).toBeTruthy();
    expect(within(rows[2]).getByText('Letter')).toBeTruthy();
    expect(within(rows[0]).getByText('17 Dec 2026')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Compose letter' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Build a form' })).toBeTruthy();
  });

  it('hides creating, editing and deleting from someone who may not', () => {
    state.can = false;
    renderWorkspace();
    expect(screen.queryByRole('button', { name: 'Build a form' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Compose letter' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit Client consent form' })).toBeNull();
    expect(screen.queryByRole('button', { name: /More actions/ })).toBeNull();
  });

  it('searches the forms, and clears a search that finds nothing', () => {
    renderWorkspace();
    const search = screen.getByRole('searchbox', { name: 'Search forms' });
    fireEvent.change(search, { target: { value: 'privacy' } });
    expect(screen.getByText('POPIA notice')).toBeTruthy();
    expect(screen.queryByText('Client consent form')).toBeNull();
    fireEvent.change(search, { target: { value: 'nothing like it' } });
    expect(screen.getByText('No forms match your search')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear the search' }));
    expect(screen.getByText('Client consent form')).toBeTruthy();
  });

  it('shows the archived forms on their own, and restores one', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Archived (1)' }));
    expect(screen.getByText('Old risk form')).toBeTruthy();
    expect(screen.queryByText('Client consent form')).toBeNull();
    const menu = await openMenu('More actions for Old risk form');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Restore' }));
    expect(state.updateResource).toHaveBeenCalledWith('old-1', { status: 'published' });
  });

  it('says there are no forms yet, and offers to build one', () => {
    state.forms = [FORMS[4]];
    renderWorkspace();
    expect(screen.getByText('No forms yet')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Build a form' })).toHaveLength(2);
  });

  it('shows a load failure as an error, not as an empty list', () => {
    state.forms = [];
    state.error = 'Request failed (400)';
    renderWorkspace();
    expect(screen.getByText('Unable to load forms')).toBeTruthy();
    expect(screen.queryByText('No forms yet')).toBeNull();
  });

  it('duplicates, archives and deletes from a row menu, confirming the delete', async () => {
    renderWorkspace();
    let menu = await openMenu('More actions for Client consent form');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Duplicate' }));
    expect(state.duplicateResource).toHaveBeenCalledWith('form-1');

    menu = await openMenu('More actions for Client consent form');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Archive' }));
    expect(state.updateResource).toHaveBeenCalledWith('form-1', { status: 'archived' });

    menu = await openMenu('More actions for Client consent form');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Delete' }));
    let confirm = within(await screen.findByRole('alertdialog'));
    expect(confirm.getByText(/permanently deletes “Client consent form”/)).toBeTruthy();
    fireEvent.click(confirm.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(state.deleteResource).not.toHaveBeenCalled();

    state.deleteResource.mockRejectedValueOnce(new Error('In use'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    menu = await openMenu('More actions for Client consent form');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Delete' }));
    confirm = within(await screen.findByRole('alertdialog'));
    fireEvent.click(confirm.getByRole('button', { name: 'Delete form' }));
    await waitFor(() => expect(state.deleteResource).toHaveBeenCalledWith('form-1'));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Delete failed', { description: 'In use' }),
    );
  });
});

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

  it('lists an uploaded PDF with the built forms, to open on its own', async () => {
    renderWorkspace();
    const row = screen.getByRole('button', { name: 'Allan Gray application' }).closest('tr')!;
    expect(within(row).getByText('Uploaded PDF')).toBeTruthy();
    // It is not built here: no Edit, and it is not ticked with the built forms.
    expect(within(row).queryByRole('button', { name: /^Edit/ })).toBeNull();
    expect(within(row).queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Select Client consent form' })).toBeTruthy();

    // Every form ticks the three built ones in use, not the uploaded PDF.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select every form' }));
    expect(await screen.findByText('3 forms selected')).toBeTruthy();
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

  it('opens an uploaded PDF ready to fill, and leaves it out of several opened together', async () => {
    renderWorkspace('/?form=up-1&fill=client');
    expect(await screen.findByText('Uploaded page: Allan Gray application (filling)')).toBeTruthy();
  });

  it('opens several forms together without an uploaded PDF among them', async () => {
    renderWorkspace('/?form=form-1,up-1');
    expect(await screen.findByText(/Form body: Client consent form/)).toBeTruthy();
    expect(screen.queryByText(/Uploaded page/)).toBeNull();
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

describe('FormsWorkspace: the builder', () => {
  it('opens as a page in the address; leaving a new form returns to the list', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Build a form' }));
    expect(await screen.findByText('Builder stub: form')).toBeTruthy();
    expect(where()).toContain('build=form');
    fireEvent.click(screen.getByRole('button', { name: 'Save in builder' }));
    expect(state.refresh).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Leave builder' }));
    await waitFor(() => expect(screen.getByText('Client consent form')).toBeTruthy());
    expect(where()).toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'Compose letter' }));
    expect(await screen.findByText('Builder stub: letter')).toBeTruthy();
  });

  it('edits a form from its row, and leaving returns to that form’s page', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Client consent form' }));
    expect(await screen.findByText('Builder stub: form')).toBeTruthy();
    expect(where()).toBe('?build=form-1');
    fireEvent.click(screen.getByRole('button', { name: 'Leave builder' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Client consent form' }),
    ).toBeTruthy();
    expect(where()).toBe('?form=form-1');
    expect(state.refresh).toHaveBeenCalled();
  });

  it('opens a new form’s page once the list has been read again with it in', async () => {
    let reload = () => {};
    state.refresh.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          reload = () => {
            state.forms = [...FORMS, form({ id: 'form-new', name: 'Annual review form' })];
            resolve();
          };
        }),
    );
    renderWorkspace('/?build=form');
    fireEvent.click(await screen.findByRole('button', { name: 'Leave with a new form' }));
    // Not before the list has it: the page would say the form was not found.
    expect(where()).toBe('?build=form');
    reload();
    await waitFor(() => expect(where()).toBe('?form=form-new'));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Annual review form' }),
    ).toBeTruthy();
    expect(screen.queryByText('Form not found')).toBeNull();
  });

  it('returns to the list from a form saved as a legal document’s source', async () => {
    renderWorkspace('/?build=form');
    fireEvent.click(await screen.findByRole('button', { name: 'Leave with a legal source' }));
    await waitFor(() => expect(where()).toBe(''));
  });

  it('opens an existing letter in the builder from a pasted link', async () => {
    renderWorkspace('/?build=letter-1');
    expect(await screen.findByText('Builder stub: letter')).toBeTruthy();
  });

  it('says so when the linked form does not exist, or could not load', async () => {
    const missing = renderWorkspace('/?build=missing');
    expect(await screen.findByText('Form not found')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Back to forms/ }));
    await waitFor(() => expect(screen.getByText('Client consent form')).toBeTruthy());
    missing.unmount();

    state.forms = [];
    state.error = 'Request failed (400)';
    renderWorkspace('/?build=missing');
    expect(await screen.findByText('Unable to open the form')).toBeTruthy();
  });
});

describe('FormsWorkspace: a form’s page', () => {
  it('opens from the form’s name, blank, and downloads it as a PDF', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Client consent form' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Client consent form' }),
    ).toBeTruthy();
    expect(where()).toBe('?form=form-1');
    expect(screen.getByText('Built form · updated 17 Dec 2026')).toBeTruthy();
    expect(await screen.findByText('Form body: Client consent form for nobody')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    const call = vi.mocked(printPdfPreview).mock.calls[0][0];
    expect(call.title).toBe('Client consent form');
    expect(call.isLetter).toBe(false);
    expect(call.root?.querySelector('[data-pdf-export-root="true"]')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Back to forms/ }));
    await waitFor(() => expect(where()).toBe(''));
  });

  it('fills the form with a client’s details, and names the download for them', async () => {
    renderWorkspace('/?form=form-1');
    expect(await screen.findByText('Form body: Client consent form for nobody')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'A client’s details' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pick Thandi' }));
    expect(await screen.findByText('Form body: Client consent form for Thandi')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(vi.mocked(printPdfPreview).mock.calls[0][0].title).toBe(
      'Client consent form - Thandi Mokoena',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Blank' }));
    expect(await screen.findByText('Form body: Client consent form for nobody')).toBeTruthy();
  });

  it('keeps its header off .flex-col, which the pages’ unlayered CSS forces on a wide screen', async () => {
    renderWorkspace('/?form=form-1');
    const title = await screen.findByRole('heading', { level: 1, name: 'Client consent form' });
    const header = title.closest('header') as HTMLElement;
    for (const element of [header, ...header.querySelectorAll('*')]) {
      expect(element.classList.contains('flex-col')).toBe(false);
    }
  });

  it('says when the PDF could not open', async () => {
    vi.mocked(printPdfPreview).mockReturnValueOnce(false);
    renderWorkspace('/?form=form-1');
    fireEvent.click(await screen.findByRole('button', { name: 'Download PDF' }));
    expect(toast.error).toHaveBeenCalledWith('The PDF could not open', expect.anything());
  });

  it('edits the form in the builder', async () => {
    renderWorkspace('/?form=form-1');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit form' }));
    expect(await screen.findByText('Builder stub: form')).toBeTruthy();
    expect(where()).toBe('?build=form-1');
  });

  it('offers Send to a super admin only, and never for an archived form', async () => {
    const plain = renderWorkspace('/?form=form-1');
    await screen.findByRole('heading', { level: 1, name: 'Client consent form' });
    expect(screen.queryByRole('button', { name: /Send to a client/ })).toBeNull();
    plain.unmount();

    state.superAdmin = true;
    const admin = renderWorkspace('/?form=form-1');
    fireEvent.click(await screen.findByRole('button', { name: /Send to a client/ }));
    expect(await screen.findByText('Send Client consent form')).toBeTruthy();
    admin.unmount();

    renderWorkspace('/?form=old-1');
    expect(await screen.findByText('Archived')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Send to a client/ })).toBeNull();
  });

  it('downloads a letter as a PDF on the letterhead, or as Word', async () => {
    renderWorkspace('/?form=letter-1');
    expect(await screen.findByText('Letter body: Welcome letter')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit letter' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(vi.mocked(printPdfPreview).mock.calls[0][0].isLetter).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Download Word' }));
    await waitFor(() =>
      expect(exportLetterAsDocx).toHaveBeenCalledWith([], { subject: 'Welcome' }, 'Welcome letter'),
    );
  });

  it('says so when the linked form does not exist', async () => {
    renderWorkspace('/?form=missing');
    expect(await screen.findByText('Form not found')).toBeTruthy();
  });
});

describe('FormsWorkspace: several forms together', () => {
  it('ticks forms, opens them together and downloads them as one PDF', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Client consent form' }));
    const bar = () => within(screen.getByRole('region', { name: 'Selected forms' }));
    expect(bar().getByText('1 form selected')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select every form' }));
    expect(bar().getByText('3 forms selected')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Clear the selection' }));
    expect(screen.queryByRole('region', { name: 'Selected forms' })).toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Client consent form' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Welcome letter' }));
    fireEvent.click(bar().getByRole('button', { name: 'Preview and download' }));

    expect(await screen.findByRole('heading', { level: 1, name: '2 forms' })).toBeTruthy();
    expect(where()).toBe('?form=form-1%2Cletter-1');
    expect(await screen.findByText('Form body: Client consent form for nobody')).toBeTruthy();
    expect(await screen.findByText('Letter body: Welcome letter')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit form' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    const call = vi.mocked(printPdfPreview).mock.calls[0][0];
    expect(call.title).toBe('2 forms');
    // A letter among them: its page rules are in, and the form's are always.
    expect(call.isLetter).toBe(true);
  });

  it('opens them ready to fill with a client’s details', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Client consent form' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select POPIA notice' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fill with a client’s details' }));
    expect(where()).toBe('?form=form-1%2Cform-2&fill=client');
    fireEvent.click(await screen.findByRole('button', { name: 'Pick Thandi' }));
    expect(await screen.findByText('Form body: POPIA notice for Thandi')).toBeTruthy();
    expect(screen.getByText('Form body: Client consent form for Thandi')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(vi.mocked(printPdfPreview).mock.calls[0][0].title).toBe('2 forms - Thandi Mokoena');
  });

  it('clears the selection from the bar', () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select POPIA notice' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByRole('region', { name: 'Selected forms' })).toBeNull();
  });
});
