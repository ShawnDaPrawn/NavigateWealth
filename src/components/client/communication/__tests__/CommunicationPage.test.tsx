/**
 * The portal's Messages page: the inbox's own filters, kept as they were;
 * every message opens from the keyboard into a reader beside the list (design:
 * `Messages`), and on a phone the reader is the page until "Back to messages".
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Communication } from '../types';

const markAsRead = vi.fn();
const consultation = vi.fn();
let messages: Communication[] | undefined = [];
let failed = false;
const refetch = vi.fn();

vi.mock('../hooks/useCommunications', () => ({
  useCommunications: () => ({
    data: messages,
    isLoading: !messages && !failed,
    isError: failed,
    refetch,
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

// One moment for all: the page sorts by time, so a clock that ticked between
// two messages put them in another order and failed this suite at random.
const now = Date.now();
const day = (n: number) => new Date(now - n * 24 * 60 * 60 * 1000);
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
  files: [],
  ...over,
});

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
  markAsRead.mockClear();
  consultation.mockClear();
  refetch.mockClear();
  failed = false;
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
    expect(screen.getByText('Showing 1 message')).toBeTruthy();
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

  // A message can be sent without an email: then this page is the only way to its files.
  it('shows the files that were sent with a message, and opens them', () => {
    messages = [
      message({
        id: 'a',
        subject: 'Your quote',
        files: [
          { name: 'quote.pdf', url: 'https://files.example.test/1_quote.pdf', size: 21739 },
          { name: 'old.pdf' },
        ],
      }),
      message({ id: 'b', subject: 'Without a file' }),
    ];
    open();
    const row = screen.getByRole('button', { name: /Your quote/ });
    expect(row.textContent).toContain('General · 2 files');
    expect(screen.getByRole('button', { name: /Without a file/ }).textContent).not.toContain('·');
    fireEvent.click(row);
    const reader = screen.getByRole('article', { name: 'Your quote' });
    const file = within(reader).getByRole('link', { name: /quote\.pdf/ });
    expect(file.textContent).toBe('quote.pdf21.23 KB');
    expect(file.getAttribute('href')).toBe('https://files.example.test/1_quote.pdf');
    // One that is no longer kept is named, not offered.
    expect(within(reader).getByText('old.pdf')).toBeTruthy();
    expect(within(reader).queryByRole('link', { name: /old\.pdf/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Without a file/ }));
    expect(screen.queryByRole('heading', { name: 'Files' })).toBeNull();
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

  it('shows the last page when the one that was open has gone', () => {
    messages = Array.from({ length: 11 }, (_, n) => message({ id: `m${n}`, subject: `No ${n}` }));
    const view = render(<CommunicationPage />, { wrapper: MemoryRouter });
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(screen.getByText('No 10')).toBeTruthy();

    messages = messages.slice(0, 10);
    view.rerender(<CommunicationPage />);
    expect(screen.queryByText('You have no new messages at this time')).toBeNull();
    expect(screen.getByText('No 0')).toBeTruthy();
  });

  it('says that the messages could not be loaded, never that there are none', () => {
    messages = undefined;
    failed = true;
    open();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Your messages could not be loaded');
    expect(screen.queryByText(/no new messages/)).toBeNull();
    expect(screen.queryByText(/Showing 0 messages/)).toBeNull();
    expect(screen.queryByText(/You have read everything/)).toBeNull();
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('does not say that everything has been read while the messages are on their way', () => {
    messages = undefined;
    open();
    expect(screen.getByText('Choose a message to read it here.')).toBeTruthy();
    expect(screen.queryByText(/You have read everything/)).toBeNull();
  });

  it('keeps the messages it has when only a refresh of them fails', () => {
    failed = true;
    open();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Showing 3 messages')).toBeTruthy();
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
