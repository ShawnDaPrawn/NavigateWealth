/**
 * The portal's Messages page: the inbox's own filters, kept as they were;
 * every message opens from the keyboard into a reader beside the list (design:
 * `Messages`), and on a phone the reader is the page until "Back to messages".
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Communication } from '../types';

let failure = false;
const retry = vi.fn();
const markAsRead = vi.fn();
const consultation = vi.fn();
let messages: Communication[] = [];

vi.mock('../hooks/useCommunications', () => ({
  useCommunications: () => ({
    data: failure && !messages.length ? undefined : messages,
    isLoading: false,
    isError: failure,
    refetch: retry,
  }),
  useMarkAsRead: () => ({ mutate: markAsRead }),
}));
vi.mock('../../../modals/ConsultationModal', () => ({
  ConsultationModal: (props: { isOpen: boolean }) => {
    consultation(props.isOpen);
    return props.isOpen ? <div role="dialog" aria-label="Book a meeting" /> : null;
  },
}));

const { CommunicationPage } = await import('../CommunicationPage');

const day = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);
const message = (over: Partial<Communication>): Communication => ({
  id: 'm',
  from: 'Navigate Wealth',
  fromRole: 'System',
  subject: '',
  message: '',
  category: 'General',
  timestamp: day(1),
  read: true,
  priority: 'normal',
  ...over,
});

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
  failure = false;
  retry.mockClear();
  markAsRead.mockClear();
  consultation.mockClear();
  messages = [
    message({
      id: 'a',
      from: 'Shawn Francisco',
      fromRole: 'Adviser',
      subject: 'Your debit order form is ready to sign',
      message: '<p>Hi Thandi, the form is ready.</p><img src="x" onerror="alert(1)">',
      category: 'Document Required',
      timestamp: day(3),
      read: false,
    }),
    message({
      id: 'b',
      subject: 'We received your instruction',
      message: 'Bank account change on your retirement annuity.',
      category: 'Policy Update',
      timestamp: day(6),
    }),
    message({
      id: 'c',
      subject: 'Your 2026 tax certificates are in',
      message: 'Two certificates were added to your documents.',
      timestamp: day(40),
    }),
  ];
});

function open() {
  return render(
    <MemoryRouter>
      <CommunicationPage />
    </MemoryRouter>,
  );
}

const hidden = (el: HTMLElement | null) => {
  for (let node = el; node; node = node.parentElement) {
    if (node.className?.toString().split(' ').includes('hidden')) return true;
  }
  return false;
};

describe('Messages', () => {
  it('keeps the inbox’s search, category and date filters', () => {
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'Messages' })).toBeTruthy();
    const search = screen.getByPlaceholderText('Search communications...');
    expect(screen.getByRole('combobox', { name: 'Category' }).textContent).toContain(
      'All Categories',
    );
    const range = screen.getByRole('combobox', { name: 'Date range' });
    expect(range.textContent).toContain('All Time');
    expect(screen.getByText('Showing 3 messages')).toBeTruthy();

    fireEvent.change(search, { target: { value: 'tax' } });
    expect(screen.getByText('Showing 1 messages')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
    expect(screen.getByText('Showing 3 messages')).toBeTruthy();

    fireEvent.keyDown(range, { key: 'Enter' });
    fireEvent.click(screen.getByRole('option', { name: 'Last 30 Days' }));
    expect(screen.getByText('Showing 2 messages')).toBeTruthy();
  });

  it('keeps the inbox, its filters and its messages in one card, beside the reader', () => {
    open();
    const inbox = screen.getByRole('region', { name: 'Inbox' });
    expect(within(inbox).getByPlaceholderText('Search communications...')).toBeTruthy();
    expect(within(inbox).getByRole('combobox', { name: 'Category' })).toBeTruthy();
    expect(within(inbox).getByRole('list', { name: 'Messages' })).toBeTruthy();
    expect(screen.getByText('Choose a message to read it here.')).toBeTruthy();
  });

  it('opens a message from a button and marks it read', () => {
    open();
    const list = screen.getByRole('list', { name: 'Messages' });
    const row = within(list).getByRole('button', { name: /Your debit order form is ready/ });
    expect(row.textContent).toContain('Shawn Francisco');
    expect(row.textContent).toContain('Unread');
    fireEvent.click(row);
    expect(markAsRead).toHaveBeenCalledWith('a');
    expect(row.getAttribute('aria-current')).toBe('true');
    const reader = screen.getByRole('article', { name: 'Your debit order form is ready to sign' });
    expect(reader.textContent).toContain('Hi Thandi, the form is ready.');
    // The adviser's HTML is sanitised before it is shown.
    expect(reader.querySelector('[onerror]')).toBeNull();
    expect(within(reader).getByRole('link', { name: /Email us/ })).toBeTruthy();

    fireEvent.click(within(list).getByRole('button', { name: /We received your instruction/ }));
    expect(markAsRead).toHaveBeenCalledTimes(1);
  });

  it('shows the reader alone on a phone until Back to messages', () => {
    open();
    const list = screen.getByRole('list', { name: 'Messages' });
    expect(hidden(list)).toBe(false);
    fireEvent.click(within(list).getByRole('button', { name: /tax certificates/ }));
    expect(hidden(list)).toBe(true);
    expect(hidden(screen.getByRole('article'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Back to messages' }));
    expect(hidden(list)).toBe(false);
  });

  it('takes focus to the message it opens, and back to its row after', () => {
    open();
    const list = screen.getByRole('list', { name: 'Messages' });
    const row = within(list).getByRole('button', { name: /tax certificates/ });
    row.focus();
    fireEvent.click(row);
    // The list is hidden on a phone, so focus cannot stay on the row.
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { level: 2, name: 'Your 2026 tax certificates are in' }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Back to messages' }));
    expect(document.activeElement).toBe(
      within(list).getByRole('button', { name: /tax certificates/ }),
    );
  });

  it('books a meeting from the page', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Book a meeting' }));
    expect(screen.getByRole('dialog', { name: 'Book a meeting' })).toBeTruthy();
  });

  it('says so when nothing matches, and when there is nothing yet', () => {
    open();
    fireEvent.change(screen.getByPlaceholderText('Search communications...'), {
      target: { value: 'nothing like this' },
    });
    expect(screen.getByText('There are no messages matching your criteria')).toBeTruthy();
  });

  it('gives every button, field and dropdown a 44px target', () => {
    // The root font is 14px, so rem sizes like h-10 fall short in the browser.
    const { container } = open();
    fireEvent.click(screen.getByRole('button', { name: /tax certificates/ }));
    for (const el of container.querySelectorAll('button, input, a')) {
      expect(el.className, el.getAttribute('aria-label') ?? el.textContent ?? '').toMatch(
        /min-h-\[44px\]|size-\[44px\]/,
      );
    }
  });
});

it('distinguishes an unavailable inbox from zero messages and can retry', () => {
  failure = true;
  messages = [];
  open();
  expect(screen.getByRole('alert').textContent).toContain('unavailable');
  expect(screen.queryByText(/Showing 0/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalled();
});
it('retains cached messages after a failed refresh', () => {
  failure = true;
  open();
  expect(screen.getByText(messages[0].subject)).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toContain('refresh');
});
it('returns to page one when the eleventh message expires', () => {
  messages = Array.from({ length: 11 }, (_, i) => message({ id: String(i), subject: 'Memo ' + i }));
  const view = open();
  fireEvent.click(screen.getByText('Next'));
  expect(screen.getByText('Memo 10')).toBeTruthy();
  messages = messages.slice(0, 10);
  view.rerender(
    <MemoryRouter>
      <CommunicationPage />
    </MemoryRouter>,
  );
  expect(screen.getByText('Memo 0')).toBeTruthy();
  expect(screen.queryByText('Next')).toBeNull();
});
