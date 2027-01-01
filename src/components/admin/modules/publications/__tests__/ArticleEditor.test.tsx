/**
 * ArticleEditor — Render / Characterization Test (Phase 4)
 * =========================================================
 *
 * Locks the loading-gate bypass and the always-visible "New Article" / "Edit
 * Article" heading for this 1,434-line Phase 6 decomposition target.
 *
 * Publications hooks, RichTextEditor (TipTap), ImageUploader, and VersionHistory
 * are mocked to avoid canvas / ProseMirror issues in jsdom.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render as rtlRender, screen } from '@/test/utils';
import { DataRouter } from '@/test/DataRouter';
import type { ReactElement } from 'react';

const render = (ui: ReactElement) => rtlRender(ui, { wrapper: DataRouter });

const formStub = {
  formData: {
    title: '',
    slug: '',
    excerpt: '',
    body: '',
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
  errors: [],
  updateField: vi.fn(),
  updateMultipleFields: vi.fn(),
  save: vi.fn(),
  validate: vi.fn().mockReturnValue(true),
  reset: vi.fn(),
};

vi.mock('@/components/admin/modules/publications/hooks', () => ({
  useArticleForm: () => formStub,
  useCategories: () => ({ categories: [], isLoading: false }),
  useTypes: () => ({ types: [] }),
  useArticleActions: () => ({
    handleCreate: vi.fn(),
    handleUpdate: vi.fn(),
    handleSchedule: vi.fn(),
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

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { ArticleEditor } from '../ArticleEditor';

const noop = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('ArticleEditor', () => {
  it('shows "New article" as the page heading, with a way back to the list', () => {
    render(<ArticleEditor onBack={noop} onSaved={noop} />);

    expect(screen.getByRole('heading', { level: 1, name: 'New article' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /back to articles/i })).toBeTruthy();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Editor',
      'Preview',
      'SEO & meta',
    ]);
  });

  it('shows "Edit Article" heading when an article is provided', () => {
    render(
      <ArticleEditor
        article={
          {
            id: 'a-1',
            status: 'draft',
            created_at: '2026-01-01T00:00:00.000Z',
            updated_at: '2026-01-02T00:00:00.000Z',
          } as never
        }
        onBack={noop}
        onSaved={noop}
      />,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Edit article' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /history/i })).toBeTruthy();
  });

  it('shows Publish and Save draft, with Schedule under the more menu', () => {
    render(<ArticleEditor onBack={noop} onSaved={noop} />);

    expect(screen.getByRole('button', { name: /^publish$/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /more article actions/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /save draft/i })).toBeTruthy();
  });

  it('leaves a colleague who may not publish with saving', () => {
    render(<ArticleEditor onBack={noop} onSaved={noop} canPublish={false} />);

    expect(screen.queryByRole('button', { name: /^publish$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /more article actions/i })).toBeNull();
    expect(screen.getByRole('button', { name: /save draft/i })).toBeTruthy();
  });
});
