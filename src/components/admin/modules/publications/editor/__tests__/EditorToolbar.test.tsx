import { fireEvent, render, screen } from '@testing-library/react';
import { Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import { TextAlign } from '@tiptap/extension-text-align';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { CalloutExtension } from '../CalloutExtension';
import { EditorToolbar } from '../EditorToolbar';

afterEach(() => {
  vi.restoreAllMocks();
});

function toolbar(preset: 'legal' | 'full' = 'full') {
  // Use a real ProseMirror document so toolbar tests exercise the persisted article format.
  const editor = new Editor({
    extensions: [
      StarterKit,
      TableKit,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      CalloutExtension,
    ],
    content: '<p>Review</p>',
  });
  onTestFinished(() => editor.destroy());
  const onInsertImage = vi.fn();
  const onToggleAI = preset === 'full' ? vi.fn() : undefined;
  const props = { editor, preset, onInsertImage, onToggleAI };
  const { rerender } = render(<EditorToolbar {...props} />);
  const click = (title: string) => {
    fireEvent.click(screen.getByTitle(title));
    rerender(<EditorToolbar {...props} />);
  };
  return { editor, click, onInsertImage, onToggleAI };
}

it('applies formatting to the selection and clears it without altering the words', () => {
  const { editor, click } = toolbar();
  editor.commands.setTextSelection({ from: 1, to: 1 + editor.getText().length });
  for (const [command, mark] of [
    ['Bold (Ctrl+B)', 'bold'],
    ['Italic (Ctrl+I)', 'italic'],
    ['Underline (Ctrl+U)', 'underline'],
    ['Strikethrough', 'strike'],
  ]) {
    click(command);
    expect(editor.isActive(mark)).toBe(true);
  }
  click('Heading 2');
  expect(editor.isActive('heading', { level: 2 })).toBe(true);
  click('Clear Formatting');
  expect(editor.getJSON().content?.[0]).toMatchObject({
    type: 'paragraph',
    content: [{ type: 'text', text: 'Review' }],
  });
  expect(editor.getJSON().content?.[0].content?.[0].marks).toBeUndefined();
});

it('preserves the previous link on cancellation and supports clearing or explicitly removing a link', () => {
  const { editor, click } = toolbar();
  const url = 'https://example.test/outlook';
  const prompt = vi
    .spyOn(window, 'prompt')
    .mockReturnValueOnce(url)
    .mockReturnValueOnce(null)
    .mockReturnValueOnce('')
    .mockReturnValueOnce(url);
  editor.commands.selectAll();
  const command = 'Insert Link (Ctrl+K)';
  click(command);
  expect(prompt).toHaveBeenCalledWith('Enter URL:', 'https://');
  expect(editor.getAttributes('link')).toMatchObject({ href: url, target: '_blank' });
  editor.commands.setTextSelection(2);
  const original = editor.getHTML();
  click(command);
  expect(prompt).toHaveBeenLastCalledWith('Enter URL:', url);
  expect(editor.getHTML()).toBe(original);
  click(command);
  expect(editor.getHTML()).toBe('<p>Review</p>');
  editor.commands.selectAll();
  click(command);
  click('Remove Link');
  expect(editor.getHTML()).toBe('<p>Review</p>');
});

it('dismisses callouts on outside clicks and publishes an explicit risk warning when selected', () => {
  const { editor, click } = toolbar();
  click('Insert Callout');
  fireEvent.mouseDown(document.body);
  expect(screen.queryByText('Risk Warning')).toBeNull();
  expect(editor.isActive('callout')).toBe(false);
  click('Insert Callout');
  const warning = screen.getByRole('button', { name: 'Risk Warning' });
  fireEvent.mouseDown(warning);
  fireEvent.click(warning);
  expect(screen.queryByText('Risk Warning')).toBeNull();
  expect(editor.getHTML()).toContain('article-callout-warning');
  expect(editor.getText().trim()).toBe('Review');
});

it('keeps advanced controls out of legal drafts and still inserts a 3 by 3 table with a header', () => {
  const { editor, click } = toolbar('legal');
  for (const title of [
    'Insert Image',
    'Code Block',
    'Block Quote',
    'Insert Callout',
    'AI Writing Assistant',
  ]) {
    expect(screen.queryByTitle(title)).toBeNull();
  }
  click('Insert Table');
  const rows = editor.view.dom.querySelectorAll('table tr');
  expect(rows).toHaveLength(3);
  expect(rows[0].querySelectorAll('th')).toHaveLength(3);
  expect(rows[1].querySelectorAll('td')).toHaveLength(3);
  expect(rows[2].querySelectorAll('td')).toHaveLength(3);
});

it('offers undo and redo for article edits, and delegates media and writing tools without changing content', () => {
  const { editor, click, onInsertImage, onToggleAI } = toolbar();
  expect(screen.getByTitle('Undo (Ctrl+Z)')).toHaveProperty('disabled', true);
  click('Heading 1');
  expect(editor.getHTML()).toContain('<h1>Review</h1>');
  click('Undo (Ctrl+Z)');
  expect(editor.getHTML()).toBe('<p>Review</p>');
  click('Redo (Ctrl+Shift+Z)');
  expect(editor.getHTML()).toContain('<h1>Review</h1>');
  const before = editor.getHTML();
  click('Insert Image');
  click('AI Writing Assistant');
  expect(onInsertImage).toHaveBeenCalledTimes(1);
  expect(onToggleAI).toHaveBeenCalledTimes(1);
  expect(editor.getHTML()).toBe(before);
});

it('switches article headings and alignment, then returns to paragraph format', () => {
  const { editor, click } = toolbar();
  click('Heading 3');
  expect(editor.isActive('heading', { level: 3 })).toBe(true);
  for (const align of ['Right', 'Center', 'Left']) {
    click('Align ' + align);
    expect(editor.getAttributes('heading').textAlign).toBe(align.toLowerCase());
  }
  click('Paragraph');
  expect(editor.isActive('paragraph')).toBe(true);
});

it('separates the article text with a horizontal rule at the insertion point', () => {
  const { editor, click } = toolbar();
  editor.commands.setTextSelection(4);
  click('Horizontal Rule');
  expect(editor.getHTML()).toBe('<p>Rev</p><hr><p>iew</p>');
});

it.each([
  ['Bullet List', 'bulletList'],
  ['Numbered List', 'orderedList'],
  ['Block Quote', 'blockquote'],
  ['Code Block', 'codeBlock'],
])('wraps the article paragraph in a %s and toggles it back', (command, type) => {
  const { editor, click } = toolbar();
  click(command);
  expect(editor.isActive(type)).toBe(true);
  expect(editor.getText().trim()).toBe('Review');
  click(command);
  expect(editor.isActive(type)).toBe(false);
  expect(editor.getText().trim()).toBe('Review');
});
