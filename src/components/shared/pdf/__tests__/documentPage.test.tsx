// @vitest-environment jsdom
/**
 * A document's page on screen: it keeps its own colours inside the admin, and
 * a line to sign on stays inside its box.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { BasePdfLayout } from '../BasePdfLayout';

// As src/styles/admin-navigator.css does for everything inside a preview, where
// `--muted` is a background for the shared components.
const theme = document.createElement('style');
theme.textContent =
  '.pdf-preview-container, .pdf-page { --muted: #f1f5f9; --border: rgba(0, 0, 0, 0.1); }';

beforeEach(() => document.head.prepend(theme));
afterEach(() => {
  cleanup();
  theme.remove();
});

function show() {
  const { container } = render(
    <BasePdfLayout docTitle="Made-up document" issueDate="01/12/2026">
      <div className="signature-box">
        <div className="signature-line" />
      </div>
      <div className="signature-line" data-testid="loose" />
    </BasePdfLayout>,
  );
  return container;
}

describe('a document page', () => {
  it('keeps its own colours inside the admin', () => {
    const page = show().querySelector('.pdf-page') as HTMLElement;
    const colour = (name: string) => getComputedStyle(page).getPropertyValue(name).trim();
    expect(colour('--muted')).toBe('#6b7280');
    expect(colour('--text')).toBe('#111827');
    expect(colour('--border')).toBe('#e5e7eb');
    expect(colour('--soft')).toBe('#f9fafb');
  });

  it('keeps the line to sign on inside its box, and gives a loose line its height', () => {
    const page = show();
    const boxed = page.querySelector('.signature-box .signature-line') as HTMLElement;
    const loose = page.querySelector('[data-testid="loose"]') as HTMLElement;
    expect(parseFloat(getComputedStyle(boxed).minHeight)).toBe(0);
    expect(getComputedStyle(loose).minHeight).toBe('1.5rem');
  });
});
