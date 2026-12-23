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
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

vi.mock('../roa-steps/RoAStepClient', () => ({
  RoAStepClient: ({ onUpdate }: { onUpdate: (updates: Partial<RoADraft>) => void }) => (
    <div>
      <span>client-step</span>
      <button onClick={() => onUpdate({ clientId: 'test-id', clientData: undefined })}>
        Select existing
      </button>
      <button
        onClick={() =>
          onUpdate({
            clientData: {
              firstName: 'Only',
              lastName: '',
              email: '',
              mobile: '',
              idOrDob: '',
              advisorId: '',
            },
          })
        }
      >
        Partial profile
      </button>
    </div>
  ),
}));
vi.mock('../roa-steps/RoAStepModules', () => ({
  RoAStepModules: () => <div>modules-step</div>,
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

it('waits for a durable client choice before showing modules and keeps the choice on a failed save', async () => {
  const chosen = { ...serverDraft, clientId: 'test-id' };
  let finish = (draft: RoADraft) => {
    void draft;
  };
  mockedSaveDraft
    .mockResolvedValueOnce(serverDraft)
    .mockRejectedValueOnce(new Error('Try again'))
    .mockImplementationOnce(
      () =>
        new Promise<RoADraft>((resolve) => {
          finish = resolve;
        }),
    );
  renderInterface();
  fireEvent.click(await screen.findByRole('button', { name: /Begin RoA draft/i }));
  fireEvent.click(await screen.findByText('Partial profile'));
  const next = screen.getByRole('button', { name: 'Continue to modules' }) as HTMLButtonElement;
  expect(next.disabled).toBe(true);
  fireEvent.click(screen.getByText('Select existing'));
  fireEvent.click(next);
  await waitFor(() => expect(next.disabled).toBe(false));
  expect(screen.queryByText('modules-step')).toBeNull();
  fireEvent.click(next);
  expect(next.disabled).toBe(true);
  expect(screen.queryByText('modules-step')).toBeNull();
  finish(chosen);
  expect(await screen.findByText('modules-step')).toBeTruthy();
});
