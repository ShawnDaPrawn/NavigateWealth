/**
 * Ask Vasco for the team opens with places to start: the book, the day, a
 * client. A starter is a question, sent as one, and the set changes when a
 * client is pinned.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

const state = vi.hoisted(() => ({
  chat: {} as Record<string, unknown>,
  selectedClient: null as null | { user_id: string; first_name: string; last_name: string },
}));

vi.mock('../../hooks', () => ({
  useAIChat: () => state.chat,
  useClientSearch: () => ({
    searchTerm: '',
    setSearchTerm: vi.fn(),
    results: [],
    isSearching: false,
    selectedClient: state.selectedClient,
    selectClient: vi.fn(),
  }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { AskAIInterface } from '../AskAIInterface';
import { VASCO_CLIENT_STARTERS, VASCO_TEAM_STARTERS } from '../../constants';

const GREETING = { role: 'assistant', content: 'Welcome to Ask Vasco', timestamp: new Date() };

function chat(over: Record<string, unknown> = {}) {
  return {
    messages: [GREETING],
    isLoading: false,
    streamingContent: '',
    streamingStatus: '',
    error: null,
    sendMessage: vi.fn().mockResolvedValue(undefined),
    clearChat: vi.fn(),
    apiKeyStatus: { configured: true, valid: true },
    isConfigured: true,
    loadError: null,
    retryLoad: vi.fn(),
    ...over,
  };
}

beforeEach(() => {
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  state.chat = chat();
  state.selectedClient = null;
});

describe('AskAIInterface — where a conversation can start', () => {
  it('offers the practice questions before anything has been asked', () => {
    render(<AskAIInterface />);
    const starters = screen.getByRole('group', { name: 'Suggested questions' });
    for (const starter of VASCO_TEAM_STARTERS) {
      expect(within(starters).getByRole('button', { name: starter })).toBeTruthy();
    }
  });

  it('sends a starter as the question, with no client pinned', () => {
    const sendMessage = vi.fn().mockResolvedValue(undefined);
    state.chat = chat({ sendMessage });
    render(<AskAIInterface />);
    fireEvent.click(screen.getByRole('button', { name: 'What needs my attention today?' }));
    expect(sendMessage).toHaveBeenCalledWith('What needs my attention today?', undefined);
  });

  it('switches to questions about the client once one is pinned', () => {
    const sendMessage = vi.fn().mockResolvedValue(undefined);
    state.chat = chat({ sendMessage });
    state.selectedClient = { user_id: 'client-9', first_name: 'Thandi', last_name: 'Nkosi' };
    render(<AskAIInterface />);

    expect(screen.queryByRole('button', { name: VASCO_TEAM_STARTERS[0] })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: VASCO_CLIENT_STARTERS[0] }));
    expect(sendMessage).toHaveBeenCalledWith(VASCO_CLIENT_STARTERS[0], 'client-9');
    expect(screen.getByText(/Every question is about this client/)).toBeTruthy();
  });

  it('puts the starters away once the conversation is under way', () => {
    state.chat = chat({
      messages: [
        GREETING,
        { role: 'user', content: 'Which tasks are overdue?', timestamp: new Date() },
        { role: 'assistant', content: 'Three are overdue.', timestamp: new Date() },
      ],
    });
    render(<AskAIInterface />);
    expect(screen.queryByRole('group', { name: 'Suggested questions' })).toBeNull();
  });

  it('hides them while an answer is on its way, and when Vasco is not configured', () => {
    state.chat = chat({ isLoading: true });
    const { unmount } = render(<AskAIInterface />);
    expect(screen.queryByRole('group', { name: 'Suggested questions' })).toBeNull();
    unmount();

    state.chat = chat({ isConfigured: false, apiKeyStatus: { configured: false, valid: false } });
    render(<AskAIInterface />);
    expect(screen.queryByRole('group', { name: 'Suggested questions' })).toBeNull();
  });

  it('clears the box as a typed question is sent, and restores it if sending fails', async () => {
    const sendMessage = vi.fn().mockRejectedValue(new Error('offline'));
    state.chat = chat({ sendMessage });
    render(<AskAIInterface />);
    const box = screen.getByPlaceholderText(/Ask about the book/) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'Total life cover?' } });
    fireEvent.keyDown(box, { key: 'Enter' });

    expect(sendMessage).toHaveBeenCalledWith('Total life cover?', undefined);
    await vi.waitFor(() => expect(box.value).toBe('Total life cover?'));
  });
});
