import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../../../../figma/ImageWithFallback', () => ({
  ImageWithFallback: ({ alt }: { alt: string }) => <img alt={alt} />,
}));
vi.mock('../utils', () => ({
  getArticleImageUrl: () => null,
  getRelativeTime: () => '1 hour ago',
  truncateText: (s: string) => s,
}));

import { ArticlePreview } from '../ArticlePreview';

const mockArticle = {
  title: 'Test Article Title',
  subtitle: 'A subtitle',
  slug: 'test-article',
  excerpt: 'Short excerpt here.',
  content: '<p>Article content</p>',
  category_id: 'cat-1',
  type_id: 'type-1',
  status: 'published',
  is_featured: false,
  author_name: 'Jane Doe',
};

const mockCategories = [{ id: 'cat-1', name: 'Finance', slug: 'finance', description: '' }];
const mockTypes = [{ id: 'type-1', name: 'Article', slug: 'article' }];

describe('ArticlePreview', () => {
  it('renders without crashing', () => {
    const { container } = render(
      <ArticlePreview
        article={mockArticle}
        categories={mockCategories}
        types={mockTypes}
        onClose={() => {}}
      />,
    );
    expect(container.firstChild).toBeDefined();
  });

  it('renders article title', () => {
    render(
      <ArticlePreview
        article={mockArticle}
        categories={mockCategories}
        types={mockTypes}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText('Test Article Title')).toBeDefined();
  });

  it('shows the day the article was published, and today before that', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T10:00:00') });
    const preview = (published_at?: string) => (
      <ArticlePreview
        article={{ ...mockArticle, published_at }}
        categories={mockCategories}
        types={mockTypes}
        onClose={() => {}}
      />
    );
    const { rerender } = render(preview('2026-03-07T08:00:00Z'));
    expect(screen.getByText('7 March 2026')).toBeDefined();
    rerender(preview());
    expect(screen.getByText('28 December 2026')).toBeDefined();
    vi.useRealTimers();
  });

  it('renders non-empty container', () => {
    const { container } = render(
      <ArticlePreview
        article={mockArticle}
        categories={mockCategories}
        types={mockTypes}
        onClose={() => {}}
      />,
    );
    expect(container.innerHTML.length).toBeGreaterThan(0);
  });
});
