/**
 * The Tax wizard's adjusted scenario, and the tax year on the saved plan.
 *
 * The API and the review prefill are mocked so no HTTP calls run; the tax
 * calculation itself is real.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderInRouter as render, screen, waitFor } from '@/test/utils';
import { TAX_YEAR } from '@/shared/tax/taxYear';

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
import { TaxPlanningResultsView } from '../TaxPlanningResultsView';
import { TaxPlanningCalculationService } from '../../services/taxPlanningCalculationService';
import type { FinalTaxPlan, TaxPlanningInputs } from '../../types';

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

/** Opens the last step. These figures give more than one recommendation. */
function openReview() {
  render(
    <TaxPlanningFNAWizard
      open
      onClose={vi.fn()}
      clientId="c-1"
      startAtStep={2}
      intakePrefill={{ ...inputs, interestIncome: 90_000 }}
    />,
  );
  fireEvent.click(button(/Next: Adjustments/));
  fireEvent.click(button(/Next: Review/));
}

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
    expect(screen.getByText('Audit Trail (1 change)')).toBeTruthy();
    expect(
      screen.getByText('RA Contributions', { selector: 'b' }).parentElement?.textContent,
    ).toMatch(/^Changed RA Contributions from R[\d,]+ to R60,000$/);
    fireEvent.click(button(/Next: Review/));
    await screen.findByText(/Includes 1 manual adjustment/);

    // Back to Step 3, on to Step 2, and forward again.
    fireEvent.click(button(/^Back/));
    fireEvent.click(button(/^Back/));
    fireEvent.click(button(/Next: Adjustments/));
    expect(raField().value.replace(/\D/g, '')).toBe('60000');
    fireEvent.click(button(/Next: Review/));
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    fireEvent.click(button(/Publish/));

    await waitFor(() => expect(saveSessionMock).toHaveBeenCalledTimes(1));
    const [, saved] = saveSessionMock.mock.calls[0];
    expect(saved.inputs.raContributions).toBe(60_000);
    expect(saved.finalResults.actualRADeduction).toBe(60_000);
    expect(saved.adjustments).toHaveLength(1);
  });

  it('keeps the chosen recommendations and the notes while the adviser looks back', async () => {
    openReview();
    fireEvent.click(screen.getAllByRole('checkbox')[1]);
    fireEvent.change(screen.getByLabelText('Adviser Notes'), { target: { value: 'Ask for IT3b' } });
    fireEvent.click(button(/^Back/));
    fireEvent.click(button(/Next: Review/));

    const ticks = screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-checked'));
    expect(ticks.filter((tick) => tick === 'true')).toHaveLength(1);
    expect(ticks[1]).toBe('true');
    expect(screen.getByLabelText<HTMLTextAreaElement>('Adviser Notes').value).toBe('Ask for IT3b');
  });

  it('asks before it publishes a report without any recommendation', async () => {
    openReview();
    fireEvent.click(button(/Publish FNA/));
    await screen.findByText('Publish without recommendations?');
    fireEvent.click(button(/Go back/));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(saveSessionMock).not.toHaveBeenCalled();

    fireEvent.click(button(/Publish FNA/));
    await screen.findByText('Publish without recommendations?');
    fireEvent.click(button(/Publish without them/));
    await waitFor(() => expect(saveSessionMock).toHaveBeenCalledTimes(1));
    const { recommendations } = saveSessionMock.mock.calls[0][1];
    expect(recommendations.map((rec: { status: string }) => rec.status)).toEqual(
      recommendations.map(() => 'rejected'),
    );
  });
});

describe('a saved plan', () => {
  const plan = (generatedAt: string, taxYear?: string): FinalTaxPlan => ({
    inputs,
    adjustments: [],
    finalResults: { ...TaxPlanningCalculationService.calculate(inputs), taxYear },
    recommendations: [],
    adviserNotes: '',
    generatedAt,
  });

  // The year of assessment runs from 1 March to the end of February.
  it.each([
    ['2027-01-15T08:00:00Z', '2026/2027'],
    ['2027-02-28T08:00:00Z', '2026/2027'],
    ['2027-03-01T08:00:00Z', '2027/2028'],
  ])('works it out from the date %s on a plan that does not say', (generatedAt, year) => {
    render(<TaxPlanningResultsView plan={plan(generatedAt)} />);
    expect(screen.getByText(`${year} Tax Year`)).toBeTruthy();
  });

  it('names the year whose tables the plan was worked out with', () => {
    expect(TaxPlanningCalculationService.calculate(inputs).taxYear).toBe(TAX_YEAR.label);
    render(<TaxPlanningResultsView plan={plan('2027-03-05T08:00:00Z', '2026/27')} />);
    expect(screen.getByText('2026/2027 Tax Year')).toBeTruthy();
  });

  it('names what the adviser changed, and counts members instead of pricing them', () => {
    const change = { reason: 'Manual override', timestamp: new Date() };
    const adjustments: FinalTaxPlan['adjustments'] = [
      { ...change, id: 'a', field: 'raContributions', originalValue: 24000, newValue: 60000 },
      { ...change, id: 'b', field: 'medicalSchemeMembers', originalValue: 1, newValue: 3 },
    ];
    render(<TaxPlanningResultsView plan={{ ...plan('2026-12-28T08:00:00Z'), adjustments }} />);
    const row = (label: string) => screen.getByText(label).parentElement?.textContent;
    expect(row('RA Contributions')).toBe('RA ContributionsR24,000 → R60,000');
    expect(row('Medical Members')).toBe('Medical Members1 → 3');
  });
});
