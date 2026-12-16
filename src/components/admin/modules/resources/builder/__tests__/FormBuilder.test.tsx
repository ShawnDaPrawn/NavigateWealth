/**
 * FormBuilder — Render / Characterization Test (Phase 4)
 * =======================================================
 *
 * Locks the mount contract and the top bar: Save, the Design / Fill switch
 * and the keyboard shortcuts list.
 *
 * mode='letter' bypasses the TemplateGallery overlay (which shows for new
 * forms). Heavy sub-components (Toolbox, FormCanvas, PropertiesPanel,
 * InteractiveFormRenderer) are mocked to avoid complex canvas/registry usage.
 * api is mocked to prevent real HTTP calls on autosave.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils';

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

vi.mock('@/components/admin/modules/resources/builder/PropertiesPanel', () => ({
  PropertiesPanel: () => null,
}));

vi.mock('@/components/admin/modules/resources/builder/InteractiveFormRenderer', () => ({
  InteractiveFormRenderer: () => null,
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { FormBuilder } from '../FormBuilder';

const noop = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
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

  it('lists the keyboard shortcuts from the top bar and with "?"', () => {
    render(<FormBuilder onBack={noop} initialData={{ id: 'f-1', name: 'Test Form' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }));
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
});
