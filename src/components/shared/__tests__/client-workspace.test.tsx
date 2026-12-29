import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ClientPicker } from '../ClientPicker';
import { useInlineEditDialogClose } from '../unsaved-changes/useInlineEditDialogClose';
import { VascoSessionWorkspace } from '../vasco-chat/VascoSessionWorkspace';
import { VascoInlineChatCard } from '../vasco-chat/VascoInlineChatCard';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../../../utils/api', () => ({ api: { get } }));
const scroll = HTMLElement.prototype.scrollTo;
beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    cb(0);
    return 1;
  });
  HTMLElement.prototype.scrollTo = vi.fn();
});
afterEach(() => {
  vi.unstubAllGlobals();
  HTMLElement.prototype.scrollTo = scroll;
});

it('matches on the client identity number, returns the matching profile and allows deselection', async () => {
  const profile = {
    personalInformation: { firstName: 'Ada', lastName: 'Example', idNumber: '123456' },
  };
  get.mockResolvedValue({
    users: [
      { id: 'one', email: 'ada@example.test', profile },
      { id: 'two', name: 'Other Example' },
    ],
  });
  const select = vi.fn();
  const { rerender } = render(<ClientPicker selectedClient={null} onSelect={select} />);
  const input = screen.getByRole('combobox');
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: '123456' } });
  fireEvent.click(await screen.findByText('Ada Example'));
  expect(screen.queryByText('Other Example')).toBeNull();
  expect(select).toHaveBeenCalledWith(
    expect.objectContaining({ profile, id: 'one', idNumber: '123456' }),
  );
  rerender(<ClientPicker selectedClient={select.mock.calls[0][0]} onSelect={select} />);
  fireEvent.click(screen.getByRole('button'));
  expect(select).toHaveBeenLastCalledWith(null);
});

it('finds a client by first and last name together, and by an ID number stored on the profile', async () => {
  const filler = Array.from({ length: 24 }, (_, i) => ({ id: `f${i}`, name: `Filler Person${i}` }));
  get.mockResolvedValue({
    users: [
      ...filler,
      {
        id: 'one',
        email: 'ada@example.test',
        user_metadata: { firstName: 'Ada', surname: 'Oldname' },
        profile: { firstName: 'Ada', lastName: 'Example', idNumber: '9001015000082' },
      },
    ],
  });
  render(<ClientPicker selectedClient={null} onSelect={vi.fn()} />);
  const input = screen.getByRole('combobox');
  const search = (value: string) => fireEvent.change(input, { target: { value } });
  fireEvent.focus(input);
  expect(await screen.findByText(/The first 20 of 25/)).toBeTruthy();
  expect(screen.getAllByRole('option')).toHaveLength(20);
  for (const words of ['ada example', ' Ada Example ', '9001015000082']) {
    search(words);
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByText('Ada Example')).toBeTruthy();
  }
  expect(screen.queryByText(/The first 20/)).toBeNull();
  search('Oldname');
  expect(screen.getByText('No clients found')).toBeTruthy();
});

it('says that the clients could not be loaded, and tries again', async () => {
  get.mockRejectedValueOnce(new Error('offline'));
  render(<ClientPicker selectedClient={null} onSelect={vi.fn()} />);
  fireEvent.focus(screen.getByRole('combobox'));
  expect(await screen.findByText('The clients could not be loaded.')).toBeTruthy();
  expect(screen.queryByText('No clients found')).toBeNull();
  get.mockResolvedValue({ users: [{ id: 'two', name: 'Other Example' }] });
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Other Example')).toBeTruthy();
});

