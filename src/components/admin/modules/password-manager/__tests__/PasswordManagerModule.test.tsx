import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../../../../../utils/api/client';
import type { ManualRecord } from '../../../../../shared/operating-manual';
import type {
  ServiceSummary,
  Skill,
  SkillSuggestion,
  VaultApproval,
  VaultConnection,
  VaultSummary,
} from '../../../../../shared/password-manager';
import { PasswordManagerModule } from '../PasswordManagerModule';

vi.mock('../../../../../utils/api/client', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  APIError: class extends Error {},
}));

const service = (over: Partial<ServiceSummary>): ServiceSummary => ({
  id: 'navigate-wealth',
  name: 'Navigate Wealth',
  website: 'https://www.navigatewealth.co/admin',
  description: 'Our own platform.',
  builtIn: true,
  createdAt: '',
  logins: 0,
  skills: 0,
  ...over,
});
const login = (over: Partial<VaultSummary>): VaultSummary => ({
  id: 'l1',
  revision: 'r1',
  serviceId: 'ag',
  name: 'Broker 1234',
  url: 'https://login.allangray.co.za',
  username: 'b1234',
  collectionId: 'brokerage',
  aiUse: 'ask',
  rotateMonths: 12,
  passwordChangedAt: null,
  hasOtp: false,
  health: { reused: false, stale: false, weak: false, exposed: false },
  seenByAi: [],
  ...over,
});
const skill = (over: Partial<Skill>): Skill => ({
  id: 's1',
  revision: 'r',
  name: 'Download a statement',
  whenToUse: 'When asked for a monthly statement.',
  instructions: 'Open Reports, choose the month, download the PDF.',
  serviceId: 'ag',
  credentialId: null,
  updatedAt: '2026-11-01T00:00:00Z',
  updatedBy: 'admin',
  ...over,
});

const services = [
  service({ logins: 0 }),
  service({
    id: 'ag',
    name: 'Allan Gray',
    builtIn: false,
    website: 'https://login.allangray.co.za',
    logins: 1,
    skills: 1,
  }),
];
const logins = [login({})];
const skills = [
  skill({}),
  skill({ id: 's2', name: 'Broker 1234 only', credentialId: 'l1', whenToUse: '' }),
];
const procedure = (over: Partial<ManualRecord>): ManualRecord => ({
  id: '0f6c3a59-5a39-4d27-9b5e-1d2c3b4a5f60',
  title: 'Allan Gray • Download a quarterly statement',
  category: 'Investments',
  whenToUse: 'When a client asks for a statement.',
  requirements: '',
  steps: ['Open the client', 'Download', 'File it'],
  stopWhen: '',
  completion: 'Filed',
  serviceId: 'ag',
  agentIds: ['c1'],
  vasco: true,
  state: 'published',
  version: 1,
  publishedVersion: 1,
  updatedAt: '2026-12-14T09:00:00Z',
  ...over,
});
const procedures = [
  procedure({}),
  procedure({
    id: '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d',
    title: 'Prepare a fund switch',
    state: 'draft',
    version: 1,
    publishedVersion: null,
    steps: ['Prepare'],
  }),
];
const claude: VaultConnection = {
  id: 'c1',
  name: 'Claude',
  tool: 'claude',
  serviceIds: ['ag'],
  passwords: 'ask',
  redirectUri: '',
  status: 'active',
  createdAt: '',
  expiresAt: '2099-01-01T00:00:00Z',
  lastUsed: null,
};
let approvals: VaultApproval[] = [];
let connections: VaultConnection[] = [];
let suggestions: SkillSuggestion[] = [];
const suggestion: SkillSuggestion = {
  id: '7c2d4e6f-8a9b-4c1d-8e2f-3a4b5c6d7e8f',
  revision: 'rev-1',
  name: 'Broker 1234 only',
  whenToUse: 'When this broker signs in.',
  instructions: 'Accept the new terms page first.',
  serviceId: 'ag',
  credentialId: 'l1',
  replaces: 's2',
  note: 'A terms page now appears after sign-in.',
  connectionId: 'c1',
  connectionName: 'Claude',
  suggestedAt: '2026-12-21T10:00:00Z',
};

