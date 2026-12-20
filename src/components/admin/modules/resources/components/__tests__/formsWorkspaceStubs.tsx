/**
 * What the FormsWorkspace tests put in place of the data hooks and the heavy
 * pages: the forms, the state the hooks read, and a stand-in for each mocked
 * module. Each test file's `vi.mock` factory loads its stand-in from here, so
 * this file imports nothing that is mocked.
 */
import { useEffect } from 'react';
import { vi } from 'vitest';

export const form = (over: Record<string, unknown>) => ({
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

export const FORMS = [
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

export const state = {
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
    link: vi.fn(),
    remove: vi.fn(),
  },
  packs: {
    packs: [] as Array<{ id: string; name: string; formIds: string[] }>,
    truncated: false,
    loading: false,
    error: null as string | null,
    refresh: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  },
};

// An uploaded PDF among several: its sheets draw at once, filled for the client,
// unless a test says they cannot be drawn.
export const sheetState = { value: 'drawn' };

/** Back to the forms in use, nothing uploaded, every action allowed and working. */
export function resetState() {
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
  state.uploads.link.mockImplementation(async (id: string, fields: unknown[]) => ({ id, fields }));
  state.packs.packs = [];
  state.packs.truncated = false;
  state.packs.loading = false;
  state.packs.error = null;
  state.packs.create.mockImplementation(async (name: string, formIds: string[]) => ({
    id: 'pack-new',
    name,
    formIds,
  }));
  state.packs.update.mockImplementation(async (id: string, name: string, formIds: string[]) => ({
    id,
    name,
    formIds,
  }));
  state.packs.remove.mockResolvedValue(undefined);
  sheetState.value = 'drawn';
}

export const uploadedFormsModule = { useUploadedForms: () => state.uploads };

export const formPacksModule = { useFormPacks: () => state.packs };

export const resourcesModule = {
  useResources: () => ({
    error: state.error,
    forms: state.forms,
    loading: state.loading,
    deleteResource: state.deleteResource,
    duplicateResource: state.duplicateResource,
    updateResource: state.updateResource,
    refresh: state.refresh,
  }),
};

export const permissionsModule = {
  useCurrentUserPermissions: () => ({
    canDo: () => state.can,
    isSuperAdmin: state.superAdmin,
    isLoading: false,
  }),
};

export const sonnerModule = { toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } };

export const pdfPrintModule = { printPdfPreview: vi.fn(() => true) };

export const letterDocxModule = { exportLetterAsDocx: vi.fn() };

export const letterheadDocxModule = { downloadBlankLetterhead: vi.fn(async () => {}) };

// Leaving passes the form as saved, as the builder does: the one it opened
// with, or nothing for a new form left empty. "Leave with a new form" is a
// new form saved as `form-new`.
export const builderModule = {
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
};

export const sendDialogModule = {
  SendFormDialog: ({ open, formName }: { open: boolean; formName: string }) =>
    open ? <div role="dialog">Send {formName}</div> : null,
};

export const uploadedViewModule = {
  UploadedFormView: ({
    form,
    startFilling,
    onLinkBoxes,
  }: {
    form: { name: string };
    startFilling: boolean;
    onLinkBoxes?: () => void;
  }) => (
    <div>
      Uploaded page: {form.name}
      {startFilling ? ' (filling)' : ''}
      {onLinkBoxes && <button onClick={onLinkBoxes}>Link the boxes</button>}
    </div>
  ),
};

export const uploadDialogModule = {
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
};

export const uploadedSheetsModule = {
  default: function Sheets({
    form,
    client,
    onStateChange,
  }: {
    form: { id: string; name: string };
    client: { firstName: string } | null;
    onStateChange?: (id: string, state: string) => void;
  }) {
    useEffect(() => onStateChange?.(form.id, sheetState.value), [form.id, onStateChange]);
    return (
      <div className="nw-pdf-sheet">
        Sheets: {form.name} for {client?.firstName ?? 'nobody'}
      </div>
    );
  },
};

export const fillNoteModule = {
  UploadedFormFillNote: ({
    form,
    client,
  }: {
    form: { name: string };
    client: { firstName: string };
  }) => (
    <div role="status">
      {form.name}: filled for {client.firstName}
    </div>
  ),
};

export const formRendererModule = {
  default: ({ formName, data }: { formName: string; data: Record<string, unknown> }) => (
    <div>
      Form body: {formName} for {JSON.stringify(data).includes('Thandi') ? 'Thandi' : 'nobody'}
    </div>
  ),
};

export const letterRendererModule = {
  LetterRenderer: ({ formName }: { formName: string }) => <div>Letter body: {formName}</div>,
};

export const clientPickerModule = {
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
};
