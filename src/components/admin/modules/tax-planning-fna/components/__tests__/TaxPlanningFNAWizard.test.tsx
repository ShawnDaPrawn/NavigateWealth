/**
 * The Tax wizard's adjusted scenario.
 *
 * The API and the review prefill are mocked so no HTTP calls run; the tax
 * calculation itself is real.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@/test/utils';

const { saveSessionMock } = vi.hoisted(() => ({ saveSessionMock: vi.fn() }));

vi.mock('@/components/admin/modules/tax-planning-fna/api', () => ({
  TaxPlanningFnaAPI: { saveSession: saveSessionMock },
}));
vi.mock('@/components/admin/modules/form-prefill/useFormPrefill', () => ({
  useFormPrefill: () => ({ PrefillUI: null, startPrefill: vi.fn() }),
}));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

import { TaxPlanningFNAWizard } from '../TaxPlanningFNAWizard';
import type { TaxPlanningInputs } from '../../types';

const inputs: TaxPlanningInputs = {
  age: 45,
  maritalStatus: 'single',
  taxResidency: 'resident',
  numberOfDependants: 0,
  employmentIncome: 600_000,
  variableIncome: 0,
  businessIncome: 0,
  rentalIncome: 0,
  interestIncome: 0,
  dividendIncome: 0,
  foreignIncome: 0,
  capitalGainsRealised: 0,
  raContributions: 0,
  tfsaContributionsLifetime: 0,
  medicalSchemeMembers: 1,
};

const button = (name: RegExp) => screen.getByRole('button', { name });
const raField = () => screen.getByLabelText('RA Contributions') as HTMLInputElement;

beforeEach(() => {
  vi.clearAllMocks();
  saveSessionMock.mockResolvedValue({ id: 'tax-1' });
});

describe('TaxPlanningFNAWizard', () => {
  it('keeps the adjusted scenario when the adviser goes back from Step 4', async () => {
    render(
      <TaxPlanningFNAWizard
        open
        onClose={vi.fn()}
        clientId="c-1"
        startAtStep={2}
        intakePrefill={{ ...inputs }}
      />,
    );
    fireEvent.click(button(/Next: Adjustments/));
    fireEvent.change(raField(), { target: { value: '60000' } });
    fireEvent.click(button(/Next: Review/));
    await screen.findByText(/Includes 1 manual adjustment/);

    // Back to Step 3, on to Step 2, and forward again.
    fireEvent.click(button(/^Back/));
    fireEvent.click(button(/^Back/));
    fireEvent.click(button(/Next: Adjustments/));
    expect(raField().value.replace(/\D/g, '')).toBe('60000');
    fireEvent.click(button(/Next: Review/));
    fireEvent.click(button(/Publish/));

    await waitFor(() => expect(saveSessionMock).toHaveBeenCalledTimes(1));
    const [, saved] = saveSessionMock.mock.calls[0];
    expect(saved.inputs.raContributions).toBe(60_000);
    expect(saved.finalResults.actualRADeduction).toBe(60_000);
    expect(saved.adjustments).toHaveLength(1);
  });
});
