import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { generate, copyToClipboard, toast } = vi.hoisted(() => ({
  generate: vi.fn(),
  copyToClipboard: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('../../api', () => ({ PublicationsAPI: { AI: { generate } } }));
vi.mock('@/utils/clipboard', () => ({ copyToClipboard }));
vi.mock('sonner', () => ({ toast }));

import { AIWritingPanel } from '../AIWritingPanel';

/** As much of the editor as the panel reads: the paragraphs and what is selected. */
function editorWith(paragraphs: string[]): Editor {
  const text = paragraphs.join('\n');
  return {
    state: {
      selection: { from: 0, to: 0 },
      doc: {
        content: { size: text.length },
        textContent: paragraphs.join(''),
        textBetween: (from: number, to: number) => text.slice(from, to),
        resolve: () => ({ parent: { textContent: paragraphs[0] } }),
      },
    },
    on: vi.fn(),
    off: vi.fn(),
  } as unknown as Editor;
}

const show = (paragraphs: string[]) =>
  render(<AIWritingPanel editor={editorWith(paragraphs)} isOpen onClose={vi.fn()} />);

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
  copyToClipboard.mockResolvedValue(undefined);
});

describe('AIWritingPanel', () => {
  it('checks a long article to its end, with its paragraphs apart', async () => {
    generate.mockResolvedValue({ action: 'compliance_check', result: '<p>Fine.</p>' });
    const last = 'Returns are guaranteed.';
    show(['x'.repeat(9000), last]);
    fireEvent.click(screen.getByRole('button', { name: 'Compliance Check' }));

    await screen.findByText('Fine.');
    const { content } = generate.mock.calls[0][0];
    expect(content.endsWith(`x\n${last}`)).toBe(true);
    expect(content).toHaveLength(9000 + 1 + last.length);
  });

  it('copies an answer with its paragraphs, and says so', async () => {
    generate.mockResolvedValue({ action: 'excerpt', result: '<p>First.</p><p>Second.</p>' });
    show(['An article.']);
    fireEvent.click(screen.getByRole('button', { name: 'Generate Excerpt' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Copy' }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Copied'));
    expect(copyToClipboard).toHaveBeenCalledWith('First.\n\nSecond.');
  });

  it('says when a headline could not be copied', async () => {
    copyToClipboard.mockRejectedValue(new Error('refused'));
    generate.mockResolvedValue({
      action: 'headline',
      result: '<p>Two headlines</p>',
      suggestions: ['Plan the year', 'Save early'],
    });
    show(['An article.']);
    fireEvent.click(screen.getByRole('button', { name: 'Generate Headlines' }));
    fireEvent.click(await screen.findByRole('button', { name: '2. Save early' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(copyToClipboard).toHaveBeenCalledWith('Save early');
    expect(toast.success).not.toHaveBeenCalled();
  });
});
