import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, takeKeyboardFrom } from '@/test/utils';
import { VascoChatInput } from '../VascoChatInput';

const chat = (isLoading: boolean) => (
  <>
    <button>Another chat</button>
    <VascoChatInput value="Hello" onChange={vi.fn()} onSubmit={vi.fn()} isLoading={isLoading} />
  </>
);
const box = () => screen.getByRole('textbox');

describe('the box of a chat, once the answer is there', () => {
  it('has the keyboard again, whether the message went with Enter or with the button', () => {
    const { rerender } = render(chat(false));
    for (const from of [box(), screen.getByRole('button', { name: 'Send message' })]) {
      act(() => from.focus());
      rerender(chat(true));
      const { restore } = takeKeyboardFrom(from);
      const focus = vi.spyOn(box(), 'focus');
      rerender(chat(false));
      restore();
      expect(focus).toHaveBeenCalledOnce();
      focus.mockRestore();
    }
  });

  it('leaves the keyboard with whoever took it meanwhile', () => {
    const { rerender } = render(chat(false));
    act(() => box().focus());
    rerender(chat(true));
    act(() => screen.getByRole('button', { name: 'Another chat' }).focus());
    rerender(chat(false));
    expect(document.activeElement?.textContent).toBe('Another chat');
  });

  it('does not reach for the keyboard on a page that has just loaded its history', () => {
    const { rerender } = render(chat(true));
    rerender(chat(false));
    expect(document.activeElement).toBe(document.body);
  });

  it('sends with Enter and starts a new line with Shift and Enter', () => {
    const onSubmit = vi.fn();
    render(
      <VascoChatInput value="Hello" onChange={vi.fn()} onSubmit={onSubmit} isLoading={false} />,
    );
    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true });
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledOnce();
  });
});
