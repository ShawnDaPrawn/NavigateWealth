// @vitest-environment jsdom
/**
 * Printing a preview: the page markup and the print rules go to a new window.
 * Form pages always get their print rules, so a letter and a form can print
 * together as one PDF.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { printPdfPreview } from '../pdfPrint';

function fakeWindow() {
  let written = '';
  const win = {
    document: {
      open: vi.fn(),
      write: (html: string) => {
        written += html;
      },
      close: vi.fn(),
      fonts: undefined,
    },
    focus: vi.fn(),
    print: vi.fn(),
    close: vi.fn(),
  };
  return { win, html: () => written };
}

function preview() {
  const root = document.createElement('div');
  root.innerHTML =
    '<div data-pdf-export-root="true"><style>.x{}</style><div class="pdf-page">Form</div><div class="letter-page">Letter</div></div>';
  return root;
}

const print = (isLetter: boolean, root: HTMLElement | null = preview()) =>
  printPdfPreview({
    root,
    title: 'Forms',
    pageSize: 'A4',
    orientation: 'portrait',
    layoutCss: '.layout{}',
    isLetter,
  });

afterEach(() => vi.restoreAllMocks());

describe('printPdfPreview', () => {
  it('prints form pages with the form rules only', () => {
    const { win, html } = fakeWindow();
    vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
    expect(print(false)).toBe(true);
    expect(html()).toContain('Form-specific print overrides');
    expect(html()).not.toContain('Letter-specific print overrides');
    expect(html()).toContain('data-pdf-export-root="true"');
  });

  it('keeps the form rules when there are letter pages too', () => {
    const { win, html } = fakeWindow();
    vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
    expect(print(true)).toBe(true);
    expect(html()).toContain('Letter-specific print overrides');
    expect(html()).toContain('Form-specific print overrides');
  });

  it('prints nothing when there is no preview or the window is refused', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    expect(print(false, null)).toBe(false);
    expect(open).not.toHaveBeenCalled();
    expect(print(false)).toBe(false);
  });

  it('prints only once the page pictures have loaded', async () => {
    vi.useFakeTimers();
    try {
      const { win } = fakeWindow();
      const picture = document.createElement('img');
      Object.defineProperty(picture, 'complete', { value: false, configurable: true });
      Object.assign(win.document, { images: [picture] });
      vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);

      expect(print(false)).toBe(true);
      await vi.advanceTimersByTimeAsync(2000);
      expect(win.print).not.toHaveBeenCalled();

      picture.dispatchEvent(new Event('load'));
      await vi.advanceTimersByTimeAsync(400);
      expect(win.print).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('prints anyway when a picture never loads, rather than waiting for ever', async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { win } = fakeWindow();
      const picture = document.createElement('img');
      Object.defineProperty(picture, 'complete', { value: false, configurable: true });
      Object.assign(win.document, { images: [picture] });
      vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);

      expect(print(false)).toBe(true);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(win.print).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