beforeEach(() => {
  vi.resetAllMocks();
  approvals = [];
  connections = [];
  suggestions = [];
  vi.mocked(api.get).mockImplementation(async (path: string) => {
    if (path === '/password-vault') return { items: logins };
    if (path === '/password-vault/services') return { items: services };
    if (path === '/password-vault/skills') return { items: skills };
    if (path === '/password-vault/approvals') return { items: approvals };
    if (path === '/password-vault/suggestions') return { items: suggestions, more: false };
    if (path === '/password-vault/procedure-suggestions') return { items: [], more: false };
    if (path === '/password-vault/connections') return { items: connections, aiPaused: false };
    if (path === '/operating-manual/library') return { items: procedures, more: false };
    if (path.startsWith('/password-vault/events')) return { items: [], nextCursor: null };
    throw new Error('unexpected GET ' + path);
  });
});
afterEach(cleanup);

function Search() {
  return <output data-testid="search">{useLocation().search}</output>;
}
let client: QueryClient;
function renderModule(entry = '/admin?module=password-manager') {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // A data router, as in the app: the procedure editor guards unsaved changes.
  const page = (
    <>
      <PasswordManagerModule />
      <Search />
    </>
  );
  const router = createMemoryRouter([{ path: '/admin', element: page }], {
    initialEntries: [entry],
  });
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}
function pickTab(name: string) {
  const tab = screen.getByRole('tab', { name: new RegExp('^' + name) });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
}

