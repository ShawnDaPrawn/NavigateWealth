import { useEffect, useState, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAdminNavigation } from '../../admin/layout/AdminNavigationContext';
import { CONSENT_KEY } from '../../admin/layout/pendingConsent';
import { moduleConfig } from '../../admin/layout/config';
import type { AdminModule } from '../../admin/layout/types';
import {
  UnsavedChangesDialog,
  UnsavedChangesRegistryProvider,
  useUnsavedChangesRegistry,
  useUnsavedChangesGuard,
} from '../../shared/unsaved-changes';

const can = vi.fn();
const save = vi.fn();
const discard = vi.fn();
vi.mock('../../admin/modules/personnel/shell', () => ({
  useCurrentUserPermissions: () => ({ can }),
}));
vi.mock('../../admin/AdminLayout', () => ({ AdminLayout: Sidebar }));

type Navigation = { onModuleChange: (module: string) => void };
function Sidebar({ children, onModuleChange }: Navigation & { children: ReactNode }) {
  const { navigateToAccount, pendingSelection } = useAdminNavigation();
  return (
    <>
      <button onClick={() => onModuleChange('notes')}>Open notes</button>
      <button onClick={() => navigateToAccount('client', 'account-1')}>Find client</button>
      <output>{pendingSelection?.id}</output>
      {children}
    </>
  );
}

function Overview({
  onModuleChange,
  onViewTask,
}: Navigation & { onViewTask: (id: string) => void }) {
  return (
    <>
      <button onClick={() => onViewTask('Review #4 & 5')}>Due today</button>
      <button onClick={() => onModuleChange('calendar')}>View calendar</button>
    </>
  );
}

// An editor behind the router blocker. Most screens stop there; some are in the registry too.
function Draft({ registered }: { registered: boolean }) {
  const [dirty, setDirty] = useState(false);
  const { register, unregister } = useUnsavedChangesRegistry();
  const { tryAction, dialogProps } = useUnsavedChangesGuard({
    isDirty: dirty,
    onSave: save,
    onDiscard: discard,
  });
  useEffect(() => {
    if (!registered) return;
    register({ id: 'draft', isDirty: dirty, tryAction });
    return () => unregister('draft');
  }, [dirty, register, registered, unregister, tryAction]);
  return (
    <>
      <button onClick={() => setDirty(true)}>Edit draft</button>
      <UnsavedChangesDialog {...dialogProps} />
    </>
  );
}

// Stub the feature entry points. Keep the dashboard's actual lazy imports,
// permission gates, navigation context, module frame and deep link helpers.
const entries = {
  dashboard: ['dashboard', 'DashboardModule'],
  clients: ['client-management', 'ClientManagementModule'],
  personnel: ['personnel', 'PersonnelModule'],
  'advice-engine': ['advice-engine', 'AdviceEngineModule'],
  'product-management': ['product-management', 'ProductManagementModule'],
  resources: ['resources', 'ResourcesModule'],
  publications: ['publications', 'PublicationsModule'],
  compliance: ['compliance', 'ComplianceModule'],
  tasks: ['tasks', 'TaskManagementModule'],
  notes: ['notes', 'NotesModule'],
  applications: ['applications', 'ApplicationsModule'],
  submissions: ['submissions', 'SubmissionsModule'],
  communication: ['communication', 'CommunicationModule'],
  newsletter: ['newsletter', 'NewsletterModule'],
  marketing: ['social-media/shell', 'SocialMediaModule'],
  reporting: ['reporting', 'ReportingModule'],
  calendar: ['calendar', 'CalendarModule'],
  esign: ['esign/shell', 'EsignModule'],
  issues: ['issues/shell', 'IssuesModule'],
  'ai-management': ['ai-management', 'AIManagementModule'],
  'password-manager': ['password-manager', 'PasswordManagerModule'],
  locked: ['locked', 'LockedModule'],
} satisfies Record<AdminModule, [string, string]>;

const ids = Object.keys(entries) as AdminModule[];
for (const id of ids) {
  const [path, name] = entries[id];
  vi.doMock('@/components/admin/modules/' + path, () => ({
    [name]: (props: React.ComponentProps<typeof Overview>) => (
      <main>
        <h1>{name}</h1>
        {id === 'dashboard' && <Overview {...props} />}
        {id === 'clients' && <Draft registered />}
        {id === 'publications' && <Draft registered={false} />}
      </main>
    ),
  }));
}

const { AdminDashboardPage } = await import('../AdminDashboardPage');

beforeEach(() => {
  vi.resetAllMocks();
  can.mockReturnValue(true);
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  cleanup();
  sessionStorage.removeItem(CONSENT_KEY);
  vi.unstubAllGlobals();
});

