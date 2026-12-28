import { expect, it, vi } from 'vitest';
import { render, waitFor } from '@/test/utils';
import { RichTextEditor } from '../RichTextEditor';

it('opens a stored text without anything in it that runs or covers the page', async () => {
  const { container } = render(
    <RichTextEditor
      label="Text"
      value={
        '<p style="text-align: center">Hi <img src="x" onerror="go()"></p><div class="fixed inset-0">Over</div>'
      }
      onChange={vi.fn()}
    />,
  );
  const text = container.querySelector('[contenteditable]')!;
  await waitFor(() => expect(text.textContent).toBe('Hi Over'));
  expect(text.innerHTML).toBe('<p style="text-align: center">Hi <img src="x"></p><div>Over</div>');
});
