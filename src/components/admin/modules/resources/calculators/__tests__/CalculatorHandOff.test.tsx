/**
 * One calculator's answer opening as the input of the next: what is offered,
 * what arrives, and the way back with the first calculator as it was left.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { livingAnnuityCalculator } from '@/shared/calculators/retirement/livingAnnuity';
import { retirementLumpSumCalculator } from '@/shared/calculators/retirement/retirementLumpSum';
import { inflationCalculator } from '@/shared/calculators/utilities/inflation';
import type { CalculatorDefinition, CalculatorValues } from '@/shared/calculators/types';

const { api } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn(), put: vi.fn() },
}));
vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/components/admin/modules/personnel', () => ({
  useCurrentUserPermissions: () => ({ isSuperAdmin: false }),
}));
vi.mock('@/components/shared/ClientPicker', () => ({
  ClientPicker: ({
    selectedClient,
    onSelect,
  }: {
    selectedClient: { firstName: string } | null;
    onSelect: (client: unknown) => void;
  }) =>
    selectedClient ? (
      <div>Picked {selectedClient.firstName}</div>
    ) : (
      <button
        type="button"
        onClick={() =>
          onSelect({ id: 'client-1', firstName: 'Thandi', lastName: 'Mokoena', email: 't@x.co' })
        }
      >
        Pick client
      </button>
    ),
}));

import { CalculatorsManager } from '../CalculatorsManager';
import { CalculatorWorkspace } from '../framework/CalculatorWorkspace';
import { enterExample } from './enterExample';

type Erased = CalculatorDefinition<CalculatorValues>;
const lumpSum = retirementLumpSumCalculator as unknown as Erased;
const livingAnnuity = livingAnnuityCalculator as unknown as Erased;
const inflation = inflationCalculator as unknown as Erased;

function wrap(ui: React.ReactElement, at = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[at]}>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ scenarios: [] });
});

describe('the hand-offs a calculator offers', () => {
  it('offers each next step with what it would carry, for the person on screen', () => {
    const onHandOff = vi.fn();
    wrap(<CalculatorWorkspace calculator={lumpSum} onBack={vi.fn()} onHandOff={onHandOff} />);
    // Nothing follows from an empty screen.
    expect(screen.queryByRole('heading', { name: 'Take this further' })).toBeNull();
    enterExample(lumpSum);
    fireEvent.click(screen.getByRole('button', { name: 'New person' }));
    fireEvent.change(screen.getByLabelText('Name on the report'), {
      target: { value: 'Pieter Botha' },
    });
    expect(screen.getByRole('heading', { name: 'Take this further' })).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Draw an income from what is left after the lump sum' }),
    );
    expect(onHandOff).toHaveBeenCalledWith(
      'living-annuity',
      { capital: 4_000_000 },
      { values: lumpSum.defaults, subject: { kind: 'new', name: 'Pieter Botha' } },
    );
  });

  it('lets a long step wrap inside the card on a phone', () => {
    wrap(<CalculatorWorkspace calculator={lumpSum} onBack={vi.fn()} onHandOff={vi.fn()} />);
    enterExample(lumpSum);
    const step = screen.getByRole('button', {
      name: 'Draw an income from what is left after the lump sum',
    });
    // A button is one line by default, and this sentence is wider than a 360px card.
    expect(step.className).toContain('whitespace-normal');
    expect(step.className).toContain('max-w-full');
  });

  it('offers nothing while the inputs cannot be calculated, or where nothing follows', () => {
    const { unmount } = wrap(
      <CalculatorWorkspace calculator={lumpSum} onBack={vi.fn()} onHandOff={vi.fn()} />,
    );
    enterExample(lumpSum);
    expect(screen.getByRole('heading', { name: 'Take this further' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Value of the fund at retirement'), {
      target: { value: '0' },
    });
    expect(screen.queryByRole('heading', { name: 'Take this further' })).toBeNull();
    unmount();
    wrap(<CalculatorWorkspace calculator={inflation} onBack={vi.fn()} onHandOff={vi.fn()} />);
    enterExample(inflation);
    expect(screen.getByText('How this is worked out')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Take this further' })).toBeNull();
  });
});

describe('a calculator opened from another', () => {
  it('starts from what was brought, says what that was, and keeps the person', () => {
    wrap(
      <CalculatorWorkspace
        calculator={livingAnnuity}
        onBack={vi.fn()}
        backTo="Retirement lump sum"
        carried={{
          values: { capital: 4_000_000, notAField: 1 },
          subject: { kind: 'new', name: 'Pieter Botha' },
          fromTitle: 'Retirement lump sum',
        }}
      />,
    );
    expect(screen.getByLabelText('Capital in the living annuity')).toHaveProperty(
      'value',
      '4,000,000',
    );
    // Everything else about the person is still to be entered, and the answer waits for it.
    expect(screen.getByLabelText('Age now')).toHaveProperty('value', '');
    expect(screen.getByText('Still to enter')).toBeTruthy();
    expect(screen.getByText('Age now, Drawdown rate in the first year.')).toBeTruthy();
    // The assumptions are the house's, not the person's.
    expect(screen.getByLabelText('Inflation')).toHaveProperty('value', '5');
    const notice = screen.getByText('Brought from Retirement lump sum:').closest('div');
    expect(notice?.parentElement?.textContent).toContain(
      'Capital in the living annuity. Enter the rest below.',
    );
    expect(screen.getByLabelText('Name on the report')).toHaveProperty('value', 'Pieter Botha');
    expect(screen.getByRole('button', { name: 'Back to Retirement lump sum' })).toBeTruthy();

    // Reset empties the screen and drops the notice.
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByText('Brought from Retirement lump sum:')).toBeNull();
    expect(screen.getByLabelText('Capital in the living annuity')).toHaveProperty('value', '');
  });
});

describe('from one calculator to the next and back', () => {
  it('opens the next calculator with the figure, and returns to the first as it was left', () => {
    wrap(<CalculatorsManager />, '/?calculator=retirement-lump-sum');
    enterExample(lumpSum);
    fireEvent.change(screen.getByLabelText('Value of the fund at retirement'), {
      target: { value: '8000000' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Draw an income from what is left after the lump sum' }),
    );

    expect(screen.getByRole('heading', { name: 'Living annuity drawdown' })).toBeTruthy();
    // 8,000,000 less the 2,000,000 lump sum.
    expect(screen.getByLabelText('Capital in the living annuity')).toHaveProperty(
      'value',
      '6,000,000',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Back to Retirement lump sum' }));
    expect(screen.getByRole('heading', { name: 'Retirement lump sum' })).toBeTruthy();
    expect(screen.getByLabelText('Value of the fund at retirement')).toHaveProperty(
      'value',
      '8,000,000',
    );
    // Back in the first calculator, the link leads to the catalogue again and nothing is announced as brought.
    expect(screen.getByRole('button', { name: 'Back to Calculators' })).toBeTruthy();
    expect(screen.queryByText(/^Brought from/)).toBeNull();
  });

  it("opens a calculator from the catalogue with nobody's figures on it", () => {
    wrap(<CalculatorsManager />, '/?calculator=living-annuity');
    expect(screen.getByLabelText('Capital in the living annuity')).toHaveProperty('value', '');
    expect(screen.getByLabelText('Age now')).toHaveProperty('value', '');
    expect(screen.getByText('No figures yet')).toBeTruthy();
    expect(screen.queryByText(/^Brought from/)).toBeNull();
  });
});