function visit(search = '') {
  const router = createMemoryRouter([{ path: '/admin', element: <AdminDashboardPage /> }], {
    initialEntries: ['/admin' + search],
  });
  render(
    <UnsavedChangesRegistryProvider>
      <RouterProvider router={router} />
    </UnsavedChangesRegistryProvider>,
  );
  return router;
}

async function destination(id: AdminModule) {
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  expect((await screen.findByRole('main')).textContent).toContain(entries[id][1]);
  expect(can).toHaveBeenLastCalledWith(id);
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

it.each(ids)('opens the matching module for an authorised %s deep link', async (id) => {
  visit('?module=' + id);
  await destination(id);
});

it.each(ids)('refuses a denied %s deep link and drops its parameters on return', async (id) => {
  can.mockReturnValue(false);
  const router = visit('?module=' + id + '&clientId=private');
  expect(can).toHaveBeenLastCalledWith(id);
  expect(screen.getByText("You don't have access to " + moduleConfig[id].label)).toBeTruthy();
  expect(screen.queryByRole('main')).toBeNull();
  can.mockReturnValue(true);
  click('Back to Dashboard');
  await destination('dashboard');
  expect(router.state.location.search).toBe('');
});

it('leaves the page a person was on behind them, so Back returns to it', async () => {
  const file = '?module=clients&client=c1&ctab=policies';
  const router = visit(file);
  await destination('clients');
  click('Open notes');
  await destination('notes');
  // Pressing the module that is open adds nothing to go back through.
  click('Open notes');
  await act(() => router.navigate(-1));
  await destination('clients');
  expect(router.state.location.search).toBe(file);
});

it('applies dashboard permissions to unknown module addresses', async () => {
  can.mockReturnValue(false);
  const router = visit('?module=retired');
  expect(can).toHaveBeenLastCalledWith('dashboard');
  expect(screen.getByText('No access')).toBeTruthy();
  can.mockReturnValue(true);
  click('Back to Dashboard');
  await destination('dashboard');
  expect(router.state.location.search).toBe('');
});

it('keeps a task in browser history and strips old deep links for a widget switch', async () => {
  const router = visit('?clientId=old');
  await destination('dashboard');
  click('Due today');
  await destination('tasks');
  expect(router.state.historyAction).toBe('PUSH');
  expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({
    module: 'tasks',
    task: 'Review #4 & 5',
  });
  await act(() => router.navigate(-1));
  await destination('dashboard');
  click('View calendar');
  await destination('calendar');
  expect(router.state.location.search).toBe('?module=calendar');
});

it('passes a global search selection to the destination without exposing the ID in the URL', async () => {
  const router = visit('?module=submissions&id=previous');
  await destination('submissions');
  click('Find client');
  await destination('clients');
  expect(screen.getByText('account-1')).toBeTruthy();
  expect(router.state.location.search).toBe('?module=clients');
});

it.each([
  ['Discard Changes', 'clients'],
  ['Save & Leave', 'clients'],
  ['Discard Changes', 'publications'],
  ['Save & Leave', 'publications'],
] as const)(
  'defers a sidebar change until %s and prompts only once, in %s',
  async (choice, module) => {
    const original = `?module=${module}&clientId=private`;
    const router = visit(original);
    await destination(module);
    click('Edit draft');
    click('Open notes');
    click('Stay on Page');
    expect(router.state.location.search).toBe(original);
    save.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    click('Open notes');
    await act(async () => {
      click('Save & Leave');
    });
    expect(router.state.location.search).toBe(original);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    click('Open notes');
    click(choice);
    await destination('notes');
    expect(router.state.location.search).toBe('?module=notes');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(discard).toHaveBeenCalledTimes(choice === 'Discard Changes' ? 1 : 0);
    expect(save).toHaveBeenCalledTimes(choice === 'Save & Leave' ? 2 : 1);
  },
);

it.each([true, false])(
  'restores only a valid pending sign-in after login, valid %s',
  async (valid) => {
    sessionStorage.setItem(
      CONSENT_KEY,
      JSON.stringify({
        expires: Date.now() + (valid ? 60000 : -1),
        params: { client_id: 'agent-1' },
      }),
    );
    const router = visit();
    await destination(valid ? 'password-manager' : 'dashboard');
    expect(router.state.location.search).toBe(valid ? '?module=password-manager&tab=agents' : '');
    expect(sessionStorage.getItem(CONSENT_KEY) !== null).toBe(valid);
    expect(fetch).not.toHaveBeenCalled();
  },
);
