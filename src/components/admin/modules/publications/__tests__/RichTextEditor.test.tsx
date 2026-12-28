import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { RichTextEditor } from '../RichTextEditor';

const editor = (value: string, enableSlashMenu = false) => (
  <RichTextEditor
    label="Article Body"
    value={value}
    onChange={vi.fn()}
    enableAI={false}
    enableSlashMenu={enableSlashMenu}
  />
);

it('counts the text of an article that opens, and of one that replaces it', async () => {
  const { rerender } = render(editor('<h2>Two words</h2><p>and three more</p>'));
  expect(await screen.findByText('5 words')).toBeTruthy();
  expect(screen.getByText('23 characters')).toBeTruthy();

  // An earlier version that is restored replaces the text without an edit.
  rerender(editor('<p>Restored text</p>'));
  expect(await screen.findByText('2 words')).toBeTruthy();
});

describe('the menu that a slash opens', () => {
  beforeAll(() => {
    // jsdom has no layout, and the menu is placed beside the cursor.
    const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 } as DOMRect;
    Range.prototype.getClientRects = () => [rect] as unknown as DOMRectList;
    Range.prototype.getBoundingClientRect = () => rect;
    Element.prototype.scrollIntoView = vi.fn();
  });

  async function typeInto(text: string): Promise<Editor> {
    const { container } = render(editor('<p></p>', true));
    await screen.findByText('0 words');
    const page = container.querySelector('.ProseMirror') as HTMLElement & { editor: Editor };
    await act(async () => {
      for (const letter of text) page.editor.commands.insertContent(letter);
    });
    return page.editor;
  }

  it.each(['/', '/head', 'As a list: /head'])('opens for "%s"', async (text) => {
    await typeInto(text);
    expect(screen.getByText('Heading 1')).toBeTruthy();
  });

  // Enter took the first entry of the menu and removed the text after the slash.
  it.each(['the 2025/2', 'and/or', 'savings / tax', 'https://'])(
    'stays shut inside "%s"',
    async (text) => {
      const page = await typeInto(text);
      expect(screen.queryByText('Heading 2')).toBeNull();
      expect(screen.queryByText(/Enter select/)).toBeNull();
      fireEvent.keyDown(document, { key: 'Enter' });
      expect(page.getText()).toBe(text);
    },
  );
});
