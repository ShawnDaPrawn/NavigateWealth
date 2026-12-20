/**
 * A pack changed while its page is open: the page draws the pack's new forms
 * before Download PDF is offered again, even when a new form's renderer has
 * yet to load. In a file of its own, so the letter's renderer is loaded here
 * for the first time, behind a gate the test opens.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within, renderWithQueryClient } from '@/test/utils';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { resetState, state } from './formsWorkspaceStubs';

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
// The letter's renderer loads only when the gate opens, as a slow network would.
const letterGate = vi.hoisted(() => {
  let open = () => {};
  const ready = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { ready, open: () => open() };
});
vi.mock('@/components/admin/modules/resources/components/LetterRenderer', async () => {
  await letterGate.ready;
  return (await import('./formsWorkspaceStubs')).letterRendererModule;
});
vi.mock('@/components/shared/ClientPicker', stub('clientPickerModule'));

import { FormsWorkspace } from '../FormsWorkspace';

// A data router, as the app's.
function renderWorkspace(initial = '/') {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <FormsWorkspace />,
      },
    ],
    { initialEntries: [initial] },
  );
  return renderWithQueryClient(<RouterProvider router={router} />);
}

beforeEach(resetState);

describe('FormsWorkspace: a pack changed on its page', () => {
  it('keeps Download PDF off until a form added to the open pack has drawn', async () => {
    state.packs.packs = [{ id: 'pack-1', name: 'Annual review', formIds: ['form-1', 'form-2'] }];
    state.packs.update.mockImplementation(async (id: string, name: string, formIds: string[]) => {
      const pack = { id, name, formIds };
      state.packs.packs = [pack];
      return pack;
    });
    renderWorkspace('/?pack=pack-1');
    const ready = () =>
      !screen.getByRole('button', { name: 'Download PDF' }).hasAttribute('disabled');
    await waitFor(() => expect(ready()).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'Edit pack' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Edit pack' }));
    fireEvent.click(dialog.getByLabelText(/^Welcome letter/));
    fireEvent.click(dialog.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(
      screen.getByText(
        'A pack of 3 forms. They download as one PDF, each form starting on a new page.',
      ),
    ).toBeTruthy();

    // The letter's renderer is still loading, so the pages are not all drawn.
    expect(screen.queryByText('Letter body: Welcome letter')).toBeNull();
    expect(ready()).toBe(false);

    letterGate.open();
    expect(await screen.findByText('Letter body: Welcome letter')).toBeTruthy();
    await waitFor(() => expect(ready()).toBe(true));
  });
});
