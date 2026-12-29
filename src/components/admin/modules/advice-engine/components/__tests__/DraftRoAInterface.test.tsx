/**
 * DraftRoAInterface — new-draft creation regression test
 * ======================================================
 *
 * Guards the fix for "RoA not found": the wizard must CREATE a new draft on the
 * server (POST, null id) before advancing. The previous behaviour generated a
 * client-side id (`roa-${Date.now()}`) and only ever PUT it — but the PUT route
 * requires the draft to already exist, so the first save 404'd with
 * "RoA draft not found" and the whole RoA flow (including the AI conversation,
 * whose endpoints all load the draft) was dead.
 *
 * The later wizard steps are stubbed so the test stays focused on the start
 * step's create action and needs no client-search / contract wiring.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

vi.mock('../roa-steps/RoAStepClient', () => ({
  RoAStepClient: ({ onUpdate }: { onUpdate: (u: Partial<RoADraft>) => void }) => (
    <div>
      <p>client-step</p>
      <button onClick={() => onUpdate({ clientId: 'client-b', clientData: undefined })}>
        Pick another client
      </button>
    </div>
  ),
}));
vi.mock('../roa-steps/RoAStepModules', () => ({
  RoAStepModules: ({
    draft,
    onUpdate,
  }: {
    draft: RoADraft;
    onUpdate: (u: Partial<RoADraft>) => void;
  }) => (
    <div>
      <p>modules-step</p>
      <p>Chosen: {draft.selectedModules.join(', ') || 'none'}</p>
      <p>Answered: {Object.keys(draft.moduleData).join(', ') || 'none'}</p>
      <button onClick={() => onUpdate({ selectedModules: [...draft.selectedModules, 'estate'] })}>
        Tick estate
      </button>
    </div>
  ),
}));
vi.mock('../roa-steps/RoAStepModuleConversation', () => ({
  RoAStepModuleConversation: () => <div>conversation-step</div>,
}));
vi.mock('../roa-steps/RoAStepReview', () => ({
  RoAStepReview: () => <div>review-step</div>,
}));

vi.mock('../../api', () => ({
  roaApi: {
    getModuleContracts: vi.fn().mockResolvedValue([]),
    listDrafts: vi.fn().mockResolvedValue([]),
    saveDraft: vi.fn(),
    startConversation: vi.fn().mockResolvedValue({ progress: { modules: [], allComplete: false } }),
    deleteDraft: vi.fn().mockResolvedValue(undefined),
  },
}));

import { BreadcrumbContext } from '@/components/admin/layout/page';
import { DataRouter } from '@/test/DataRouter';
import { DraftRoAInterface } from '../DraftRoAInterface';
import { roaApi } from '../../api';
import type { RoADraft } from '../../types';

const mockedSaveDraft = vi.mocked(roaApi.saveDraft);

const serverDraft = {
  id: 'server-draft-1',
  selectedModules: [],
  moduleData: {},
  status: 'draft',
  version: 1,
  createdAt: new Date(),
  updatedAt: new Date(),
} as unknown as RoADraft;

function renderInterface() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <DraftRoAInterface />
    </QueryClientProvider>,
    { wrapper: DataRouter },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('DraftRoAInterface — new draft creation', () => {
  it('creates the draft on the server via POST (null id) before advancing', async () => {
    mockedSaveDraft.mockResolvedValue(serverDraft);

    renderInterface();

    const beginButton = await screen.findByRole('button', { name: /Begin RoA Draft/i });
    fireEvent.click(beginButton);

    await waitFor(() => {
      expect(mockedSaveDraft).toHaveBeenCalledWith(
        null,
        expect.objectContaining({ status: 'draft' }),
      );
    });

    // The first save must use a null id (POST/create), never a client-generated
    // id that the server has never seen.
    expect(mockedSaveDraft.mock.calls[0][0]).toBeNull();
    // Once created, the wizard advances to the (stubbed) client step.
    expect(await screen.findByText('client-step')).toBeTruthy();
  });

  it('does not create duplicate drafts when the Begin button is double-clicked', async () => {
    // Keep the create in flight so the second click lands before it resolves.
    let resolveSave: (draft: RoADraft) => void = () => {};
    mockedSaveDraft.mockImplementation(
      () =>
        new Promise<RoADraft>((resolve) => {
          resolveSave = resolve;
        }),
    );

    renderInterface();

    const beginButton = await screen.findByRole('button', { name: /Begin RoA Draft/i });
    fireEvent.click(beginButton);
    fireEvent.click(beginButton); // second click while the first POST is in flight

    // The re-entry guard (and disabled button) must collapse this to one create.
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);

    resolveSave(serverDraft);
    expect(await screen.findByText('client-step')).toBeTruthy();
  });
});

describe('DraftRoAInterface — saving', () => {
  const storedDraft = {
    ...serverDraft,
    clientId: 'client-a',
    clientSnapshot: { clientId: 'client-a', displayName: 'Ann Example' },
    selectedModules: ['cover'],
    moduleData: { cover: { amount: '2000000' } },
  } as unknown as RoADraft;

  /** A save that stays on its way until the test answers it. */
  function holdSave() {
    let answer: (draft: RoADraft) => void = () => {};
    mockedSaveDraft.mockImplementation(
      () => new Promise<RoADraft>((resolve) => (answer = resolve)),
    );
    return (draft: RoADraft) => act(async () => answer(draft));
  }
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

  async function resumeAtClientStep() {
    vi.mocked(roaApi.listDrafts).mockResolvedValue([storedDraft]);
    renderInterface();
    fireEvent.click(await screen.findByRole('button', { name: /resume|continue/i }));
    await screen.findByText('conversation-step');
    click('Back');
    click('Back');
    await screen.findByText('client-step');
  }

  it('asks before moving the draft to another client, then shows what the server kept', async () => {
    await resumeAtClientStep();
    const answerSave = holdSave();
    click('Pick another client');
    click('Continue to modules');

    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('Ann Example');
    expect(mockedSaveDraft).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change client' }));

    await waitFor(() => expect(mockedSaveDraft).toHaveBeenCalledTimes(1));
    expect(mockedSaveDraft.mock.calls[0][1]).toMatchObject({ clientId: 'client-b' });
    // The next step waits, so nothing typed for the new client can be cleared.
    expect(screen.queryByText('modules-step')).toBeNull();

    await answerSave({ ...storedDraft, clientId: 'client-b', moduleData: {} });
    expect(await screen.findByText('Answered: none')).toBeTruthy();
    // A second save here would send the previous client's answers back up.
    expect(mockedSaveDraft).toHaveBeenCalledTimes(1);
  });

  it('leaves the draft with its client when the adviser says no', async () => {
    await resumeAtClientStep();
    click('Pick another client');
    click('Continue to modules');
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }),
    );

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(mockedSaveDraft).not.toHaveBeenCalled();
    expect(screen.getByText('client-step')).toBeTruthy();
  });

  it('offers no save when leaving would store another client without asking', async () => {
    await resumeAtClientStep();
    click('Pick another client');
    click('Back');
    fireEvent.click(await screen.findByRole('button', { name: /Begin RoA draft/i }));
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(dialog.queryByRole('button', { name: 'Save & Leave' })).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: 'Stay on Page' }));
    expect(mockedSaveDraft).not.toHaveBeenCalled();
  });

  it('keeps a module ticked while the save was on its way', async () => {
    await resumeAtClientStep();
    const answerSave = holdSave();
    click('Continue to modules');
    await screen.findByText('modules-step');
    click('Tick estate');
    await answerSave({ ...storedDraft, version: 2 });

    expect(screen.getByText('Chosen: cover, estate')).toBeTruthy();
    expect(screen.getByText('Draft v2')).toBeTruthy();
  });

  it('starts the conversations only once the choice of modules is saved', async () => {
    mockedSaveDraft.mockResolvedValue({ ...serverDraft, clientId: 'client-b' });
    renderInterface();
    fireEvent.click(await screen.findByRole('button', { name: /Begin RoA Draft/i }));
    await screen.findByText('client-step');
    click('Continue to modules');
    await screen.findByText('modules-step');
    await waitFor(() => expect(screen.queryByText('Saving...')).toBeNull());

    const answerSave = holdSave();
    click('Tick estate');
    click('Continue');
    await screen.findByText('conversation-step');
    expect(roaApi.startConversation).not.toHaveBeenCalled();

    await answerSave({ ...serverDraft, clientId: 'client-b', selectedModules: ['estate'] });
    await waitFor(() => expect(roaApi.startConversation).toHaveBeenCalledWith('server-draft-1'));
  });
});