describe('PasswordManagerModule', () => {
  it('is the Agent Hub: five tabs, Agents first, and no broker-reporting screens', async () => {
    renderModule();
    expect(screen.getByRole('heading', { level: 1, name: 'Agent Hub' })).toBeDefined();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Agents',
      'Skills',
      'Logins',
      'Tools',
      'Activity',
    ]);
    expect(screen.getByRole('tab', { name: /^Agents/ }).getAttribute('aria-selected')).toBe('true');
    pickTab('Logins');
    await screen.findByText('Broker 1234');
    expect(screen.getByTestId('search').textContent).toBe('?module=password-manager&tab=logins');
    expect(screen.queryByText(/broker reporting/i)).toBeNull();
    expect(screen.getByText('Our platform')).toBeDefined();
  });

  it('lists Navigate Wealth first and groups logins under their service', async () => {
    renderModule('/admin?module=password-manager&tab=logins');
    await screen.findByText('Broker 1234');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings[0]).toMatch(/^Navigate Wealth/);
    expect(headings[1]).toMatch(/^Allan Gray/);
    expect(
      screen.getByText(/Add the Navigate Wealth account your AI agents sign in with/),
    ).toBeDefined();
  });

  it('opens a login with its shared skills, then its own, and previews what an agent reads', async () => {
    renderModule('/admin?module=password-manager&tab=logins');
    fireEvent.click(await screen.findByText('Broker 1234'));
    expect(await screen.findByText('What an agent reads for this login')).toBeDefined();
    expect(screen.getByText('Shared by every Allan Gray login')).toBeDefined();
    expect(screen.getByText('Download a statement')).toBeDefined();
    expect(screen.getByText('Broker 1234 only')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const dialog = await screen.findByRole('dialog');
    const text = within(dialog).getByText(/Working with/).textContent ?? '';
    expect(text.indexOf('Download a statement')).toBeLessThan(text.indexOf('Broker 1234 only'));
    expect(text).not.toMatch(/password:/i);
  });

  it('saves a shared skill written in plain English', async () => {
    vi.mocked(api.post).mockResolvedValue(skill({ id: 'new' }));
    renderModule('/admin?module=password-manager&tab=skills&skill=new&skillService=ag');
    fireEvent.change(await screen.findByLabelText('What is the job?'), {
      target: { value: 'Check a client’s holdings' },
    });
    fireEvent.change(screen.getByLabelText(/When should an agent use it/), {
      target: { value: 'When asked what a client holds.' },
    });
    fireEvent.change(screen.getByLabelText(/^Instructions/), {
      target: { value: 'Search the client, open Holdings, report the values.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save skill' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        '/password-vault/skills',
        {
          name: 'Check a client’s holdings',
          whenToUse: 'When asked what a client holds.',
          instructions: 'Search the client, open Holdings, report the values.',
          serviceId: 'ag',
          credentialId: null,
        },
        expect.anything(),
      ),
    );
  });

  it('saves a skill against the version that was opened, not one a colleague saved since', async () => {
    renderModule('/admin?module=password-manager&tab=skills&skill=s1');
    const words = await screen.findByLabelText<HTMLTextAreaElement>(/^Instructions/);
    fireEvent.change(words, { target: { value: 'Mine' } });

    const answer = vi.mocked(api.get).getMockImplementation()!;
    const newer = skill({ revision: 'theirs', name: 'Renamed by a colleague' });
    vi.mocked(api.get).mockImplementation((path, options) =>
      path === '/password-vault/skills'
        ? Promise.resolve({ items: [newer] })
        : answer(path, options),
    );
    await act(async () => {
      await client.invalidateQueries();
      await new Promise((settled) => setTimeout(settled));
    });
    vi.mocked(api.put).mockRejectedValue(new Error('Someone else changed this skill.'));
    fireEvent.click(screen.getByRole('button', { name: 'Save skill' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Someone else changed');
    expect(api.put).toHaveBeenCalledWith(
      '/password-vault/skills/s1',
      expect.objectContaining({ revision: 'r' }),
      expect.anything(),
    );
    expect(words.value).toBe('Mine');
  });

  it('connects Claude with its callback filled in and shows the client ID and secret once', async () => {
    vi.mocked(api.post).mockResolvedValue({
      connection: {
        id: 'client-id-1',
        name: 'Claude — Shawn',
        tool: 'claude',
        serviceIds: null,
        passwords: 'ask',
        redirectUri: 'https://claude.ai/api/mcp/auth_callback',
        status: 'active',
        createdAt: '',
        expiresAt: '',
        lastUsed: null,
      },
      clientSecret: 'secret-1',
    });
    renderModule('/admin?module=password-manager&tab=agents');
    expect(
      await screen.findByText(
        'https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/agent-hub/mcp',
      ),
    ).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Connect agent' }));
    fireEvent.change(await screen.findByLabelText('Name'), {
      target: { value: 'Claude — Shawn' },
    });
    expect(screen.getByLabelText('Callback address')).toHaveProperty(
      'value',
      'https://claude.ai/api/mcp/auth_callback',
    );
    // Off unless a person switches it on: a skill steers every agent that reads it.
    const suggest = screen.getByRole('button', { name: 'Read and suggest' });
    expect(suggest.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(suggest);
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Connect agent' }),
    );
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        '/password-vault/connections',
        {
          name: 'Claude — Shawn',
          tool: 'claude',
          serviceIds: null,
          passwords: 'ask',
          tasks: 'work',
          makesTasks: false,
          clients: 'off',
          submissions: 'off',
          writesSkills: true,
          redirectUri: 'https://claude.ai/api/mcp/auth_callback',
          expiresInDays: 90,
        },
        expect.anything(),
      ),
    );
    expect(await screen.findByDisplayValue('client-id-1')).toBeDefined();
    expect(screen.getByDisplayValue('secret-1')).toBeDefined();
  });

  it('lets a person approve a password request under Activity', async () => {
    approvals = [
      {
        id: 'a1',
        connectionId: 'c1',
        connectionName: 'Claude — Shawn',
        action: 'reveal',
        credentialId: 'l1',
        credentialName: 'Broker 1234',
        reason: 'October statement',
        state: 'pending',
        decidedBy: null,
        createdAt: '2026-11-24T10:00:00Z',
        expiresAt: '2026-11-24T10:15:00Z',
      },
    ];
    vi.mocked(api.post).mockResolvedValue({ ...approvals[0], state: 'approved' });
    renderModule('/admin?module=password-manager&tab=logins');
    await screen.findByText('Broker 1234');
    pickTab('Activity');
    expect(
      await screen.findByText(/Claude — Shawn wants the password for Broker 1234/),
    ).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        '/password-vault/approvals/a1/approve',
        {},
        expect.anything(),
      ),
    );
  });
});

