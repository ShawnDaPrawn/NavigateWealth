/**
 * FormBuilder — Render / Characterization Test (Phase 4)
 * =======================================================
 *
 * Locks the mount contract and the top bar: Save, the Design / Fill / Print
 * switch and the keyboard shortcuts list.
 *
 * mode='letter' bypasses the TemplateGallery overlay (which shows for new
 * forms). Heavy sub-components (Toolbox, FormCanvas, PropertiesPanel,
 * InteractiveFormRenderer) are mocked to avoid complex canvas/registry usage.
 * api is mocked to prevent real HTTP calls on autosave.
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

// The Fill view's form stands in as one button that answers the name.
vi.mock('@/components/admin/modules/resources/builder/InteractiveFormRenderer', () => ({
  InteractiveFormRenderer: ({ onChange }: { onChange: (key: string, value: unknown) => void }) => (
    <button type="button" onClick={() => onChange('fullName', 'Thabo Mokoena')}>
      Answer the name
    </button>
  ),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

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
    expect(screen.getByRole('textbox', { name: 'Letter name' })).toBeTruthy();
  });

  it('shows Save and the form name for a form being edited', () => {
    render(<FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form' }} />);
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Form name' })).toHaveProperty('value', 'Test Form');
  });

  it('switches between Design and Fill', () => {
    render(<FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form' }} />);
    const design = screen.getByRole('button', { name: 'Design' });
    const fill = screen.getByRole('button', { name: 'Fill' });
    expect(design.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(fill);
    expect(fill.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/answers are not saved/i)).toBeTruthy();
    fireEvent.click(design);
    expect(screen.queryByText(/answers are not saved/i)).toBeNull();
  });

  it('prints the answers given in Fill, and the blank form without any', () => {
    const blocks = [
      {
        id: 'g1',
        type: 'field_grid',
        data: { columns: 2, fields: [{ label: 'Full name', key: 'fullName' }] },
      },
    ];
    render(<FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form', blocks }} />);
    const print = screen.getByRole('button', { name: 'Print' });
    fireEvent.click(print);
    expect(print.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('The blank form, every question in.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Fill it in' }));
    expect(screen.getByRole('button', { name: 'Fill' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Answer the name' }));
    expect(screen.getByText('Answers so far (1)')).toBeTruthy();

    fireEvent.click(print);
    expect(screen.getByText('A completed copy, with your 1 test answer.')).toBeTruthy();
    const page = document.querySelector('.pdf-viewport') as HTMLElement;
    expect(within(page).getByText('Thabo Mokoena')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Clear answers' }));
    expect(screen.getByText('The blank form, every question in.')).toBeTruthy();
    expect(within(page).queryByText('Thabo Mokoena')).toBeNull();
  });

  it('offers no Print view for a letter, whose page is how it prints', () => {
    render(<FormBuilder onBack={noop} mode="letter" />);
    expect(screen.getByRole('button', { name: 'Fill' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Print' })).toBeNull();
  });

  it('offers Send for a form to super admins, and never for a letter', async () => {
    const { unmount } = render(
      <FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form' }} />,
    );
    expect(screen.queryByRole('button', { name: /^Send/ })).toBeNull();
    unmount();

    perm.isSuperAdmin = true;
    const letter = render(<FormBuilder onBack={noop} mode="letter" />);
    expect(screen.queryByRole('button', { name: /^Send/ })).toBeNull();
    letter.unmount();

    render(<FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form' }} />);
    await act(async () => {
      fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /^Send/ }));
    });
    expect(screen.getByRole('dialog', { name: 'Send to fill in' })).toBeTruthy();
    // A saved form with no changes goes out as it is.
    expect(mockApiPut).not.toHaveBeenCalled();
    expect(mockApiPost).not.toHaveBeenCalled();
  });

  it('saves a changed form before making a link to it', async () => {
    perm.isSuperAdmin = true;
    mockApiPut.mockResolvedValue({ resource: { id: 'f-1' } });
    render(<FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form' }} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Form name' }), {
      target: { value: 'Renamed Form' },
    });
    await act(async () => {
      fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /^Send/ }));
    });
    expect(mockApiPut).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog', { name: 'Send to fill in' }).textContent).toContain(
      'Renamed Form',
    );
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

  it('goes back from the top bar', () => {
    const back = vi.fn();
    render(<FormBuilder onBack={back} initialData={{ id: 'f-1', name: 'Test Form' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Back to the list' }));
    expect(back).toHaveBeenCalled();
  });

  it('counts the form checks, lists them in This form, and opens the block a check is about', () => {
    const blocks = [
      { id: 'h1', type: 'section_header', data: { number: '1.', title: 'Lifestyle' } },
      { id: 'h2', type: 'section_header', data: { number: '2.', title: 'Health' } },
      { id: 'g1', type: 'field_grid', data: { columns: 2, fields: [{ label: '' }] } },
    ];
    render(<FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form', blocks }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Fill' }));
    fireEvent.click(screen.getByRole('button', { name: '2 to check' }));
    expect(screen.getByRole('button', { name: 'Design' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    const list = screen.getByRole('region', { name: /Checks/ });
    expect(list.textContent).toContain('Nothing in this sectionSection 1 · Lifestyle');
    expect(list.textContent).toContain('Field 1 has no labelDetails grid · Section 2 · Health');
    fireEvent.click(screen.getByRole('button', { name: /Field 1 has no label/ }));
    expect(screen.getByText('Settings for g1')).toBeTruthy();
  });
});
