/**
 * ArticleEditor — the two dialogs the existing test does not reach.
 * ================================================================
 *
 * The publish-confirmation dialog (259 lines, closing over 21 values) and the
 * schedule dialog are the regions a decomposition carves out of the editor's
 * ~800-line return. Each opens on a state flag a toolbar button sets, and a
 * dialog wired to the wrong flag never opens while everything else looks fine.
 *
 * Written and made green BEFORE the extraction, then mutation-checked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render as rtlRender, screen, fireEvent, waitFor } from '@/test/utils';
import { MemoryRouter } from 'react-router';
import type { ReactElement } from 'react';

const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

const formStub = {
  formData: {
    title: 'A Title',
    slug: 'a-title',
    excerpt: 'An excerpt',
    body: '<p>Body</p>',
    status: 'draft',
    categoryId: null,
    typeId: null,
    featuredImage: null,
    thumbnailImage: null,
    tags: [],
    isPressRelease: false,
    scheduledPublishAt: null,
  },
  isDirty: false,
  isSaving: false,
  errors: {},
  updateField: vi.fn(),
  updateMultipleFields: vi.fn(),
  generateSlugFromTitle: vi.fn(),
  calculateReadingTimeFromBody: vi.fn(),
  save: vi.fn(),
  validate: vi.fn().mockReturnValue(true),
  reset: vi.fn(),
};

const schedule = vi.fn();
vi.mock('@/components/admin/modules/publications/hooks', () => ({
  useArticleForm: () => formStub,
  useCategories: () => ({ categories: [], isLoading: false }),
  useTypes: () => ({ types: [] }),
  useArticleActions: () => ({
    handleCreate: vi.fn(),
    handleUpdate: vi.fn(),
    handleSchedule: schedule,
    isProcessing: false,
  }),
}));

vi.mock('@/components/admin/modules/publications/RichTextEditor', () => ({
  RichTextEditor: () => null,
}));
vi.mock('@/components/admin/modules/publications/ImageUploader', () => ({
  ImageUploader: () => null,
}));
vi.mock('@/components/admin/modules/publications/components/VersionHistory', () => ({
  VersionHistory: () => null,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { ArticleEditor } from '../ArticleEditor';

const noop = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
});

it('locks the editor through a manual save and unlocks it for retry on failure', async () => {
  formStub.isDirty = true;
  let complete!: () => void;
  formStub.save.mockImplementationOnce(
    () =>
      new Promise<null>((resolve) => {
        complete = () => resolve(null);
      }),
  );
  try {
    render(<ArticleEditor onBack={noop} onSaved={noop} />);
    const save = screen.getByRole('button', { name: /save draft/i });
    fireEvent.click(save);
    expect(save.closest('[inert]')).not.toBeNull();
    complete();
    await waitFor(() => expect(save.closest('[inert]')).toBeNull());
  } finally {
    formStub.isDirty = false;
  }
});

describe('the publish confirmation dialog', () => {
  it('is absent until Publish is clicked', () => {
    render(<ArticleEditor onBack={noop} onSaved={noop} />);

    expect(screen.queryByText(/notify newsletter subscribers/i)).toBeNull();
  });

  it('opens on Publish, carrying the notify-subscribers choice', () => {
    render(<ArticleEditor onBack={noop} onSaved={noop} />);

    fireEvent.click(screen.getByRole('button', { name: /^publish$/i }));

    // The dialog is the only place this toggle lives.
    expect(screen.getAllByText(/notify newsletter subscribers/i).length).toBeGreaterThan(0);
  });

  it('starts with notifying subscribers unticked, so emailing readers is opt-in', () => {
    render(<ArticleEditor onBack={noop} onSaved={noop} />);

    fireEvent.click(screen.getByRole('button', { name: /^publish$/i }));

    const notify = screen.getByRole('checkbox', { name: /notify newsletter subscribers/i });
    expect(notify.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(notify);
    expect(notify.getAttribute('aria-checked')).toBe('true');
  });
});

describe('the schedule dialog', () => {
  it('schedules an existing draft with its unsaved body in the same update', () => {
    formStub.isDirty = true;
    try {
      render(
        <ArticleEditor
          onBack={noop}
          onSaved={noop}
          article={
            {
              id: 'edited',
              status: 'draft',
              created_at: '2026-11-01T00:00:00Z',
              updated_at: '2026-11-02T00:00:00Z',
            } as import('../types').Article
          }
        />,
      );
      fireEvent.pointerDown(screen.getByRole('button', { name: /more article actions/i }), {
        button: 0,
        ctrlKey: false,
        pointerType: 'mouse',
      });
      fireEvent.click(screen.getByRole('menuitem', { name: /schedule/i }));
      const when = '2099-02-01T10:00';
      fireEvent.change(document.querySelector('input[type="datetime-local"]')!, {
        target: { value: when },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Schedule' }));
      expect(schedule).toHaveBeenCalledWith(
        'edited',
        new Date(when).toISOString(),
        expect.any(Boolean),
        expect.objectContaining({ body: formStub.formData.body }),
      );
    } finally {
      formStub.isDirty = false;
    }
  });
  it('is absent until Schedule is clicked', () => {
    render(<ArticleEditor onBack={noop} onSaved={noop} />);

    expect(screen.queryByText(/scheduled publish date/i)).toBeNull();
  });

  it('opens on Schedule with its date input', () => {
    render(<ArticleEditor onBack={noop} onSaved={noop} />);

    // Schedule lives under the ⋯ menu in the header.
    fireEvent.pointerDown(screen.getByRole('button', { name: /more article actions/i }), {
      button: 0,
      ctrlKey: false,
      pointerType: 'mouse',
    });
    fireEvent.click(screen.getByRole('menuitem', { name: /schedule/i }));

    const dateInput = document.querySelector('input[type="datetime-local"], input[type="date"]');
    expect(dateInput, 'schedule dialog did not open with a date field').toBeTruthy();
  });
});