it('retains unsaved changes until explicitly discarded and closes a clean edit without prompting', () => {
  const cancel = vi.fn();
  const record = { name: 'Old' };
  function Editor() {
    const { handleDialogOpenChange, confirmDialog } = useInlineEditDialogClose({
      getItem: () => record,
      onCancelEdit: cancel,
    });
    return (
      <>
        <button onClick={() => handleDialogOpenChange('one', true)}>Edit</button>
        <button onClick={() => handleDialogOpenChange('one', false)}>Close</button>
        {confirmDialog}
      </>
    );
  }
  render(<Editor />);
  const click = (label: string) => fireEvent.click(screen.getByText(label));
  click('Edit');
  record.name = 'New';
  click('Close');
  click('Keep Editing');
  expect(cancel).not.toHaveBeenCalled();
  click('Close');
  click('Discard');
  expect(cancel).toHaveBeenCalledWith('one');
  click('Edit');
  click('Close');
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

const chat = () => ({
  input: 'How much?',
  error: null,
  messages: [],
  streamingContent: '',
  isLoading: false,
  onInputChange: vi.fn(),
  onSendMessage: vi.fn(),
});

it('allows multiline input, sends on Enter and switches from waiting to a streaming response', () => {
  const props = chat();
  const display = (loading: boolean, content = '') => (
    <MemoryRouter>
      <VascoInlineChatCard {...props} isLoading={loading} streamingContent={content} />
    </MemoryRouter>
  );
  const { rerender, container } = render(display(false));
  const text = screen.getByRole('textbox');
  fireEvent.change(text, { target: { value: 'Budget' } });
  expect(props.onInputChange).toHaveBeenCalledWith('Budget');
  fireEvent.keyDown(text, { key: 'Enter', shiftKey: true });
  expect(props.onSendMessage).not.toHaveBeenCalled();
  fireEvent.keyDown(text, { key: 'Enter' });
  expect(props.onSendMessage).toHaveBeenCalledOnce();
  rerender(display(true));
  expect(screen.getByRole('textbox').hasAttribute('disabled')).toBe(true);
  expect(container.querySelector('.animate-bounce')).toBeTruthy();
  rerender(display(true, 'Partial result'));
  expect(screen.getByText('Partial result')).toBeTruthy();
  expect(container.querySelector('.animate-bounce')).toBeNull();
});

it('shows table data for the correct response and records feedback against its message index', () => {
  const feedback = vi.fn();
  const timestamp = new Date('2026-02-04T12:00:00Z');
  render(
    <MemoryRouter>
      <VascoInlineChatCard
        {...chat()}
        onFeedback={feedback}
        messages={[
          { role: 'user', content: 'Show balances', timestamp },
          {
            role: 'assistant',
            content: 'Your allocation',
            timestamp,
            artifacts: [
              {
                type: 'table',
                title: 'Holdings',
                columns: ['Fund', 'Amount'],
                rows: [{ Fund: 'Savings', Amount: 450 }],
              },
            ],
          },
        ]}
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole('table').textContent).toContain('Savings');
  expect(screen.getByRole('table').textContent).toContain('450');
  fireEvent.click(screen.getByTitle('Helpful'));
  expect(feedback).toHaveBeenCalledWith(1, 'positive');
});

it('selects a previous session by id and distinguishes clearing from deleting', () => {
  const select = vi.fn(),
    clear = vi.fn(),
    remove = vi.fn();
  const date = '2026-01-01T12:00:00Z';
  render(
    <MemoryRouter>
      <VascoSessionWorkspace
        {...chat()}
        title="Vasco"
        subtitle="Planning"
        onSelectSession={select}
        onClearSession={clear}
        onClose={vi.fn()}
        onDeleteSession={remove}
        onCreateSession={vi.fn()}
        activeSessionId="current"
        sessions={['current', 'previous'].map((id) => ({
          id,
          title: id,
          createdAt: date,
          updatedAt: date,
          lastMessagePreview: 'Summary',
          messageCount: 2,
        }))}
        messages={[{ role: 'user', content: 'Current message', timestamp: new Date(date) }]}
      />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByText('previous'));
  expect(select).toHaveBeenCalledWith('previous');
  fireEvent.click(screen.getByTitle('Clear current chat'));
  expect(clear).toHaveBeenCalledOnce();
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTitle('Delete current chat'));
  expect(remove).toHaveBeenCalledOnce();
});