describe('DraftRoAInterface — step progress', () => {
  it('shows the four steps with the current one marked, and Back / Continue to modules', async () => {
    mockedSaveDraft.mockResolvedValue(serverDraft);
    renderInterface();

    fireEvent.click(await screen.findByRole('button', { name: /Begin RoA draft/i }));
    expect(await screen.findByText('client-step')).toBeTruthy();

    const steps = screen.getByRole('list', { name: 'Record of Advice steps' });
    expect(steps.textContent).toContain('Client');
    expect(steps.textContent).toContain('Modules');
    expect(steps.textContent).toContain('Module details');
    expect(steps.textContent).toContain('Review & compile');
    expect(steps.querySelector('[aria-current="step"]')?.textContent).toBe('1');

    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
    // No client chosen yet, so the wizard cannot move on.
    expect(
      (screen.getByRole('button', { name: 'Continue to modules' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

describe('DraftRoAInterface — breadcrumb', () => {
  it('adds the wizard step to the top-bar trail', async () => {
    mockedSaveDraft.mockResolvedValue(serverDraft);
    const setTrail = vi.fn();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <BreadcrumbContext.Provider value={{ trail: [], setTrail }}>
        <QueryClientProvider client={queryClient}>
          <DraftRoAInterface />
        </QueryClientProvider>
      </BreadcrumbContext.Provider>,
      { wrapper: DataRouter },
    );
    const labels = () =>
      (setTrail.mock.calls.at(-1)?.[0] as Array<{ label: string }>).map((c) => c.label);

    await screen.findByRole('button', { name: /Begin RoA draft/i });
    expect(labels()).toEqual(['Draft RoA']);

    fireEvent.click(screen.getByRole('button', { name: /Begin RoA draft/i }));
    expect(await screen.findByText('client-step')).toBeTruthy();
    await waitFor(() => expect(labels()).toEqual(['Draft RoA', 'Client']));
  });
});
