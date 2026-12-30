import { expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { SEO } from '../SEO';

it('names the window after the page that is shown, and after nobody once it is left', () => {
  const page = (title: string) => <SEO title={title} description="" canonicalUrl="" />;
  const { rerender } = render(page('Services | Navigate Wealth'));
  expect(document.title).toBe('Services | Navigate Wealth');

  rerender(page('Contact | Navigate Wealth'));
  expect(document.title).toBe('Contact | Navigate Wealth');

  // Log in and the portal have no title of their own.
  rerender(<main>Log in</main>);
  expect(document.title).toBe('Navigate Wealth');
});
