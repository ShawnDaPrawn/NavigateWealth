/**
 * FormBuilder — Render / Characterization Test (Phase 4)
 * =======================================================
 *
 * Locks the mount contract and the top bar. The builder only builds: a new
 * form starts on an empty page (no templates), there is no Fill, Print or
 * Send (they are on the form's own page), and Back saves what is not saved
 * before it leaves.
 *
 * Heavy sub-components (FormCanvas, PropertiesPanel) are mocked to avoid
 * complex canvas/registry usage. api is mocked to prevent real HTTP calls on
 * autosave.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@/test/utils';

const { mockApiPost, mockApiPut } = vi.hoisted(() => ({
  mockApiPost: vi.fn(),
  mockApiPut: vi.fn(),
}));

vi.mock('@/utils/api', () => ({
  api: {
    get: vi.fn().mockResolvedValue({}),
    post: mockApiPost,
    put: mockApiPut,
    delete: vi.fn(),
  },
}));

vi.mock('@/components/admin/modules/resources/builder/FormCanvas', () => ({
  FormCanvas: () => null,
}));

// With nothing selected the inspector shows "This form"; with a block
// selected, a marker naming it stands in for its settings.
vi.mock('@/components/admin/modules/resources/builder/PropertiesPanel', () => ({
  PropertiesPanel: ({ block, formPanel }: { block: { id: string } | null; formPanel: unknown }) =>
    block ? <p>Settings for {block.id}</p> : formPanel,
}));

const { toast } = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('sonner', () => ({ toast }));

const perm = vi.hoisted(() => ({ isSuperAdmin: false }));
vi.mock('@/components/admin/modules/personnel', () => ({
  useCurrentUserPermissions: () => ({ isSuperAdmin: perm.isSuperAdmin }),
}));

import { FormBuilder } from '../FormBuilder';

const noop = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  perm.isSuperAdmin = false;
  mockApiPost.mockResolvedValue({});
  mockApiPut.mockResolvedValue({});
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('FormBuilder', () => {
  it('renders without throwing in letter mode', () => {
    const { container } = render(<FormBuilder onBack={noop} mode="letter" />);
    expect(container).toBeTruthy();
  });

  it('shows Save in letter mode', () => {
    render(<FormBuilder onBack={noop} mode="letter" />);
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    // FormCanvas reads this exact name as "no subject yet" on a new letter.
    expect(screen.getByRole('textbox', { name: 'Letter name' })).toHaveProperty(
      'value',
      'Company Letter',
    );
  });

  it('shows Save and the form name for a form being edited', () => {
    render(<FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form' }} />);
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Form name' })).toHaveProperty('value', 'Test Form');
  });

  it('opens a new form on an empty page, with no templates to choose from', () => {
    render(<FormBuilder onBack={noop} mode="form" />);
    expect(screen.getByRole('textbox', { name: 'Form name' })).toHaveProperty(
      'value',
      'Untitled form',
    );
    expect(screen.queryByText(/template/i)).toBeNull();
    expect(screen.getByText('Not saved yet')).toBeTruthy();
  });

  it('only builds: no Fill, Print or Send, for a form or a letter, whoever is signed in', () => {
    perm.isSuperAdmin = true;
    const form = render(
      <FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form' }} />,
    );
    for (const name of [/^Design$/, /^Fill/, /^Print/, /^Send/]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    form.unmount();
    render(<FormBuilder onBack={noop} mode="letter" />);
    for (const name of [/^Fill/, /^Print/, /^Send/]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
  });

  it('keeps undo and redo together, apart from the name and Save', () => {
    render(<FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form' }} />);
    const history = screen.getByRole('group', { name: 'History' });
    expect(within(history).getByRole('button', { name: 'Undo' })).toHaveProperty('disabled', true);
    expect(within(history).getByRole('button', { name: 'Redo' })).toHaveProperty('disabled', true);
    expect(within(history).queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('lists the keyboard shortcuts from the top bar and with "?"', () => {
    render(<FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form' }} />);
    const topBar = screen.getByRole('banner');
    fireEvent.click(within(topBar).getByRole('button', { name: 'Keyboard shortcuts' }));
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.keyDown(document.body, { key: '?' });
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
  });

  it('goes back to the form without saving when nothing changed', async () => {
    const back = vi.fn();
    render(
      <FormBuilder
        onBack={back}
        initialData={{ id: 'f-1', name: 'Test Form', category: 'Forms' }}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Back to the form' }));
    });
    expect(back).toHaveBeenCalledWith({ id: 'f-1', category: 'Forms' });
    expect(mockApiPut).not.toHaveBeenCalled();
  });

  // Autosave waits five seconds, and leaving cancelled it: a change made just
  // before Back was lost, and the form's page showed the form as it was.
  it('saves a change before going back, so the form’s page shows it', async () => {
    const back = vi.fn();
    mockApiPut.mockResolvedValue({ resource: { id: 'f-1' } });
    render(
      <FormBuilder
        onBack={back}
        initialData={{ id: 'f-1', name: 'Test Form', category: 'Forms' }}
      />,
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'Form name' }), {
      target: { value: 'Renamed Form' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Back to the form' }));
    });
    expect(mockApiPut).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockApiPut.mock.calls[0])).toContain('Renamed Form');
    expect(back).toHaveBeenCalledWith({ id: 'f-1', category: 'Forms' });
    expect(mockApiPut.mock.invocationCallOrder[0]).toBeLessThan(back.mock.invocationCallOrder[0]);
    // Found in the browser: the toast called the form a "form template".
    expect(toast.success).toHaveBeenCalledWith('Form saved');
  });

  it('stays in the builder, changes kept, when the save before going back fails', async () => {
    const back = vi.fn();
    mockApiPut.mockRejectedValue(new Error('Network down'));
    render(<FormBuilder onBack={back} initialData={{ id: 'f-1', name: 'Test Form' }} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Form name' }), {
      target: { value: 'Renamed Form' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Back to the form' }));
    });
    expect(back).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('The form could not be saved', {
      description: 'Network down',
    });
    expect(screen.getByRole('textbox', { name: 'Form name' })).toHaveProperty(
      'value',
      'Renamed Form',
    );
  });

  it('leaves a new form unsaved when nothing was added, and saves one that was', async () => {
    const back = vi.fn();
    const empty = render(<FormBuilder onBack={back} mode="form" />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Back to forms' }));
    });
    expect(back).toHaveBeenCalledWith(undefined);
    expect(mockApiPost).not.toHaveBeenCalled();
    empty.unmount();

    back.mockClear();
    mockApiPost.mockResolvedValue({ resource: { id: 'new-1' } });
    render(<FormBuilder onBack={back} mode="form" />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Form name' }), {
      target: { value: 'Annual review' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Back to forms' }));
    });
    expect(mockApiPost).toHaveBeenCalledTimes(1);
    expect(back).toHaveBeenCalledWith({ id: 'new-1', category: 'Forms' });
  });

  it('counts the form checks, lists them in This form, and opens the block a check is about', () => {
    const blocks = [
      { id: 'h1', type: 'section_header', data: { number: '1.', title: 'Lifestyle' } },
      { id: 'h2', type: 'section_header', data: { number: '2.', title: 'Health' } },
      { id: 'g1', type: 'field_grid', data: { columns: 2, fields: [{ label: '' }] } },
    ];
    render(<FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form', blocks }} />);
    fireEvent.click(screen.getByRole('button', { name: '2 to check' }));
    const list = screen.getByRole('region', { name: /Checks/ });
    expect(list.textContent).toContain('Nothing in this sectionSection 1 · Lifestyle');
    expect(list.textContent).toContain('Field 1 has no labelDetails grid · Section 2 · Health');
    fireEvent.click(screen.getByRole('button', { name: /Field 1 has no label/ }));
    expect(screen.getByText('Settings for g1')).toBeTruthy();
  });
});
