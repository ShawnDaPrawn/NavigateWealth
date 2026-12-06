/**
 * The slot under an answer: what the reader can do with it next. In the client
 * portal it holds "Ask my adviser to look at this"; these tests pin where the
 * slot does and does not appear, in the message and in both chat layouts.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { VascoChatMessage } from '../VascoChatMessage';
import { VascoInlineChatCard } from '../VascoInlineChatCard';
import { VascoSessionWorkspace } from '../VascoSessionWorkspace';
import type { VascoChatMessage as ChatMessage } from '../types';

// jsdom has no layout: the chat's scroll-to-latest is not under test.
Element.prototype.scrollTo = vi.fn();

const at = new Date('2026-12-04T12:00:00Z');
const welcome: ChatMessage = { role: 'assistant', content: 'Hello, I am Vasco.', timestamp: at };
const question: ChatMessage = { role: 'user', content: 'Am I covered?', timestamp: at };
const answer: ChatMessage = { role: 'assistant', content: 'You are covered.', timestamp: at };

const inRouter = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);
const footer = <span>next step</span>;

describe('the slot under a message', () => {
  it('shows under an answer', () => {
    inRouter(<VascoChatMessage message={answer} footer={footer} />);

    expect(screen.getByText('next step')).toBeTruthy();
  });

  it('never shows under what the reader typed', () => {
    inRouter(<VascoChatMessage message={question} footer={footer} />);

    expect(screen.queryByText('next step')).toBeNull();
  });

  it('never shows under the welcome message', () => {
    inRouter(<VascoChatMessage message={welcome} isWelcome footer={footer} />);

    expect(screen.queryByText('next step')).toBeNull();
  });
});

const noop = () => undefined;

describe('the chat layouts pass it each message', () => {
  const renderFooter = vi.fn((message: ChatMessage) =>
    message.role === 'assistant' ? <span>{`act on: ${message.content}`}</span> : null,
  );

  it('the inline card offers it on answers and not on the welcome', () => {
    inRouter(
      <VascoInlineChatCard
        messages={[welcome, question, answer]}
        input=""
        error={null}
        isLoading={false}
        streamingContent=""
        onInputChange={noop}
        onSendMessage={noop}
        isWelcomeMessage={(message) => message === welcome}
        renderMessageFooter={renderFooter}
      />,
    );

    expect(screen.getByText('act on: You are covered.')).toBeTruthy();
    expect(screen.queryByText('act on: Hello, I am Vasco.')).toBeNull();
  });

  it('the full-screen workspace offers it on answers', () => {
    inRouter(
      <VascoSessionWorkspace
        title="Ask Vasco"
        subtitle=""
        sessions={[]}
        activeSessionId={null}
        messages={[question, answer]}
        input=""
        isLoading={false}
        streamingContent=""
        onInputChange={noop}
        onSendMessage={noop}
        onSelectSession={noop}
        onCreateSession={noop}
        onClearSession={noop}
        onDeleteSession={noop}
        onClose={noop}
        renderMessageFooter={renderFooter}
      />,
    );

    expect(screen.getByText('act on: You are covered.')).toBeTruthy();
  });

  it('the layouts render as before when nothing is offered', () => {
    inRouter(
      <VascoInlineChatCard
        messages={[question, answer]}
        input=""
        error={null}
        isLoading={false}
        streamingContent=""
        onInputChange={noop}
        onSendMessage={noop}
      />,
    );

    expect(screen.getByText('You are covered.')).toBeTruthy();
    expect(screen.queryByText(/^act on:/)).toBeNull();
  });
});
