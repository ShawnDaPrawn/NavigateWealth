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
import { act, fireEvent, render, renderInRouter, screen, within } from '@/test/utils';
import { createMemoryRouter, RouterProvider } from 'react-router';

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
    const { container } = renderInRouter(<FormBuilder onBack={noop} mode="letter" />);
    expect(container).toBeTruthy();
  });

  it('shows Save in letter mode', () => {
    renderInRouter(<FormBuilder onBack={noop} mode="letter" />);
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    // FormCanvas reads this exact name as "no subject yet" on a new letter.
    expect(screen.getByRole('textbox', { name: 'Letter name' })).toHaveProperty(
      'value',
      'Company Letter',
    );
  });

  it('shows Save and the form name for a form being edited', () => {
    renderInRouter(<FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form' }} />);
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Form name' })).toHaveProperty('value', 'Test Form');
  });

  it('opens a new form on an empty page, with no templates to choose from', () => {
    renderInRouter(<FormBuilder onBack={noop} mode="form" />);
    expect(screen.getByRole('textbox', { name: 'Form name' })).toHaveProperty(
      'value',
      'Untitled form',
    );
    expect(screen.queryByText(/template/i)).toBeNull();
    expect(screen.getByText('Not saved yet')).toBeTruthy();
  });

  it('only builds: no Fill, Print or Send, for a form or a letter, whoever is signed in', () => {
    perm.isSuperAdmin = true;
    const form = renderInRouter(
      <FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form' }} />,
    );
    for (const name of [/^Design$/, /^Fill/, /^Print/, /^Send/]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    form.unmount();
    renderInRouter(<FormBuilder onBack={noop} mode="letter" />);
    for (const name of [/^Fill/, /^Print/, /^Send/]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
  });

  it('keeps undo and redo together, apart from the name and Save', () => {
    renderInRouter(<FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form' }} />);
    const history = screen.getByRole('group', { name: 'History' });
    expect(within(history).getByRole('button', { name: 'Undo' })).toHaveProperty('disabled', true);
    expect(within(history).getByRole('button', { name: 'Redo' })).toHaveProperty('disabled', true);
    expect(within(history).queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('lists the keyboard shortcuts from the top bar and with "?"', () => {
    renderInRouter(<FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form' }} />);
    const topBar = screen.getByRole('banner');
    fireEvent.click(within(topBar).getByRole('button', { name: 'Keyboard shortcuts' }));
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.keyDown(document.body, { key: '?' });
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
  });

  it('goes back to the form without saving when nothing changed', async () => {
    const back = vi.fn();
    renderInRouter(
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
    renderInRouter(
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
    renderInRouter(<FormBuilder onBack={back} initialData={{ id: 'f-1', name: 'Test Form' }} />);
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

  // Two saves under way at once can reach the server in the wrong order, and the
  // older one would then stay.
  it('sends the save on the way out after the one still under way', async () => {
    vi.useFakeTimers();
    try {
      const back = vi.fn();
      const answers: ((value: unknown) => void)[] = [];
      mockApiPut.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
      renderInRouter(<FormBuilder onBack={back} initialData={{ id: 'f-1', name: 'Test Form' }} />);
      const name = screen.getByRole('textbox', { name: 'Form name' });
      fireEvent.change(name, { target: { value: 'First change' } });
      await act(async () => void vi.advanceTimersByTime(5000));
      expect(mockApiPut).toHaveBeenCalledTimes(1);

      fireEvent.change(name, { target: { value: 'Second change' } });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Back to the form' }));
      });
      expect(mockApiPut).toHaveBeenCalledTimes(1);

      await act(async () => answers[0]({ resource: { id: 'f-1' } }));
      expect(JSON.stringify(mockApiPut.mock.calls[1])).toContain('Second change');
      expect(back).not.toHaveBeenCalled();
      await act(async () => answers[1]({ resource: { id: 'f-1' } }));
      expect(back).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  // The list behind the builder is read again whenever the window is looked at.
  // Its copy of the form, saved a moment ago, then took the place of the page:
  // the last changes and every "Undo" were gone.
  it('keeps what was changed when the list behind it is read again', async () => {
    const stored = { id: 'f-1', name: 'Test Form', updatedAt: '2026-12-01T08:00:00Z' };
    const builder = renderInRouter(<FormBuilder onBack={noop} initialData={stored} />);
    const name = () => screen.getByRole('textbox', { name: 'Form name' }) as HTMLInputElement;
    const undo = () => screen.getByRole('button', { name: /^Undo/ }) as HTMLButtonElement;
    expect(undo().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /^Text ?Paragraphs/ }));
    fireEvent.change(name(), { target: { value: 'Renamed' } });
    expect(undo().disabled).toBe(false);

    const saved = { ...stored, updatedAt: '2026-12-01T08:05:00Z' };
    builder.rerender(<FormBuilder onBack={noop} initialData={saved} />);
    expect(name().value).toBe('Renamed');
    expect(screen.getByText(/^Settings for /)).toBeTruthy();
    expect(undo().disabled).toBe(false);
  });

  it('shows the newer version of a form that was not touched yet', async () => {
    const stored = { id: 'f-1', name: 'Test Form', updatedAt: '2026-12-01T08:00:00Z' };
    const builder = renderInRouter(<FormBuilder onBack={noop} initialData={stored} />);
    const newer = { ...stored, name: 'Changed elsewhere', updatedAt: '2026-12-02T08:00:00Z' };
    builder.rerender(<FormBuilder onBack={noop} initialData={newer} />);
    expect(screen.getByRole('textbox', { name: 'Form name' })).toHaveProperty(
      'value',
      'Changed elsewhere',
    );
    expect(screen.getByText(/^Saved/)).toBeTruthy();
    expect(mockApiPut).not.toHaveBeenCalled();
  });

  it.each([
    ['a stored form', { id: 'f-1', name: 'Test Form', category: 'Forms' }, mockApiPut],
    ['a new form', undefined, mockApiPost],
  ])('saves what was typed while %s was being saved', async (_which, initialData, send) => {
    const back = vi.fn();
    let answer: (value: unknown) => void = () => {};
    send.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    mockApiPut.mockResolvedValue({ resource: { id: 'f-1' } });
    renderInRouter(<FormBuilder onBack={back} initialData={initialData} />);
    const name = screen.getByRole('textbox', { name: 'Form name' });
    fireEvent.change(name, { target: { value: 'First' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.change(name, { target: { value: 'First and more' } });
    await act(async () => answer({ resource: { id: 'f-1' } }));
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Back to the form' }));
    });
    expect(JSON.stringify(mockApiPut.mock.lastCall)).toContain('First and more');
    expect(back).toHaveBeenCalledWith({ id: 'f-1', category: 'Forms' });
  });

  it('leaves a new form unsaved when nothing was added, and saves one that was', async () => {
    const back = vi.fn();
    const empty = renderInRouter(<FormBuilder onBack={back} mode="form" />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Back to forms' }));
    });
    expect(back).toHaveBeenCalledWith(undefined);
    expect(mockApiPost).not.toHaveBeenCalled();
    empty.unmount();

    back.mockClear();
    mockApiPost.mockResolvedValue({ resource: { id: 'new-1' } });
    renderInRouter(<FormBuilder onBack={back} mode="form" />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Form name' }), {
      target: { value: 'Annual review' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Back to forms' }));
    });
    expect(mockApiPost).toHaveBeenCalledTimes(1);
    expect(back).toHaveBeenCalledWith({ id: 'new-1', category: 'Forms' });
  });

  it('asks before a new form is left for another page, and can save it on the way', async () => {
    const router = createMemoryRouter(
      [
        { path: '/clients', element: <p>The clients</p> },
        { path: '/builder', element: <FormBuilder onBack={noop} mode="form" /> },
      ],
      { initialEntries: ['/builder'] },
    );
    render(<RouterProvider router={router} />);
    const name = () => screen.getByRole('textbox', { name: 'Form name' }) as HTMLInputElement;
    const press = (label: string) =>
      act(async () => void fireEvent.click(screen.getByRole('button', { name: label })));
    fireEvent.change(name(), { target: { value: 'Annual review' } });
    await act(() => router.navigate('/clients'));
    expect(screen.getByRole('alertdialog').textContent).toContain(
      'The last changes to this form are not saved yet.',
    );

    // A save that is refused keeps the form on the screen.
    mockApiPost.mockRejectedValueOnce(new Error('Network down'));
    await press('Save & Leave');
    expect(router.state.location.pathname).toBe('/builder');
    expect(name().value).toBe('Annual review');

    mockApiPost.mockResolvedValue({ resource: { id: 'new-1' } });
    await act(() => router.navigate('/clients'));
    await press('Save & Leave');
    expect(JSON.stringify(mockApiPost.mock.lastCall)).toContain('Annual review');
    expect(screen.getByText('The clients')).toBeTruthy();
  });

  it('counts the form checks, lists them in This form, and opens the block a check is about', () => {
    const blocks = [
      { id: 'h1', type: 'section_header', data: { number: '1.', title: 'Lifestyle' } },
      { id: 'h2', type: 'section_header', data: { number: '2.', title: 'Health' } },
      { id: 'g1', type: 'field_grid', data: { columns: 2, fields: [{ label: '' }] } },
    ];
    renderInRouter(
      <FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form', blocks }} />,
    );
    fireEvent.click(screen.getByRole('button', { name: '2 to check' }));
    const list = screen.getByRole('region', { name: /Checks/ });
    expect(list.textContent).toContain('Nothing in this sectionSection 1 · Lifestyle');
    expect(list.textContent).toContain('Field 1 has no labelDetails grid · Section 2 · Health');
    fireEvent.click(screen.getByRole('button', { name: /Field 1 has no label/ }));
    expect(screen.getByText('Settings for g1')).toBeTruthy();
  });
});