it('does not say that nothing waits when that could not be read', async () => {
  const answer = vi.mocked(api.get).getMockImplementation()!;
  let failing = true;
  vi.mocked(api.get).mockImplementation((path, ...rest) =>
    failing && path === '/password-vault/approvals'
      ? Promise.reject(new Error('The server is busy'))
      : answer(path, ...rest),
  );
  renderModule('/admin?module=password-manager&tab=activity');
  expect(await screen.findByText('Loading what waits for you…')).toBeDefined();
  expect(
    await screen.findByText('What waits for you did not load', undefined, { timeout: 4000 }),
  ).toBeDefined();
  expect(screen.queryByText(/^Nothing waiting/)).toBeNull();
  failing = false;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(/^Nothing waiting/)).toBeDefined();
});

describe('Agent Hub → Skills', () => {
  const rows = () => screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
  const show = (name: string) =>
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Show' })).getByRole('button', {
        name: new RegExp('^' + name),
      }),
    );

  it('lists every procedure and sign-in skill once, with who can use each', async () => {
    connections = [claude, { ...claude, id: 'c2', name: 'Old agent', status: 'revoked' }];
    renderModule('/admin?module=password-manager&tab=skills');
    await screen.findByText('Prepare a fund switch');
    expect(rows()).toHaveLength(4);
    const [procedureRow, ownRow, sharedRow, draftRow] = [
      'Allan Gray • Download a quarterly statement',
      'Broker 1234 only',
      'Download a statement',
      'Prepare a fund switch',
    ].map((title) => rows().find((r) => r.includes(title)) ?? '');
    expect(procedureRow).toMatch(/Procedure · Investments · 3 steps/);
    expect(procedureRow).toMatch(/Allan Gray/);
    expect(procedureRow).toMatch(/StaffVascoClaude/);
    expect(procedureRow).toMatch(/Published v1/);
    expect(ownRow).toMatch(/Sign-in skill/);
    expect(ownRow).toMatch(/Uses: Broker 1234/);
    expect(sharedRow).toMatch(/Every Allan Gray login/);
    expect(sharedRow).toMatch(/Claude/);
    expect(sharedRow).not.toMatch(/Old agent/);
    expect(draftRow).toMatch(/Not yet in use/);
    expect(draftRow).toMatch(/Draft/);
  });

  it('narrows the list by kind, by system and by words', async () => {
    renderModule('/admin?module=password-manager&tab=skills');
    await screen.findByText('Prepare a fund switch');
    expect(screen.getByRole('button', { name: /^All4$/ })).toBeDefined();
    show('Drafts');
    expect(rows()).toEqual([expect.stringContaining('Prepare a fund switch')]);
    show('Sign-in skills');
    expect(rows()).toHaveLength(2);
    show('Procedures');
    expect(rows()).toHaveLength(2);
    show('All');
    fireEvent.change(screen.getByLabelText('Search skills'), {
      target: { value: 'quarterly download' },
    });
    expect(rows()).toEqual([expect.stringContaining('Download a quarterly statement')]);
    fireEvent.change(screen.getByLabelText('Search skills'), { target: { value: 'nothing' } });
    expect(screen.getByText('No skills match')).toBeDefined();
    // The whole library is loaded, so words never go to the server.
    await new Promise((resolve) => setTimeout(resolve, 400));
    const paths = vi.mocked(api.get).mock.calls.map(([path]) => String(path));
    expect(paths.filter((path) => path.startsWith('/operating-manual/library'))).toEqual([
      '/operating-manual/library',
    ]);
  });

  it('searches the server once the procedure list is cut short at 500', async () => {
    const hidden = procedure({
      id: '5a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d',
      title: 'Sygnia • Reconcile assets',
    });
    const get = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (path: string, ...rest) => {
      if (path === '/operating-manual/library') return { items: procedures, more: true };
      if (path === '/operating-manual/library?q=sygnia%20assets')
        return { items: [hidden], more: false };
      return get(path, ...rest);
    });
    renderModule('/admin?module=password-manager&tab=skills');
    expect(await screen.findByText('Showing the first 500 procedures.')).toBeDefined();
    fireEvent.change(screen.getByLabelText('Search skills'), {
      target: { value: ' sygnia assets ' },
    });
    expect(await screen.findByText('Sygnia • Reconcile assets')).toBeDefined();
    expect(rows()).toHaveLength(1);
    expect(screen.queryByText('Showing the first 500 procedures.')).toBeNull();
  });

  it('opens a procedure, a sign-in skill and a new procedure as pages of their own', async () => {
    renderModule('/admin?module=password-manager&tab=skills');
    fireEvent.click(await screen.findByText('Prepare a fund switch'));
    expect(screen.getByTestId('search').textContent).toBe(
      '?module=password-manager&tab=skills&procedure=9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d',
    );
    cleanup();
    renderModule('/admin?module=password-manager&tab=skills');
    fireEvent.click(await screen.findByText('Broker 1234 only'));
    expect(screen.getByTestId('search').textContent).toBe(
      '?module=password-manager&tab=skills&skill=s2',
    );
    cleanup();
    renderModule('/admin?module=password-manager&tab=skills');
    await screen.findByText('Prepare a fund switch');
    fireEvent.pointerDown(screen.getByRole('button', { name: /New skill/ }), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Procedure/ }));
    expect(screen.getByTestId('search').textContent).toBe(
      '?module=password-manager&tab=skills&procedure=new',
    );
  });

  it('puts what agents suggested first, waiting for you, and publishes one after review', async () => {
    suggestions = [suggestion];
    vi.mocked(api.post).mockResolvedValue(skill({ id: 's2' }));
    renderModule('/admin?module=password-manager&tab=skills');
    expect(
      await screen.findByText('1 skill suggested by an agent is waiting for you.'),
    ).toBeDefined();
    expect(screen.getByRole('tab', { name: /^Skills/ }).textContent).toBe('Skills1');
    expect(rows()[0]).toMatch(/Sign-in skill · suggested by Claude · a change/);
    expect(rows()[0]).toMatch(/Not yet in use/);
    fireEvent.click(screen.getByRole('button', { name: 'Review suggestions' }));
    expect(rows()).toHaveLength(1);
    fireEvent.click(screen.getByText('Broker 1234 only'));
    expect(screen.getByTestId('search').textContent).toBe(
      '?module=password-manager&tab=skills&suggestion=' + suggestion.id,
    );
    expect(await screen.findByText('Review a suggested skill')).toBeDefined();
    expect(screen.getByText(/It changes the published skill “Broker 1234 only”/)).toBeDefined();
    expect(screen.getByText('A terms page now appears after sign-in.')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        '/password-vault/suggestions/' + suggestion.id + '/publish',
        {
          revision: 'rev-1',
          skillRevision: 'r',
          skill: {
            name: 'Broker 1234 only',
            whenToUse: 'When this broker signs in.',
            instructions: 'Accept the new terms page first.',
            serviceId: 'ag',
            credentialId: 'l1',
          },
        },
        expect.anything(),
      ),
    );
  });

  it('discards a suggestion after asking, and says when it has already gone', async () => {
    suggestions = [{ ...suggestion, replaces: null, name: 'A new trick' }];
    vi.mocked(api.delete).mockResolvedValue({ success: true });
    renderModule('/admin?module=password-manager&tab=skills&suggestion=' + suggestion.id);
    expect(await screen.findByText(/It adds a skill/)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard', hidden: false }));
    await waitFor(() =>
      expect(api.delete).toHaveBeenCalledWith(
        '/password-vault/suggestions/' + suggestion.id + '?revision=rev-1',
        expect.anything(),
      ),
    );
    cleanup();
    suggestions = [];
    renderModule('/admin?module=password-manager&tab=skills&suggestion=' + suggestion.id);
    expect(
      await screen.findByText('This suggestion was already published or discarded.'),
    ).toBeDefined();
  });
});
