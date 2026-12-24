/** Giving a card to an agent, and what the card says while the agent has it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, renderWithQueryClient as render, screen, waitFor } from '@/test/utils';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/utils/api/client', () => ({ api: { get, post } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import {
  VASCO_AGENT_ID,
  type TaskAgentChoice,
  type TaskAgentWork,
} from '../../../../../../shared/task-agents';
import { tasksKeys } from '../../../../../../utils/queryKeys';
import type { Task } from '../../types';
import { TaskAgent } from '../TaskAgent';

const task = {
  id: 't-1',
  title: 'Get the statement',
  status: 'new',
  priority: 'medium',
  created_at: '2026-12-22T08:00:00Z',
  updated_at: '2026-12-22T08:00:00Z',
} as Task;
const work: TaskAgentWork = {
  id: 'work',
  agentId: 'claude',
  agentName: 'Claude',
  instructions: 'Download the Q4 statement.',
  givenBy: 'me',
  givenAt: '2026-12-22T07:58:00Z',
  openedAt: null,
  sentBackAt: null,
  question: null,
  askedAt: null,
  answeredAt: null,
  changedAt: '2026-12-22T07:58:00Z',
  state: 'given',
  connected: true,
};
const agents: TaskAgentChoice[] = [
  { id: 'chatgpt', name: 'ChatGPT', open: 0, tool: 'chatgpt', runs: null, checkedAt: null },
  { id: 'claude', name: 'Claude', open: 2, tool: 'claude', runs: 'Every hour', checkedAt: null },
];
const vasco = { ...agents[0], id: VASCO_AGENT_ID, name: 'Vasco', tool: null };
const ENDPOINT = '/operating-manual/tasks/t-1/agent';
let saves: (next: TaskAgentWork | null) => void;

function show(
  held: Partial<TaskAgentWork> | null,
  {
    on = task,
    choices = agents,
    ...props
  }: Partial<Parameters<typeof TaskAgent>[0]> & {
    on?: Task;
    choices?: typeof agents;
  } = {},
) {
  let view = { agents: choices, work: held && { ...work, ...held } };
  // What the server saved is what the next read returns.
  saves = (next) => post.mockImplementation(async () => (view = { agents, work: next }));
  get.mockImplementation(async (path: string) =>
    path === ENDPOINT
      ? view
      : { selfId: 'me', people: [{ id: 'me', name: 'Me Person', initials: 'MP' }] },
  );
  return render(<TaskAgent task={on} editable busy={false} issue={null} {...props} />);
}
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });

beforeEach(() => vi.clearAllMocks());

describe('giving a card to an agent', () => {
  it('sends the chosen agent its instructions, and says who will review', async () => {
    show(null);
    fireEvent.click(await screen.findByRole('button', { name: 'Give to an agent' }));
    fireEvent.change(screen.getByLabelText('Agent'), { target: { value: 'claude' } });
    expect(await screen.findByText(/moves to Review for you\. Only a person/)).toBeTruthy();
    expect(button('Give to Claude').disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Instructions for Claude'), {
      target: { value: ' Download the Q4 statement. ' },
    });
    saves(work);
    fireEvent.click(button('Give to Claude'));
    expect(await screen.findByRole('heading', { name: 'With Claude' })).toBeTruthy();
    expect(post).toHaveBeenCalledWith(
      ENDPOINT,
      {
        action: 'give',
        createdAt: task.created_at,
        agentId: 'claude',
        instructions: 'Download the Q4 statement.',
      },
      expect.anything(),
    );
  });

  it('keeps the instructions when it is refused, and waits for unsaved edits', async () => {
    const { rerender } = show(null);
    fireEvent.click(await screen.findByRole('button', { name: 'Give to an agent' }));
    fireEvent.change(screen.getByLabelText('Instructions for ChatGPT'), {
      target: { value: 'Do it' },
    });
    post.mockRejectedValue(new Error('An agent already has this task. Take it back first.'));
    fireEvent.click(button('Give to ChatGPT'));
    expect(await screen.findByText(/already has this task/)).toBeTruthy();
    expect(screen.getByDisplayValue('Do it')).toBeTruthy();

    rerender(<TaskAgent task={task} editable busy={false} issue="Save your changes first." />);
    expect(screen.getByText('Save your changes first.')).toBeTruthy();
    expect(button('Give to ChatGPT').disabled).toBe(true);
  });

  it.each([0, 1])(
    'keeps a refused handoff addressed to the chosen agent with %s alternatives',
    async (length) => {
      show(null, { choices: [...agents, vasco] });
      fireEvent.click(await screen.findByRole('button', { name: 'Give to an agent' }));
      fireEvent.change(screen.getByLabelText('Agent'), { target: { value: VASCO_AGENT_ID } });
      fireEvent.change(screen.getByLabelText('Instructions for Vasco'), {
        target: { value: 'Draft a note' },
      });
      post.mockRejectedValueOnce(new Error('Cannot give to Vasco.'));
      get.mockResolvedValue({ agents: agents.slice(0, length), work: null });
      fireEvent.click(button('Give to Vasco'));
      expect(await screen.findByText(/selected agent is unavailable/i)).toBeTruthy();
      expect(screen.getByDisplayValue('Draft a note')).toBeTruthy();
      expect(screen.getByLabelText<HTMLSelectElement>('Agent').value).toBe('');
      expect(button('Give to an agent').disabled).toBe(true);
      fireEvent.click(button('Give to an agent'));
      expect(post).toHaveBeenCalledTimes(1);
      if (length) {
        fireEvent.change(screen.getByLabelText('Agent'), { target: { value: 'chatgpt' } });
        saves({ ...work, agentId: 'chatgpt', agentName: 'ChatGPT' });
        fireEvent.click(button('Give to ChatGPT'));
        await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
        expect(post.mock.calls[1][1]).toMatchObject({
          agentId: 'chatgpt',
          instructions: 'Draft a note',
        });
      } else {
        get.mockResolvedValue({ agents: [vasco], work: null });
        fireEvent.click(button('Refresh agents'));
        expect(await screen.findByLabelText('Instructions for Vasco')).toHaveProperty(
          'value',
          'Draft a note',
        );
      }
    },
  );

  it.each([
    [null, 'you'],
    ['viewer', 'you'],
    ['other', 'Other'],
  ])(
    'previews the eligible reviewer for an agent handoff with saved reviewer %s',
    async (reviewer_id, expected) => {
      get.mockImplementation(async (path: string) =>
        path === ENDPOINT
          ? { agents: [vasco], work: null }
          : {
              selfId: 'me',
              people: [
                { id: 'me', name: 'Me' },
                { id: 'assigner', name: 'Assigner' },
                { id: 'other', name: 'Other' },
                { id: 'viewer', name: 'Viewer', canReview: false },
              ],
            },
      );
      render(
        <TaskAgent
          task={{ ...task, assigned_by: 'assigner', reviewer_id }}
          editable
          busy={false}
          issue={null}
        />,
      );
      fireEvent.click(await screen.findByRole('button', { name: 'Give to an agent' }));
      expect(await screen.findByText(new RegExp('moves to Review for ' + expected))).toBeTruthy();
    },
  );

  it('says that Vasco starts at once and only writes drafts', async () => {
    show(null, { choices: [...agents, vasco] });
    fireEvent.click(await screen.findByRole('button', { name: 'Give to an agent' }));
    fireEvent.change(screen.getByLabelText('Agent'), { target: { value: VASCO_AGENT_ID } });
    expect(screen.getByText(/starts at once\. It only writes drafts/)).toBeTruthy();
    expect(screen.queryByText(/has no schedule/)).toBeNull();
    expect(screen.getByText(/moves to Review.*Only a person can complete it/)).toBeTruthy();
  });

  it.each([
    ['nobody is connected', { choices: [] }],
    ['the viewer cannot edit', { editable: false }],
    ['the card is waiting', { on: { ...task, status: 'blocked' as const } }],
    ['it is a template', { on: { ...task, is_template: true } }],
  ])('is not offered when %s', async (_why, options) => {
    const { container } = show(null, options);
    await waitFor(() => expect(get).toHaveBeenCalledWith(ENDPOINT, expect.anything()));
    await waitFor(() => expect(container.textContent).toBe(''));
  });
});

describe('while an agent has the card', () => {
  it.each([
    [{}, 'Not started', /Claude starts when it next checks its tasks/],
    [{ openedAt: '2026-12-22T08:02:00Z' }, 'Working', /Read the card on/],
    [
      { sentBackAt: '2026-12-22T09:00:00Z' },
      'Not started',
      /reads your note when it next checks its tasks/,
    ],
    [
      { sentBackAt: '2026-12-22T09:00:00Z', answeredAt: '2026-12-22T09:30:00Z' },
      'Not started',
      /Answered on .* reads it when it next checks its tasks/,
    ],
  ])('says how far it is', async (held, pill, progress) => {
    show(held);
    expect(await screen.findByText(pill)).toBeTruthy();
    expect(screen.getByText(progress)).toBeTruthy();
    expect(screen.getByText('Download the Q4 statement.')).toBeTruthy();
  });

  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  it.each([
    ['Working', /less than a minute, then the card moves to Review/, ago(1)],
    ['Stopped', /did not finish\. Save an update to start it again/, ago(6)],
    ['Not started', /Save an update that says what to do and Vasco starts/, null],
  ])('says how far Vasco is: %s', async (pill, progress, openedAt) => {
    show(
      { agentId: VASCO_AGENT_ID, agentName: 'Vasco', openedAt },
      { choices: [...agents, vasco] },
    );
    expect(await screen.findByText(pill)).toBeTruthy();
    expect(screen.getByText(progress)).toBeTruthy();
    expect(screen.queryByText(/checks its tasks|has no schedule/)).toBeNull();
    expect(button('Take it back')).toBeTruthy();
  });

  it('looks again soon while Vasco has the card', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      show({ agentId: VASCO_AGENT_ID, agentName: 'Vasco', openedAt: ago(0) });
      expect(await screen.findByText('Working')).toBeTruthy();
      const reads = () => get.mock.calls.filter(([path]) => path === ENDPOINT).length;
      const before = reads();
      await act(() => vi.advanceTimersByTimeAsync(5_000));
      expect(reads()).toBe(before + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says it is on hold, and when the agent has lost its connection', async () => {
    show({ connected: false }, { on: { ...task, status: 'waiting_client' } });
    expect(await screen.findByText('On hold')).toBeTruthy();
    expect(screen.getByText('Claude cannot work on this at the moment.')).toBeTruthy();
  });

  it('reads the checklist and the files again when the agent has done something', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { queryClient } = show({ openedAt: '2026-12-22T08:02:00Z' });
      expect(await screen.findByText('Working')).toBeTruthy();
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      get.mockResolvedValue({ agents, work: { ...work, changedAt: '2026-12-22T08:05:00Z' } });
      await act(() => vi.advanceTimersByTimeAsync(15_000));
      for (const queryKey of [tasksKeys.checklist('t-1'), tasksKeys.files('t-1')])
        expect(invalidate).toHaveBeenCalledWith({ queryKey });
    } finally {
      vi.useRealTimers();
    }
  });

  const asked = {
    openedAt: '2026-12-22T08:02:00Z',
    question: 'Which account?',
    askedAt: '2026-12-22T09:30:00.123456+00:00',
  };
  it('recovers from an initial failure without closing the card', async () => {
    get.mockImplementation(async (path: string) => {
      if (path === ENDPOINT) throw new Error('Unavailable');
      return { selfId: 'me', people: [] };
    });
    render(<TaskAgent task={task} editable busy={false} issue={null} />);
    expect(await screen.findByText('Could not check the agent status.')).toBeTruthy();
    get.mockResolvedValue({ agents, work: { ...work, ...asked } });
    fireEvent.click(button('Retry status'));
    expect(await screen.findByText('Which account?')).toBeTruthy();
  });

  it('marks a failed poll as stale and automatically brings back the next question', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const current = { ...work, agentId: VASCO_AGENT_ID, agentName: 'Vasco', openedAt: ago(0) };
      show(current);
      await screen.findByText('Working');
      get.mockRejectedValueOnce(new Error('Unavailable'));
      await act(() => vi.advanceTimersByTimeAsync(5100));
      expect(screen.getByText('Agent status may be out of date.')).toBeTruthy();
      expect(screen.queryByText('Working')).toBeNull();
      get.mockResolvedValue({ agents: [vasco], work: { ...current, ...asked } });
      await act(() => vi.advanceTimersByTimeAsync(15100));
      expect(screen.getByText('Which account?')).toBeTruthy();
      expect(screen.queryByText('Agent status may be out of date.')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows its question and sends the answer to that question', async () => {
    show(asked);
    expect(await screen.findByText('Needs help')).toBeTruthy();
    expect(screen.getByText('Which account?')).toBeTruthy();
    expect(button('Send answer').disabled).toBe(true);
    const box = screen.getByLabelText('Your answer to Claude');
    fireEvent.change(box, { target: { value: ' The first one. ' } });
    post.mockRejectedValueOnce(new Error('The question was answered or the task changed.'));
    fireEvent.click(button('Send answer'));
    expect(await screen.findByText(/question was answered/)).toBeTruthy();
    expect(screen.getByDisplayValue('The first one.')).toBeTruthy();

    saves({ ...work, answeredAt: '2026-12-22T09:31:00Z' });
    fireEvent.click(button('Send answer'));
    expect(await screen.findByText(/Answered on/)).toBeTruthy();
    expect(post).toHaveBeenLastCalledWith(
      ENDPOINT,
      { action: 'answer', workId: 'work', askedAt: asked.askedAt, answer: 'The first one.' },
      expect.anything(),
    );
    expect(screen.queryByText('Which account?')).toBeNull();
  });

  it('never sends an answer to a question asked after it was written', async () => {
    show(asked);
    const box = await screen.findByLabelText('Your answer to Claude');
    fireEvent.change(box, { target: { value: 'The first one.' } });
    // The agent asked something else meanwhile. The next read brings it.
    const next = { ...work, ...asked, question: 'Which year?', askedAt: '2026-12-22T09:40:00Z' };
    post.mockRejectedValueOnce(new Error('The question was answered or the task changed.'));
    get.mockResolvedValue({ agents, work: next });
    fireEvent.click(button('Send answer'));
    expect(await screen.findByText('Which year?')).toBeTruthy();
    expect(screen.queryByDisplayValue('The first one.')).toBeNull();
    expect(button('Send answer').disabled).toBe(true);
  });

  it('shows the question but no answer box to someone who cannot edit', async () => {
    show(asked, { editable: false });
    expect(await screen.findByText('Which account?')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('takes the card back only after asking', async () => {
    show({});
    fireEvent.click(await screen.findByRole('button', { name: 'Take it back' }));
    expect(post).not.toHaveBeenCalled();
    saves(null);
    const confirm = await screen.findAllByRole('button', { name: 'Take it back' });
    fireEvent.click(confirm.at(-1)!);
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        ENDPOINT,
        { action: 'stop', workId: 'work' },
        expect.anything(),
      ),
    );
    expect(await screen.findByRole('button', { name: 'Give to an agent' })).toBeTruthy();
  });
});
