/** What each agent may do: the choices under Agents → Change, and the Tools tab. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../../../../../utils/api/client';
import { ROUTINE } from '../../../../../shared/agent-runs';
import type { VaultConnection } from '../../../../../shared/password-manager';
import { VASCO_AGENT_ID, type AgentWorkload } from '../../../../../shared/task-agents';
import { AgentsTab } from '../AgentsTab';
import { ToolsTab } from '../ToolsTab';

vi.mock('../../../../../utils/api/client', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  APIError: class extends Error {},
}));

const agent = (over: Partial<VaultConnection>): VaultConnection => ({
  id: 'c1',
  name: 'Claude',
  tool: 'claude',
  serviceIds: null,
  passwords: 'ask',
  redirectUri: '',
  status: 'active',
  createdAt: '2026-11-26T08:00:00Z',
  expiresAt: '2099-01-01T00:00:00Z',
  lastUsed: null,
  ...over,
});
let agents: VaultConnection[];
let hub: { aiPaused: boolean; work: AgentWorkload | null };

beforeEach(() => {
  vi.resetAllMocks();
  hub = { aiPaused: false, work: {} };
  vi.mocked(api.get).mockImplementation(async (path: string) => {
    if (path === '/password-vault/connections') return { items: agents, ...hub };
    if (path === '/password-vault/services') return { items: [] };
    throw new Error('unexpected GET ' + path);
  });
  vi.mocked(api.put).mockResolvedValue({});
});
afterEach(cleanup);

const show = (tab: 'agents' | 'tools') =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {tab === 'agents' ? <AgentsTab /> : <ToolsTab />}
    </QueryClientProvider>,
  );
const pressed = (group: string) =>
  within(screen.getByRole('group', { name: group }))
    .getAllByRole('button')
    .find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent;

it('shows what an agent can do and switches its tasks off', async () => {
  // Connected before the switch existed: no value, so it has its tasks.
  agents = [agent({})];
  show('agents');
  const can = await screen.findByRole('list', { name: 'What Claude can do' });
  expect(
    within(can)
      .getAllByRole('listitem')
      .map((l) => l.textContent),
  ).toEqual(['Tasks', 'No clients', 'Skills: read', 'Passwords: ask me']);
  fireEvent.click(screen.getByRole('button', { name: 'Change' }));
  await screen.findByRole('heading', { name: 'What Claude can do' });
  expect(
    ['Tasks', 'Make tasks', 'Skills', 'Clients', 'Passwords', 'Services', 'Submissions'].map(
      pressed,
    ),
  ).toEqual(['Do work', 'Off', 'Read', 'Off', 'Ask me', 'Every service', 'Off']);
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Tasks' })).getByRole('button', { name: 'Off' }),
  );
  expect(screen.getByText(/cannot be given a To-Do card/)).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(api.put).toHaveBeenCalledWith(
      '/password-vault/connections/c1',
      {
        name: 'Claude',
        serviceIds: null,
        passwords: 'ask',
        tasks: 'off',
        makesTasks: false,
        clients: 'off',
        submissions: 'off',
        writesSkills: false,
      },
      expect.anything(),
    ),
  );
});

it('lets an agent make tasks, with its own tasks off', async () => {
  agents = [agent({ tasks: 'off' })];
  show('agents');
  fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
  await screen.findByRole('dialog');
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Make tasks' })).getByRole('button', { name: 'On' }),
  );
  expect(screen.getByText(/The same email never makes two/)).toBeDefined();
  agents = [agent({ tasks: 'off', makesTasks: true })];
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(vi.mocked(api.put).mock.calls[0]?.[1]).toMatchObject({ tasks: 'off', makesTasks: true }),
  );
  // The list then says so, and the choice is still on when it is opened again.
  expect(await screen.findByText('Makes tasks')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Change' }));
  await screen.findByRole('dialog');
  expect(pressed('Make tasks')).toBe('On');
});

it('lets an agent read what came in, then make its tasks too', async () => {
  agents = [agent({ tasks: 'off' })];
  show('agents');
  const choose = async (name: string) => {
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    await screen.findByRole('dialog');
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Submissions' })).getByRole('button', { name }),
    );
  };
  const saved = async (submissions: VaultConnection['submissions']) => {
    agents = [agent({ tasks: 'off', submissions })];
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(vi.mocked(api.put).mock.calls.at(-1)?.[1]).toMatchObject({
      tasks: 'off',
      makesTasks: false,
      submissions,
    });
  };
  await choose('Read');
  expect(screen.getByText(/Email addresses and phone numbers are removed/)).toBeDefined();
  await saved('read');
  expect(await screen.findByText('Submissions: read')).toBeDefined();

  await choose('Make tasks');
  expect(screen.getByText(/A submission never gets two/)).toBeDefined();
  await saved('tasks');
  expect(await screen.findByText('Submissions: read and make tasks')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Change' }));
  await screen.findByRole('dialog');
  expect(pressed('Submissions')).toBe('Make tasks');
});

it('keeps tasks off when something else is changed', async () => {
  agents = [agent({ tasks: 'off' })];
  show('agents');
  expect(await screen.findByText('No tasks')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Change' }));
  await screen.findByRole('dialog');
  fireEvent.click(screen.getByRole('button', { name: 'Never' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(vi.mocked(api.put).mock.calls[0]?.[1]).toMatchObject({
      tasks: 'off',
      passwords: 'never',
    }),
  );
});

it('switches on the client of its task, and off again with its tasks', async () => {
  agents = [agent({ tasks: 'work', clients: 'off' })];
  show('agents');
  const saved = () => vi.mocked(api.put).mock.calls.at(-1)?.[1];
  const open = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    await screen.findByRole('dialog');
  };
  const save = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  };
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'The client on its task' }));
  expect(screen.getByText(/ID, tax and bank numbers are removed/)).toBeDefined();
  await save();
  expect(saved()).toMatchObject({ tasks: 'work', clients: 'task' });

  await open();
  fireEvent.click(screen.getByRole('button', { name: 'The client on its task' }));
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Tasks' })).getByRole('button', { name: 'Off' }),
  );
  expect(screen.queryByRole('group', { name: 'Clients' })).toBeNull();
  await save();
  expect(saved()).toMatchObject({ tasks: 'off', clients: 'off' });
});

it('lists every tool in plain words, with who has each switch on', async () => {
  agents = [
    agent({ clients: 'task', submissions: 'read' }),
    agent({
      id: 'c2',
      name: 'ChatGPT',
      tasks: 'off',
      makesTasks: true,
      clients: 'task',
      passwords: 'never',
    }),
    agent({ id: 'c3', name: 'Gone', status: 'revoked' }),
  ];
  show('tools');
  const tasks = await screen.findByRole('region', { name: 'Tasks' });
  await within(tasks).findByText('on for Claude');
  expect(within(tasks).getByText('send_for_review')).toBeDefined();
  expect(within(tasks).getByText('create_task')).toBeDefined();
  expect(within(tasks).getByText('on for ChatGPT')).toBeDefined();
  expect(within(tasks).getByText('No tool can complete a task.')).toBeDefined();
  const clients = screen.getByRole('region', { name: 'Clients' });
  expect(within(clients).getByText('get_task_client')).toBeDefined();
  expect(within(clients).getByText('on for Claude')).toBeDefined();
  const submissions = screen.getByRole('region', { name: 'Submissions' });
  expect(within(submissions).getByText('list_submissions')).toBeDefined();
  expect(within(submissions).getByText('Reading:').parentElement?.textContent).toBe(
    'Reading: on for Claude',
  );
  expect(within(submissions).getByText('Making tasks:').parentElement?.textContent).toBe(
    'Making tasks: off for every agent',
  );
  const skills = screen.getByRole('region', { name: 'Skills' });
  expect(within(skills).getByText('off for every agent')).toBeDefined();
  expect(within(skills).getByText(/Older names that still work: .*save_skill/)).toBeDefined();
  expect(
    within(screen.getByRole('region', { name: 'Logins' })).getByText('on for Claude'),
  ).toBeDefined();
  expect(
    within(screen.getByRole('region', { name: 'Platform' })).getByText(
      'On for every connected agent.',
    ),
  ).toBeDefined();
  expect(screen.queryByText(/Gone/)).toBeNull();
});

it('says how an agent runs and when it last checked its tasks', async () => {
  agents = [
    agent({
      runs: 'Every hour, 07:00–18:00 on weekdays',
      tasksCheckedAt: '2026-12-23T18:25:00Z',
      lastUsed: '2026-12-23T18:26:00Z',
    }),
    agent({ id: 'c2', name: 'ChatGPT', tool: 'chatgpt' }),
    agent({ id: 'c3', name: 'Grokbot', tool: 'other', tasks: 'off' }),
  ];
  show('agents');
  const row = async (name: string) =>
    (await screen.findByRole('list', { name: 'What ' + name + ' can do' })).closest('li')!;
  const claude = (await row('Claude')).textContent;
  expect(claude).toContain('Runs in Claude: Every hour, 07:00–18:00 on weekdays');
  expect(claude).toMatch(/Checked its tasks 23 Dec,? \d\d:25 · Last used 23 Dec,? \d\d:26/);
  const chatgpt = (await row('ChatGPT')).textContent;
  expect(chatgpt).toContain('No schedule: it works only when someone asks it to');
  expect(chatgpt).toContain('No task check recorded yet · Not used yet');
  expect((await row('Grokbot')).textContent).not.toContain('task check');
});

it('shows how many tasks each agent has open, and Vasco beside them', async () => {
  agents = [agent({}), agent({ id: 'c2', name: 'ChatGPT', tool: 'chatgpt' })];
  hub.work = {
    c1: { open: 2, startedAt: null },
    [VASCO_AGENT_ID]: { open: 1, startedAt: '2026-12-23T07:40:00Z' },
  };
  show('agents');
  const row = async (name: string) =>
    (await screen.findByRole('list', { name: 'What ' + name + ' can do' })).closest('li')!;
  expect((await row('Claude')).textContent).toContain('2 tasks open');
  expect((await row('ChatGPT')).textContent).toContain('No tasks open');
  const vasco = await row('Vasco');
  expect(vasco.textContent).toContain('1 task open');
  expect(vasco.textContent).toContain('Built in');
  expect(vasco.textContent).toContain('Tasks: drafts only');
  expect(vasco.textContent).toMatch(/Last started a card 23 Dec,? \d\d:40/);
  // Nothing about it is set here, apart from pausing all AI.
  expect(within(vasco).queryByRole('button')).toBeNull();
});

it('lists Vasco with no agent connected, and says when it is paused', async () => {
  agents = [];
  show('agents');
  expect(await screen.findByText('No outside agents connected yet')).toBeDefined();
  const row = screen.getByRole('list', { name: 'What Vasco can do' }).closest('li')!;
  expect(row.textContent).toContain('No tasks open');
  expect(row.textContent).toContain('Has not had a card yet');
  expect(within(row).queryByText('Paused')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Pause all' }));
  await waitFor(() => expect(api.post).toHaveBeenCalled());

  cleanup();
  hub = { aiPaused: true, work: null };
  show('agents');
  const paused = (await screen.findByRole('list', { name: 'What Vasco can do' })).closest('li')!;
  expect(within(paused).getByText('Paused')).toBeDefined();
  // A count that did not load is not shown as none.
  expect(paused.textContent).toContain('Open tasks did not load');
  expect(paused.textContent).not.toContain('Has not had');
});

it.each([
  { press: 'Pause all', aiPaused: false },
  { press: 'Resume', aiPaused: true },
])('says so when "$press" did not work', async ({ press, aiPaused }) => {
  agents = [agent({})];
  hub.aiPaused = aiPaused;
  vi.mocked(api.post).mockRejectedValue(new Error('No connection. Try again.'));
  const failed = vi.spyOn(toast, 'error');
  show('agents');
  fireEvent.click(await screen.findByRole('button', { name: press }));
  await waitFor(() => expect(failed).toHaveBeenCalledWith('No connection. Try again.'));
});

it('gives the instructions to copy and saves how often the agent runs', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  agents = [agent({})];
  show('agents');
  fireEvent.click(await screen.findByRole('button', { name: 'Set up schedule for Claude' }));
  const dialog = await screen.findByRole('dialog', { name: 'How Claude runs' });
  const link = within(dialog).getByRole('link', { name: 'Scheduled in Claude' });
  expect(link.getAttribute('href')).toBe('https://claude.ai/scheduled-task');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Copy instructions' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(ROUTINE));
  fireEvent.change(within(dialog).getByLabelText('How often it runs'), {
    target: { value: ' Every hour on weekdays. ' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(api.put).toHaveBeenCalledWith(
      '/password-vault/connections/c1',
      { runs: 'Every hour on weekdays' },
      expect.anything(),
    ),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('warns that ChatGPT can stop for an approval, and offers no instructions with tasks off', async () => {
  agents = [
    agent({ id: 'c2', name: 'ChatGPT', tool: 'chatgpt' }),
    agent({ id: 'c3', name: 'Grokbot', tool: 'other', tasks: 'off' }),
  ];
  show('agents');
  fireEvent.click(await screen.findByRole('button', { name: 'Set up schedule for ChatGPT' }));
  expect(await screen.findByText(/ChatGPT can stop to ask you/)).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Set up schedule for Grokbot' }));
  expect(await screen.findByText('Its tasks are off.')).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Copy instructions' })).toBeNull();
  expect(screen.getByLabelText('How often it runs')).toBeDefined();
});

it('marks an agent whose sign-in has ended, and says how to sign it in again', async () => {
  // Its connection runs to 2099 and its calls are refused: until this was
  // shown, the list gave no sign of it.
  const signedOut = {
    redirectUri: 'https://claude.ai/callback',
    signInEnds: '2026-12-26T11:49:30Z',
  };
  agents = [
    agent({ ...signedOut, renewsSignIn: false }),
    agent({ ...signedOut, id: 'c2', name: 'ChatGPT', tool: 'chatgpt', renewsSignIn: true }),
  ];
  show('agents');
  const row = (await screen.findByText('Claude', { selector: 'span' })).closest('li')!;
  expect(within(row).getByText('Sign in again')).toBeDefined();
  expect(within(row).getByText(/In Claude, open Settings → Connectors/)).toBeDefined();
  // The other one renews its sign-in by itself.
  expect(screen.getAllByText('Sign in again')).toHaveLength(1);
  // Paused says more than its sign-in does.
  cleanup();
  agents = [agent({ ...signedOut, renewsSignIn: false, status: 'paused' })];
  show('agents');
  expect(await screen.findByText('Paused')).toBeDefined();
  expect(screen.queryByText('Sign in again')).toBeNull();
});
