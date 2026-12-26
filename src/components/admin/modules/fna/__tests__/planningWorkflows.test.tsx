import { describe, expect, it, vi } from 'vitest';
import { renderWithQueryClient, render, screen, fireEvent, waitFor } from '@/test/utils';
import { RiskPlanningFNAWizard } from '../../risk-planning-fna/components/RiskPlanningFNAWizard';
import { RiskPlanningFNAResultsView } from '../../risk-planning-fna/components/RiskPlanningFNAResultsView';
import { RiskPlanningFNAPdfExport } from '../../risk-planning-fna/components/RiskPlanningFNAPdfExport';
import { RetirementFNAWizard } from '../../retirement-fna/components/RetirementFNAWizard';
import { RetirementFNAResultsView } from '../../retirement-fna/components/RetirementFNAResultsView';
import { calculateRetirementFNA } from '../../retirement-fna/utils/calculation-engine';
import { MedicalFNAWizard } from '../../medical-fna/components/MedicalFNAWizard';
import { MedicalFNAResultsView } from '../../medical-fna/components/MedicalFNAResultsView';
import { TaxPlanningFNAWizard } from '../../tax-planning-fna/components/TaxPlanningFNAWizard';
import { TaxPlanningResultsView } from '../../tax-planning-fna/components/TaxPlanningResultsView';
import { EstatePlanningResultsView } from '../../estate-planning-fna/components/EstatePlanningResultsView';
import { buildDefaultEstateInputs } from '../../estate-planning-fna/components/estateWizardInputs';
import { EstatePlanningCalculationService } from '../../estate-planning-fna/utils';
import { DEFAULT_ECONOMIC_ASSUMPTIONS } from '../../investment-ina/constants';
import { InvestmentINAResultsView } from '../../investment-ina/components/InvestmentINAResultsView';
import type { InvestmentINASession } from '../../investment-ina/types';

const endpoints = vi.hoisted(() => {
  const create = (id: string) => vi.fn().mockResolvedValue({ id });
  return {
    medical: {
      createMedicalFNA: create('medical'),
      updateMedicalFNAInputs: vi.fn(),
      updateMedicalFNAResults: vi.fn(),
      publishMedicalFNA: vi.fn(),
    },
    retirement: {
      create: create('pension'),
      updateInputs: vi.fn(),
      calculate: vi.fn(),
      publish: vi.fn(),
    },
    tax: { saveSession: create('tax') },
    risk: { create: create('cover'), publish: vi.fn() },
  };
});
vi.mock('../../medical-fna/api', () => ({ MedicalFNAApiService: endpoints.medical }));
vi.mock('../../retirement-fna/api', () => ({ RetirementFnaAPI: endpoints.retirement }));
vi.mock('../../tax-planning-fna/api', () => ({ TaxPlanningFnaAPI: endpoints.tax }));
vi.mock('../../risk-planning-fna/api', () => ({ RiskPlanningFnaAPI: endpoints.risk }));
vi.mock('../../form-prefill/useFormPrefill', () => ({
  useFormPrefill: () => ({ PrefillUI: null, startPrefill: vi.fn(), refreshFromPolicies: vi.fn() }),
}));

