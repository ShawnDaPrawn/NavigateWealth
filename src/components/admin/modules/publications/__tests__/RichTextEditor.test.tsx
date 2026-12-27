import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { RichTextEditor } from '../RichTextEditor';

const editor = (value: string) => (
  <RichTextEditor value={value} onChange={vi.fn()} enableAI={false} enableSlashMenu={false} />
);

it('counts the text of an article that opens, and of one that replaces it', async () => {
  const { rerender } = render(editor('<h2>Two words</h2><p>and three more</p>'));
  expect(await screen.findByText('5 words')).toBeTruthy();
  expect(screen.getByText('23 characters')).toBeTruthy();

  // An earlier version that is restored replaces the text without an edit.
  rerender(editor('<p>Restored text</p>'));
  expect(await screen.findByText('2 words')).toBeTruthy();
});
