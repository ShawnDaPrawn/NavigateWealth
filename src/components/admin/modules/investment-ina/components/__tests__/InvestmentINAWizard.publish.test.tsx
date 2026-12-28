import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderInRouter as render, screen, waitFor } from '@/test/utils';
import { toast } from 'sonner';
import { InvestmentINAWizard } from '../InvestmentINAWizard';

// Keep the wizard, adjustment rules, publish hook and API adapter together.
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/utils/api', () => ({ api }));
vi.mock('@/utils/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), debug: vi.fn() } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/components/admin/modules/form-prefill/useFormPrefill', () => ({
  useFormPrefill: () => ({ PrefillUI: null, startPrefill: vi.fn() }),
}));

const base = '/ina/investment/client/alice';
const system = {
  portfolioSummary: {
    totalGoals: 1,
    goalsOnTrack: 0,
    totalFundingGap: 1200,
    totalAdditionalMonthlyRequired: 100,
    overallPortfolioHealth: 'critical',
  },
  goalResults: [],
  recommendations: [],
};
const updated = {
  portfolioSummary: {
    totalGoals: 1,
    goalsOnTrack: 1,
    totalFundingGap: 0,
    totalAdditionalMonthlyRequired: 0,
    overallPortfolioHealth: 'excellent',
  },
  goalResults: [],
  recommendations: [],
};

function openIntake() {
  const onClose = vi.fn();
  const onFNAComplete = vi.fn();
  render(
    <InvestmentINAWizard
      open
      clientId="alice"
      onClose={onClose}
      onFNAComplete={onFNAComplete}
      startAtStep={2}
      intakePrefill={{
        currentAge: 35,
        clientRiskProfile: 'balanced',
        totalDiscretionaryCapitalCurrent: 2500,
      }}
    />,
  );
  return { onClose, onFNAComplete };
}

async function click(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }));
}

function edit(label: RegExp, value: string) {
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

beforeEach(() => {
  vi.resetAllMocks();
  api.get.mockResolvedValue({ data: { totalDiscretionaryCapitalCurrent: 2000 } });
  api.post.mockResolvedValueOnce({ data: system });
});

describe('publishing an investment analysis from a reviewed intake', () => {
  it('requires a reason, recalculates with fractional rates and preserves the original assumptions on publish', async () => {
    api.post
      .mockResolvedValueOnce({ data: updated })
      .mockResolvedValueOnce({ data: { id: 'plan-1' } });
    const { onClose, onFNAComplete } = openIntake();
    await click('Next: Adjustments');
    expect(api.get).toHaveBeenCalledWith(base + '/auto-populate');
    expect(api.post).toHaveBeenCalledWith(
      base + '/calculate',
      expect.objectContaining({
        currentAge: 35,
        totalDiscretionaryCapitalCurrent: 2500,
      }),
    );

    edit(/Long-term inflation/, '4.5');
    edit(/Real return after fees and inflation — Balanced/, '5.5');
    edit(/Reason for adjustment/, 'short');
    await click('Next: Review & publish');
    expect(screen.getByText(/Give a reason of at least 10 characters/)).toBeTruthy();
    expect(api.post).toHaveBeenCalledTimes(1);

    edit(/Reason for adjustment/, '  Updated client mandate  ');
    await click('Next: Review & publish');
    expect(await screen.findByText('Excellent')).toBeTruthy();
    const overrides = {
      longTermInflationRate: 0.045,
      expectedRealReturns: expect.objectContaining({ balanced: 0.055, conservative: 0.02 }),
    };
    expect(api.post).toHaveBeenLastCalledWith(
      base + '/calculate',
      expect.objectContaining(overrides),
    );
    expect(screen.getByText(/The client does not see these notes/)).toBeTruthy();
    edit(/Adviser notes/, '  Discussed with client  ');
    await click('Publish FNA');
    await waitFor(() => expect(onFNAComplete).toHaveBeenCalledWith('plan-1'));
    expect(onClose).toHaveBeenCalledOnce();
    expect(api.post).toHaveBeenLastCalledWith(base + '/save', {
      inputs: expect.objectContaining({
        ...overrides,
        adviserNotes: 'Discussed with client',
        adviserAdjustments: {
          reason: 'Updated client mandate',
          overrides,
          systemValues: {
            clientRiskProfile: 'balanced',
            longTermInflationRate: 0.06,
            expectedRealReturns: expect.objectContaining({ balanced: 0.05 }),
          },
        },
      }),
      results: updated,
      status: 'published',
    });
  });

  it('keeps the original calculation after a reset and allows a failed publish to be retried', async () => {
    api.post
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ data: { id: 'retry' } });
    const { onClose, onFNAComplete } = openIntake();
    await click('Next: Adjustments');
    edit(/Long-term inflation/, '7');
    await click('Reset Long-term inflation to the system value');
    await click('Next: Review & publish');
    expect(await screen.findByText('No overrides were applied.')).toBeTruthy();
    expect(api.post).toHaveBeenCalledOnce();

    edit(/Adviser notes/, 'Follow up in June');
    await click('Publish FNA');
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Failed to publish')),
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(onFNAComplete).not.toHaveBeenCalled();
    await click('Publish FNA');
    await waitFor(() => expect(onFNAComplete).toHaveBeenCalledWith('retry'));
    expect(onClose).toHaveBeenCalledOnce();
    expect(api.post).toHaveBeenCalledTimes(3);
    expect(api.post.mock.calls[2]).toEqual(api.post.mock.calls[1]);
    expect(api.post).toHaveBeenLastCalledWith(base + '/save', {
      inputs: expect.objectContaining({
        adviserNotes: 'Follow up in June',
        adviserAdjustments: undefined,
      }),
      results: system,
      status: 'published',
    });
  });

  it('keeps what an adviser typed in the last two steps while they look back', async () => {
    api.post.mockResolvedValue({ data: updated });
    openIntake();
    const value = (label: RegExp) =>
      screen.getByLabelText<HTMLInputElement>(label, { selector: 'input, textarea' }).value;
    await click('Next: Adjustments');
    edit(/Long-term inflation/, '4.5');
    edit(/Reason for adjustment/, 'short');
    await click('Back');
    await click('Next: Adjustments');
    expect(value(/Long-term inflation/)).toBe('4.5');
    expect(value(/Reason for adjustment/)).toBe('short');

    edit(/Reason for adjustment/, 'Updated client mandate');
    await click('Next: Review & publish');
    expect(await screen.findByText('Excellent')).toBeTruthy();
    edit(/Adviser notes/, 'Discussed with client');
    await click('Back');
    await click('Next: Review & publish');
    expect(await screen.findByText('Excellent')).toBeTruthy();
    expect(value(/Adviser notes/)).toBe('Discussed with client');
  });

  it('stays on the adjustment step if recalculation fails, without offering stale results for publication', async () => {
    api.post.mockRejectedValueOnce(new Error('calculation unavailable'));
    openIntake();
    await click('Next: Adjustments');
    edit(/Long-term inflation/, '5');
    edit(/Reason for adjustment/, 'Revised mandate');
    await click('Next: Review & publish');
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('calculation unavailable')),
    );
    expect(screen.getByDisplayValue('Revised mandate')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Publish FNA' })).toBeNull();
    expect(api.post).toHaveBeenCalledTimes(2);
  });
});
