// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { printArticle } from '../articlePrint';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('printArticle', () => {
  it('prints the lead-in and the by-line as the text they are', () => {
    const write = vi.fn();
    vi.spyOn(window, 'open').mockReturnValue({
      document: { write, close: vi.fn() },
    } as unknown as Window);
    printArticle('Tax <2027>', {
      articleContentHtml: '<p>Body</p>',
      excerptText: 'More <img src=x onerror=go()> & less',
      metaParts: ['Ann <b>Example</b>', '4 min read'],
    });
    const page = write.mock.calls[0][0] as string;
    expect(page).toContain('More &lt;img src=x onerror=go()&gt; &amp; less');
    expect(page).toContain('Ann &lt;b&gt;Example&lt;/b&gt;  |  4 min read');
    expect(page).toContain('Tax &lt;2027&gt;');
    expect(page).toContain('<p>Body</p>');
  });

  it('says so when the browser keeps the window shut', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    const error = vi.spyOn(toast, 'error').mockReturnValue('');
    printArticle('Tax', { articleContentHtml: '', excerptText: null, metaParts: [] });
    expect(error).toHaveBeenCalledWith(expect.stringContaining('Pop-up blocked'));
  });
});
