/**
 * FormsWorkspace: the forms list, the builder as a page in the address, the
 * pre-fill flow, selection, and the row actions. It was the "Forms &
 * documents" tab of Resources and is mounted by Compliance's Form builder tab.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within, renderWithQueryClient } from '@/test/utils';
import { MemoryRouter, useLocation } from 'react-router';
import { toast } from 'sonner';
import { api } from '@/utils/api';

const form = (over: Record<string, unknown>) => ({
  id: 'form-1',
  name: 'Client consent form',
  category: 'Forms',
  description: 'POPIA and FAIS consents',
  version: '1.0',
  lastUpdated: '1/1/2026',
  downloads: 0,
  size: 'Dynamic',
  isPopular: false,
  fields: [],
  clientTypes: ['Universal'],
  renderer: 'dynamic',
  blocks: [],
  status: 'published',
  ...over,
});
const FORMS = [
  form({}),
  form({
    id: 'letter-1',
    name: 'Welcome letter',
    category: 'Letters',
    renderer: 'letter',
    letterMeta: {},
  }),
];

const state = vi.hoisted(() => ({
  error: null as string | null,
  loading: false,
  listed: true,
  can: true,
  deleteResource: vi.fn(),
  duplicateResource: vi.fn(),
  updateResource: vi.fn(),
  refresh: vi.fn(),
  updateFilters: vi.fn(),
}));

vi.mock('@/components/admin/modules/resources/hooks/useResources', () => ({
  useResources: () => ({
    error: state.error,
    forms: FORMS,
    filteredForms: state.listed ? FORMS : [],
    categories: ['Forms', 'Letters'],
    clientTypes: ['Universal'],
    loading: state.loading,
    filters: { search: '', category: 'all', clientType: 'all', status: 'all' },
    deleteResource: state.deleteResource,
    duplicateResource: state.duplicateResource,
    updateResource: state.updateResource,
    updateFilters: state.updateFilters,
    refresh: state.refresh,
  }),
}));
vi.mock('@/components/admin/modules/personnel/hooks/usePermissions', () => ({
  useCurrentUserPermissions: () => ({ canDo: () => state.can, isLoading: false }),
}));
vi.mock('@/utils/api', () => ({
  api: { get: vi.fn().mockResolvedValue([]), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('@/components/admin/modules/resources/builder/FormBuilder', () => ({
  FormBuilder: ({
    mode,
    onBack,
    onSave,
  }: {
    mode: string;
    onBack: () => void;
    onSave: () => void;
  }) => (
    <div>
      <p>Builder stub: {mode}</p>
      <button onClick={onSave}>Save in builder</button>
      <button onClick={onBack}>Leave builder</button>
    </div>
  ),
}));
vi.mock('@/components/admin/modules/resources/PdfTemplateViewer', () => ({
  PdfTemplateViewer: ({
    open,
    title,
    children,
    onOpenChange,
  }: {
    open: boolean;
    title: string;
    children: React.ReactNode;
    onOpenChange: (open: boolean) => void;
  }) =>
    open ? (
      <div role="region" aria-label="Viewer">
        <p>Viewer: {title}</p>
        {children}
        <button onClick={() => onOpenChange(false)}>Close viewer</button>
      </div>
    ) : null,
}));
vi.mock('@/components/admin/modules/resources/components/DynamicFormRenderer', () => ({
  default: ({
    formName,
    data,
  }: {
    formName: string;
    data: { client?: { firstName?: string } };
  }) => (
    <div>
      Form body: {formName} for {JSON.stringify(data).includes('Thandi') ? 'Thandi' : 'nobody'}
    </div>
  ),
}));
vi.mock('@/components/admin/modules/resources/components/LetterRenderer', () => ({
  LetterRenderer: ({ formName }: { formName: string }) => <div>Letter body: {formName}</div>,
}));
vi.mock('@/components/admin/modules/resources/forms/ClientConsentForm', () => ({
  default: () => <div>Demo consent body</div>,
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

const openMenu = async (name: string | RegExp) => {
  fireEvent.keyDown(screen.getByRole('button', { name }), { key: 'Enter' });
  return screen.findByRole('menu');
};

beforeEach(() => {
  vi.clearAllMocks();
  state.error = null;
  state.loading = false;
  state.listed = true;
  state.can = true;
  state.deleteResource.mockResolvedValue(undefined);
});

describe('FormsWorkspace', () => {
  it('lists the forms with the create actions', () => {
    renderWorkspace();
    expect(screen.getByRole('heading', { name: 'Forms and letters' })).toBeTruthy();
    expect(screen.getByText('Client consent form')).toBeTruthy();
    expect(screen.getByText('Welcome letter')).toBeTruthy();
    expect(screen.getByText('2 forms')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Compose letter' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Build new form' })).toBeTruthy();
  });

  it('hides creating from someone who may not', () => {
    state.can = false;
    renderWorkspace();
    expect(screen.queryByRole('button', { name: 'Build new form' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Compose letter' })).toBeNull();
  });

  it('opens the builder as a page in the address, and Back returns to the list', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Build new form' }));
    expect(await screen.findByText('Builder stub: form')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toContain('build=form');
    fireEvent.click(screen.getByRole('button', { name: 'Save in builder' }));
    expect(state.refresh).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Leave builder' }));
    await waitFor(() => expect(screen.getByText('Client consent form')).toBeTruthy());
    expect(screen.getByTestId('location').textContent).not.toContain('build=');

    fireEvent.click(screen.getByRole('button', { name: 'Compose letter' }));
    expect(await screen.findByText('Builder stub: letter')).toBeTruthy();
  });

  it('opens an existing form or letter in the builder from a pasted link', async () => {
    const first = renderWorkspace('/?build=form-1');
    expect(await screen.findByText('Builder stub: form')).toBeTruthy();
    first.unmount();
    renderWorkspace('/?build=letter-1');
    expect(await screen.findByText('Builder stub: letter')).toBeTruthy();
  });

  it('says so when the linked form does not exist', async () => {
    renderWorkspace('/?build=missing');
    expect(await screen.findByText('Form template not found')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Back to forms/ }));
    await waitFor(() => expect(screen.getByText('Client consent form')).toBeTruthy());
  });

  it('shows a load failure as an error, on the list and on a linked form', async () => {
    state.error = 'Request failed (400)';
    const list = renderWorkspace();
    expect(await screen.findByText('Unable to load forms')).toBeTruthy();
    expect(screen.queryByText('No forms available')).toBeNull();
    list.unmount();

    renderWorkspace('/?build=missing');
    expect(await screen.findByText('Unable to open the form template')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Back to forms/ }));
    expect(await screen.findByText('Unable to load forms')).toBeTruthy();
  });

  it('previews a form and a letter without a client', async () => {
    renderWorkspace();
    fireEvent.click(screen.getAllByRole('button', { name: 'Preview' })[0]);
    expect(await screen.findByText('Form body: Client consent form for nobody')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close viewer' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Viewer' })).toBeNull());
    fireEvent.click(screen.getAllByRole('button', { name: 'Preview' })[1]);
    expect(await screen.findByText('Letter body: Welcome letter')).toBeTruthy();
  });

  it('pre-fills a form with the chosen client', async () => {
    renderWorkspace();
    fireEvent.click(screen.getAllByRole('button', { name: 'Pre-fill' })[0]);
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Forms to pre-fill (1)')).toBeTruthy();
    const go = dialog.getByRole('button', { name: 'Pre-fill' });
    expect((go as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(await dialog.findByRole('button', { name: 'Pick Thandi' }));
    fireEvent.click(go);
    expect(await screen.findByText('Form body: Client consent form for Thandi')).toBeTruthy();
  });

  it('pre-fills several selected forms and steps between them', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Client consent form' }));
    expect(screen.getByText('1 selected')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(screen.getByText('2 selected')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Deselect all' }));
    expect(screen.queryByText(/selected$/)).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Client consent form' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Welcome letter' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Welcome letter' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Welcome letter' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pre-fill selected' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(/All 2 selected forms will be pre-filled/)).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Preview empty' }));
    expect(await screen.findByText('Viewer: Client consent form (1 of 2)')).toBeTruthy();
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Viewer' })).getByRole('button', {
        name: 'Welcome letter',
      }),
    );
    expect(await screen.findByText('Letter body: Welcome letter')).toBeTruthy();
  });

  it('cancels the pre-fill dialog', async () => {
    renderWorkspace();
    fireEvent.click(screen.getAllByRole('button', { name: 'Pre-fill' })[0]);
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('edits, duplicates and deletes from a card menu, confirming the delete', async () => {
    renderWorkspace();
    let menu = within(await openMenu('More actions for Client consent form'));
    fireEvent.click(menu.getByRole('menuitem', { name: 'Duplicate' }));
    expect(state.duplicateResource).toHaveBeenCalledWith('form-1');

    menu = within(await openMenu('More actions for Client consent form'));
    fireEvent.click(menu.getByRole('menuitem', { name: 'Delete' }));
    let confirm = within(await screen.findByRole('alertdialog'));
    expect(
      confirm.getByText(/permanently deletes the “Client consent form” template/),
    ).toBeTruthy();
    fireEvent.click(confirm.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(state.deleteResource).not.toHaveBeenCalled();

    state.deleteResource.mockRejectedValueOnce(new Error('In use'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    menu = within(await openMenu('More actions for Client consent form'));
    fireEvent.click(menu.getByRole('menuitem', { name: 'Delete' }));
    confirm = within(await screen.findByRole('alertdialog'));
    fireEvent.click(confirm.getByRole('button', { name: 'Delete template' }));
    await waitFor(() => expect(state.deleteResource).toHaveBeenCalledWith('form-1'));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Delete failed', { description: 'In use' }),
    );

    menu = within(await openMenu('More actions for Client consent form'));
    fireEvent.click(menu.getByRole('menuitem', { name: 'Edit in builder' }));
    expect(await screen.findByText('Builder stub: form')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toContain('build=form-1');
  });

  it('shows the demo template', async () => {
    renderWorkspace();
    const menu = within(await openMenu('More actions'));
    fireEvent.click(menu.getByRole('menuitem', { name: 'View demo template' }));
    expect(await screen.findByText('Demo consent body')).toBeTruthy();
    expect(screen.getByText('Viewer: Client Consent Form (Demo)')).toBeTruthy();
  });

  it('seeds the legal documents and reports what happened', async () => {
    const post = vi.mocked(api.post);
    renderWorkspace();
    const seed = async () => {
      const menu = within(await openMenu('More actions'));
      fireEvent.click(menu.getByRole('menuitem', { name: 'Seed legal documents' }));
    };

    post.mockResolvedValueOnce({ seeded: 2, skipped: 1, total: 3 });
    await seed();
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('2 legal documents created', {
        description: '1 already existed and were skipped.',
      }),
    );
    expect(post.mock.calls[0][0]).toBe('/resources/legal/seed');
    expect(state.refresh).toHaveBeenCalled();

    post.mockResolvedValueOnce({ seeded: 1, skipped: 0, total: 1 });
    await seed();
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('1 legal document created', {
        description: 'All 1 templates are now available.',
      }),
    );

    post.mockResolvedValueOnce({ seeded: 0, skipped: 3, total: 3 });
    await seed();
    await waitFor(() => expect(toast.info).toHaveBeenCalled());

    vi.spyOn(console, 'error').mockImplementation(() => {});
    post.mockRejectedValueOnce(new Error('Forbidden'));
    await seed();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Failed to seed legal documents', {
        description: 'Forbidden',
      }),
    );
  });

  it('says there are no forms when the list is empty', () => {
    state.listed = false;
    renderWorkspace();
    expect(screen.getByText('No forms available')).toBeTruthy();
  });
});
