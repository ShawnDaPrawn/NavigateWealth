/**
 * The Navigator theme (src/styles/admin-navigator.css) draws Vasco's mark and
 * the reader's questions in ink, as the portal design does, by reading these
 * data-vasco marks. A bubble that lost its mark would keep the old violet.
 */
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { VascoChatMessage } from '../VascoChatMessage';
import type { VascoChatMessage as ChatMessage } from '../types';

Element.prototype.scrollTo = vi.fn();

const at = new Date('2026-12-04T12:00:00Z');
const question: ChatMessage = { role: 'user', content: 'Am I covered?', timestamp: at };
const answer: ChatMessage = { role: 'assistant', content: 'You are covered.', timestamp: at };

const marks = (message: ChatMessage) => {
  const { container } = render(
    <MemoryRouter>
      <VascoChatMessage message={message} />
    </MemoryRouter>,
  );
  return [...container.querySelectorAll('[data-vasco]')].map((el) => el.getAttribute('data-vasco'));
};

describe('the marks the theme reads', () => {
  it('marks a question, with no avatar beside it', () => {
    expect(marks(question)).toEqual(['question']);
  });

  it('marks an answer and the avatar beside it', () => {
    expect(marks(answer)).toEqual(['avatar', 'answer']);
  });
});