const metadata = {
  clientId: 'c1',
  version: 2,
  createdAt: '2026-01-02',
  updatedAt: '2026-01-04',
  status: 'published' as const,
};
function wizard() {
  return { open: true, onClose: vi.fn(), clientId: 'c1', onFNAComplete: vi.fn() };
}
async function click(name: RegExp) {
  fireEvent.click(await screen.findByRole('button', { name }));
}
async function publish(props: ReturnType<typeof wizard>, id: string) {
  await click(/Next: Review & publish/);
  await click(/Publish FNA/);
  await waitFor(() => expect(props.onFNAComplete).toHaveBeenCalledWith(id));
  expect(props.onClose).toHaveBeenCalledOnce();
}
function edit(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

describe('financial planning, from intake to published results', () => {
  it('records the reviewed cover and distinguishes the adviser override in the PDF', async () => {
    const props = wizard();
    const empty = { personal: 0, group: 0 };
    const intake = {
      grossMonthlyIncome: 80000,
      grossAnnualIncome: 960000,
      netMonthlyIncome: 55000,
      netAnnualIncome: 660000,
      incomeEscalationAssumption: 6,
      currentAge: 35,
      retirementAge: 65,
      employmentType: 'employed',
      dependants: [],
      totalOutstandingDebts: 1500000,
      totalCurrentAssets: 3000000,
      totalEstateValue: 1500000,
      combinedHouseholdIncome: 80000,
      clientIncomePercentage: 100,
      totalHouseholdMonthlyExpenditure: 45000,
      existingCover: {
        life: { personal: 75000, group: 25000 },
        disability: empty,
        severeIllness: empty,
        incomeProtection: { temporary: empty, permanent: empty },
      },
      incomeProtectionSettings: {
        temporary: { benefitPeriod: '12-months' },
        permanent: { escalation: 'cpi-linked' },
      },
    };
    const view = renderWithQueryClient(
      <RiskPlanningFNAWizard {...props} startAtStep={2} intakePrefill={intake} />,
    );
    for (const label of [
      '1. Immediate Capital',
      'Lump Sum Disability Cover',
      'Severe Illness Cover',
      'Income Protection',
    ]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    await click(/Next: Adjustments/);
    expect(screen.getAllByRole('button', { name: 'Override' })).toHaveLength(5);
    await publish(props, 'cover');
    const [client, record] = endpoints.risk.create.mock.calls[0];
    expect(client).toBe('c1');
    expect(record.finalNeeds).toHaveLength(5);
    expect(record.finalNeeds).toContainEqual(
      expect.objectContaining({
        riskType: 'life',
        existingCoverTotal: 100000,
        finalRecommendedCover: record.calculations.life.netShortfall,
      }),
    );
    expect(endpoints.risk.publish).toHaveBeenCalledWith('cover');
    view.unmount();
    const read = render(
      <RiskPlanningFNAResultsView
        fna={{
          ...metadata,
          ...record,
          id: 'cover',
          publishedBy: 'Kay',
          publishedAt: metadata.updatedAt,
        }}
      />,
    );
    expect(screen.getByText(/by Kay/)).toBeTruthy();
    expect(screen.getAllByText('Life Cover (Death)').length).toBeGreaterThan(0);
    expect(screen.queryByText('Overridden')).toBeNull();
    read.unmount();
    render(
      <RiskPlanningFNAPdfExport
        calculations={record.calculations}
        clientName="Sam Example"
        adjustments={{
          life: {
            originalValue: record.calculations.life.netShortfall,
            overrideValue: 230000,
            classification: 'Affordability Constraint',
            reason: 'Premium exceeds monthly budget',
            overriddenAt: metadata.updatedAt,
            overriddenBy: 'Kay',
          },
        }}
      />,
    );
    expect(screen.getByText(/Premium exceeds monthly budget/)).toBeTruthy();
    expect(screen.getAllByText(/230[ ,]000/).length).toBeGreaterThan(0);
  });

  it('keeps a new dependant and the derived annual income when switching cover tabs', async ({
    onTestFinished,
  }) => {
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    onTestFinished(() => {
      scroll.mockRestore();
    });
    renderWithQueryClient(
      <RiskPlanningFNAWizard
        {...wizard()}
        intakePrefill={{ currentAge: 38, grossMonthlyIncome: 42000 }}
      />,
    );
    expect((screen.getByLabelText('Current age') as HTMLInputElement).value).toBe('38');
    const select = (name: RegExp) =>
      fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
    select(/Dependants/);
    await click(/Add dependant/);
    expect(screen.getByText('Dependant 1')).toBeTruthy();
    select(/Existing cover/);
    expect(screen.getAllByLabelText(/Personal policies$/)).toHaveLength(3);
    expect(screen.getByRole('button', { name: /Load from policies/ })).toBeTruthy();
    select(/Dependants/);
    expect(screen.getByText('Dependant 1')).toBeTruthy();
    select(/Income & personal/);
    expect(screen.getByText(/504[ ,]000.*a year/)).toBeTruthy();
  });

  it('persists medical inputs and adviser notes with the calculated benefits', async () => {
    const props = wizard();
    const view = render(
      <MedicalFNAWizard
        {...props}
        intakePrefill={{ currentAge: 48, yearsWithoutCoverAfter35: 8, childrenCount: 2 }}
      />,
    );
    await click(/Run calculation/);
    expect(await screen.findByText('Late Joiner Penalty')).toBeTruthy();
    await click(/Next: Adjustments/);
    const note = 'Review family benefits after school enrolment';
    edit(screen.getByPlaceholderText(/Explain any adjustments/), note);
    await publish(props, 'medical');
    const [, inputs] = endpoints.medical.updateMedicalFNAInputs.mock.calls[0];
    const [id, calculations, adjustments] = endpoints.medical.updateMedicalFNAResults.mock.calls[0];
    expect(id).toBe('medical');
    expect(calculations).toMatchObject({ ljpBand: '25%', msaRecommended: false });
    expect(inputs).toMatchObject({ childrenCount: 2, yearsWithoutCoverAfter35: 8, currentAge: 48 });
    expect(adjustments.notes).toBe(note);
    expect(endpoints.medical.publishMedicalFNA).toHaveBeenCalledWith('medical');
    view.unmount();
    render(<MedicalFNAResultsView fna={{ inputs, calculations, adjustments }} />);
    expect(screen.getByText(note)).toBeTruthy();
    expect(screen.getByText('25%')).toBeTruthy();
    expect(screen.getByText('Hospital Cover Analysis')).toBeTruthy();
  });

  it('recalculates retirement assumptions before publication and displays the resulting shortfall', async () => {
    const props = wizard();
    const inputs = {
      currentAge: 40,
      retirementAge: 65,
      currentMonthlyIncome: 40000,
      currentMonthlyContribution: 0,
      currentRetirementSavings: 0,
    };
    const view = render(<RetirementFNAWizard {...props} intakePrefill={inputs} />);
    await click(/Run calculation/);
    expect(await screen.findByText('System Analysis')).toBeTruthy();
    await click(/Next: Adjustments/);
    await click(/Additional Parameters/);
    const target = screen.getByLabelText('Target Retirement Age');
    for (const age of ['35', '40']) {
      edit(target, age);
      expect(screen.getByText(/Retirement age must be after/)).toBeTruthy();
      await click(/Next: Review & publish/);
      expect(screen.queryByRole('button', { name: /Publish FNA/ })).toBeNull();
    }
    edit(target, '61');
    await publish(props, 'pension');
    const [id, adjusted] = endpoints.retirement.updateInputs.mock.calls[0];
    expect(id).toBe('pension');
    expect(adjusted).toMatchObject({
      currentAge: 40,
      retirementAge: 61,
      currentMonthlyIncome: 40000,
    });
    expect(endpoints.retirement.calculate).toHaveBeenCalledWith('pension');
    expect(endpoints.retirement.publish).toHaveBeenCalledWith('pension');
    view.unmount();
    const results = calculateRetirementFNA(inputs, adjusted);
    render(
      <RetirementFNAResultsView
        fna={{ ...metadata, id, inputs, adjustments: adjusted, results }}
      />,
    );
    expect(screen.getByText(/Retirement Shortfall Identified/)).toBeTruthy();
    expect(screen.getByText('21')).toBeTruthy();
  });

  it.each([65, 61])(
    'shows the projection for the displayed age after reviewing retirement at %i',
    async (age) => {
      const inputs = {
        currentAge: 40,
        retirementAge: 65,
        currentMonthlyIncome: 40_000,
        currentGrossMonthlyIncome: 50_000,
        currentMonthlyContribution: 0,
        currentRetirementSavings: 100_000,
      };
      render(<RetirementFNAWizard {...wizard()} intakePrefill={inputs} />);
      await click(/Run calculation/);
      expect(screen.getByText('At age 65')).toBeTruthy();
      expect(screen.getAllByText('R1,083,470.59').length).toBeGreaterThan(0);
      await click(/Next: Adjustments/);
      await click(/Additional Parameters/);
      edit(screen.getByLabelText('Target Retirement Age'), String(age));
      await click(/Next: Review & publish/);
      await click(/^Back$/);
      await click(/^Back$/);
      expect(screen.getByText(`At age ${age}`)).toBeTruthy();
      expect(screen.getByText(/Based on a retirement age/).textContent).toContain(
        `retirement age of ${age}`,
      );
      expect(
        screen.getAllByText(age === 61 ? 'R740,024.99' : 'R1,083,470.59').length,
      ).toBeGreaterThan(0);
    },
  );

  it('requires members for scheme fees from intake and on the adjusted scenario', async () => {
    const intake = {
      age: 67,
      employmentIncome: 600_000,
      medicalSchemeMembers: 0,
      medicalSchemeContributions: 60_000,
    };
    render(<TaxPlanningFNAWizard {...wizard()} startAtStep={2} intakePrefill={intake} />);
    await click(/Run calculation/);
    expect(screen.getByText(/Enter the medical scheme members/)).toBeTruthy();
    edit(screen.getByLabelText('Medical Scheme Members'), '1');
    await click(/Run calculation/);
    await click(/Next: Adjustments/);
    edit(screen.getByLabelText('Medical Members'), '0');
    expect(screen.getByText(/Enter the medical scheme members/)).toBeTruthy();
    await click(/Next: Review & publish/);
    expect(screen.queryByRole('button', { name: /Publish FNA/ })).toBeNull();
    edit(screen.getByLabelText('Medical Scheme Contributions'), '0');
    await click(/Next: Review & publish/);
    expect(screen.getByRole('button', { name: /Publish FNA/ })).toBeTruthy();
  });

  it('uses the adjusted salary for tax and records only the chosen recommendations as accepted', async () => {
    const props = wizard();
    const view = render(
      <TaxPlanningFNAWizard {...props} intakePrefill={{ age: 40, employmentIncome: 500000 }} />,
    );
    await click(/Run calculation/);
    expect(screen.getByText('Tax Calculation Sequence')).toBeTruthy();
    await click(/Next: Adjustments/);
    edit(screen.getByLabelText('Employment Income'), '630000');
    await click(/Next: Review & publish/);
    await click(/^Back$/i);
    expect(screen.getByLabelText(/Reset employmentIncome/)).toBeTruthy();
    await click(/Next: Review & publish/);
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    edit(screen.getByRole('textbox'), 'Confirm contribution limits');
    await click(/Publish FNA/);
    await waitFor(() => expect(props.onFNAComplete).toHaveBeenCalledWith('tax'));
    const [client, record] = endpoints.tax.saveSession.mock.calls[0];
    expect(client).toBe('c1');
    expect(record).toMatchObject({
      status: 'published',
      inputs: { age: 40, employmentIncome: 630000 },
      finalResults: { grossIncome: 630000 },
    });
    expect(
      record.recommendations
        .map((r: { status: string }) => r.status)
        .filter((s: string) => s === 'accepted'),
    ).toHaveLength(1);
    expect(record.adjustments).toHaveLength(1);
    expect(record.adjustments[0]).toMatchObject({
      field: 'employmentIncome',
      originalValue: 500000,
      newValue: 630000,
    });
    view.unmount();
    render(<TaxPlanningResultsView plan={{ ...record, generatedAt: metadata.updatedAt }} />);
    expect(screen.getByText(/Confirm contribution limits/)).toBeTruthy();
    expect(screen.getByText('2026/2027 Tax Year')).toBeTruthy();
  });
});

describe('published analysis views', () => {
  it('shows structural risks from a calculated estate without a will', () => {
    const inputs = buildDefaultEstateInputs();
    inputs.willInfo.hasValidWill = 'no';
    const results = EstatePlanningCalculationService.calculateEstatePlan(inputs);
    render(
      <EstatePlanningResultsView
        fna={{
          ...metadata,
          id: 'estate-1',
          adviserId: 'adviser-1',
          adviserNotes: '',
          inputs,
          results,
        }}
      />,
    );
    expect(screen.getByText(/Structural Risks & Issues/)).toBeTruthy();
    expect(screen.getAllByText(/will/i).length).toBeGreaterThan(0);
  });
  it('shows the investment funding gap and delegates PDF export', () => {
    const onDownloadPDF = vi.fn();
    const portfolioSummary = {
      overallPortfolioHealth: 'needs-attention' as const,
      totalGoals: 2,
      goalsUnderfunded: 1,
      goalsOverfunded: 0,
      goalsOnTrack: 1,
      totalRequiredCapital: 200000,
      totalProjectedCapital: 150000,
      totalFundingGap: 50000,
      totalAdditionalMonthlyRequired: 500,
    };
    const session: InvestmentINASession = {
      ...metadata,
      id: 'investment-1',
      createdBy: 'adviser-1',
      inputs: {
        ...DEFAULT_ECONOMIC_ASSUMPTIONS,
        currentAge: 36,
        dateOfBirth: '1990-01-01',
        householdDependants: 1,
        grossMonthlyIncome: 35000,
        netMonthlyIncome: 24000,
        clientRiskProfile: 'balanced',
        discretionaryInvestments: [],
        totalDiscretionaryCapitalCurrent: 0,
        totalDiscretionaryMonthlyContributions: 0,
        goals: [],
      },
      results: {
        calculatedAt: metadata.updatedAt,
        portfolioSummary,
        economicAssumptions: {
          inflationRate: DEFAULT_ECONOMIC_ASSUMPTIONS.longTermInflationRate,
          realReturnsByProfile: DEFAULT_ECONOMIC_ASSUMPTIONS.expectedRealReturns,
        },
        goalResults: [],
        recommendations: [],
      },
    };
    render(<InvestmentINAResultsView session={session} onDownloadPDF={onDownloadPDF} />);
    expect(screen.getByText('NEEDS ATTENTION')).toBeTruthy();
    expect(screen.getByText(/^-.*50[ ,]000/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(onDownloadPDF).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });
});
