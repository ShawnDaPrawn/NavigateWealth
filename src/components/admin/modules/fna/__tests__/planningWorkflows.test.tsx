import { describe, expect, it, vi } from 'vitest';
import {
  renderWithQueryClient,
  renderInRouter as render,
  screen,
  fireEvent,
  waitFor,
} from '@/test/utils';
import { DataRouter } from '@/test/DataRouter';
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
import { formatCurrency } from '@/utils/currencyFormatter';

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
/** From the adjustments to the calculation and back: what was typed must still stand. */
async function lookBack() {
  await click(/^Back/);
  await click(/Next: Adjustments/);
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

/** Replaces the calculated life cover by a figure of the adviser's own. */
async function overrideLifeCover() {
  fireEvent.click(screen.getAllByRole('button', { name: 'Override' })[0]);
  edit(screen.getByLabelText(/Reason/), 'Premium exceeds the budget');
  fireEvent.keyDown(screen.getByLabelText(/Classification/), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: 'Affordability Constraint' }));
  await click(/Save Override/);
}

/** jsdom has no layout, and the list of classifications scrolls to its first item. */
function withoutScrolling() {
  const { scrollIntoView } = Element.prototype;
  Element.prototype.scrollIntoView = vi.fn();
  return () => {
    Element.prototype.scrollIntoView = scrollIntoView;
  };
}

describe('financial planning, from intake to published results', () => {
  it('records the reviewed cover and distinguishes the adviser override in the PDF', async ({
    onTestFinished,
  }) => {
    onTestFinished(withoutScrolling());
    const props = wizard();
    const view = renderWithQueryClient(
      <RiskPlanningFNAWizard {...props} startAtStep={2} intakePrefill={intake} />,
      { wrapper: DataRouter },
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
    await overrideLifeCover();
    await lookBack();
    await click(/Reset/);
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
          publishedBy: '99999999-8888-4777-8666-555555555555',
          publishedByName: 'Kay',
          publishedAt: metadata.updatedAt,
        }}
      />,
    );
    expect(screen.getByText(/^Published on .* by Kay$/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('99999999-8888');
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
    // Under the summary the assumptions ran past the end of the sheet, behind the next one.
    const sheets = [...document.querySelectorAll('.pdf-page')].map((sheet) => sheet.textContent);
    expect(sheets[0]).toContain('Executive Summary');
    expect(sheets[0]).not.toContain('Key Assumptions');
    expect(sheets[1]).toContain('Key Assumptions Used in Analysis');
  });

  it('records beside an override what was calculated from the final answers', async ({
    onTestFinished,
  }) => {
    onTestFinished(withoutScrolling());
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const props = wizard();
    renderWithQueryClient(
      <RiskPlanningFNAWizard {...props} startAtStep={2} intakePrefill={intake} />,
      { wrapper: DataRouter },
    );
    await click(/Next: Adjustments/);
    await overrideLifeCover();
    await click(/^Back/);
    await click(/^Back/);
    edit(screen.getByLabelText(/outstanding debts/i), '2500000');
    await click(/Run calculation/);
    await click(/Next: Adjustments/);
    await publish(props, 'cover');
    const record = endpoints.risk.create.mock.lastCall?.[1];
    expect(record.inputData.totalOutstandingDebts).toBe(2500000);
    expect(record.adjustments.life.reason).toBe('Premium exceeds the budget');
    expect(record.adjustments.life.originalValue).toBe(record.calculations.life.netShortfall);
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
      { wrapper: DataRouter },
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
        intakePrefill={{
          currentAge: 48,
          yearsWithoutCoverAfter35: 8,
          childrenCount: 2,
          existingPlanType: 'Classic Core',
          existingDependents: 1,
        }}
      />,
    );
    await click(/Run calculation/);
    expect(await screen.findByText('Late Joiner Penalty')).toBeTruthy();
    // Both figures count the client: two are on the plan today, three should be.
    expect(screen.getByText('Members Now').nextElementSibling?.textContent).toBe('2');
    expect(
      screen.getByText('"Family composition indicates 3 members to be covered."'),
    ).toBeTruthy();
    await click(/Next: Adjustments/);
    const note = 'Review family benefits after school enrolment';
    edit(screen.getByPlaceholderText(/Explain any adjustments/), note);
    await lookBack();
    expect(screen.getByDisplayValue(note)).toBeTruthy();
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
    // There is a plan; only its hospital tariff was not filled in.
    expect(screen.getByText('Not given')).toBeTruthy();
    expect(screen.getByText('Optional')).toBeTruthy();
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
    const age = () => screen.getByLabelText<HTMLInputElement>('Target Retirement Age');
    edit(age(), '61');
    await lookBack();
    await click(/Additional Parameters/);
    expect(age().value).toBe('61');
    // An age before today's cannot be worked with: going back keeps the last good one.
    edit(age(), '30');
    await click(/^Back/);
    expect(screen.getByText('At age 61')).toBeTruthy();
    await click(/Next: Adjustments/);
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

  it('works retirement out at the age typed last, and names that age beside the figures', async () => {
    const inputs = {
      currentAge: 40,
      retirementAge: 65,
      currentMonthlyIncome: 40000,
      currentMonthlyContribution: 0,
      currentRetirementSavings: 0,
    };
    render(<RetirementFNAWizard {...wizard()} intakePrefill={inputs} />);
    await click(/Run calculation/);
    await click(/Next: Adjustments/);
    await click(/Additional Parameters/);
    edit(screen.getByLabelText('Target Retirement Age'), '61');
    await click(/Next: Review & publish/);
    await click(/Back/);
    await click(/Back/);
    expect(screen.getByText('At age 61')).toBeTruthy();

    await click(/Back/);
    edit(screen.getByLabelText(/Intended Retirement Age/), '63');
    await click(/Run calculation/);
    expect(screen.getByText('At age 63')).toBeTruthy();
    const { requiredCapital } = calculateRetirementFNA({ ...inputs, retirementAge: 63 });
    expect(screen.getAllByText(formatCurrency(requiredCapital)).length).toBeGreaterThan(0);
  });

  it('uses the adjusted salary for tax and records only the chosen recommendations as accepted', async () => {
    const props = wizard();
    const view = render(
      <TaxPlanningFNAWizard {...props} intakePrefill={{ age: 45, employmentIncome: 500000 }} />,
    );
    await click(/Run calculation/);
    expect(screen.getByText('Tax Calculation Sequence')).toBeTruthy();
    await click(/Next: Adjustments/);
    edit(screen.getByLabelText('Employment Income'), '630000');
    await click(/Next: Review & publish/);
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    edit(screen.getByRole('textbox'), 'Confirm contribution limits');
    await click(/Publish FNA/);
    await waitFor(() => expect(props.onFNAComplete).toHaveBeenCalledWith('tax'));
    const [client, record] = endpoints.tax.saveSession.mock.calls[0];
    expect(client).toBe('c1');
    expect(record).toMatchObject({
      status: 'published',
      inputs: { employmentIncome: 630000 },
      finalResults: { grossIncome: 630000 },
    });
    expect(
      record.recommendations
        .map((r: { status: string }) => r.status)
        .filter((s: string) => s === 'accepted'),
    ).toHaveLength(1);
    expect(record.adjustments).toHaveLength(1);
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
    inputs.willInfo.guardianNominated = 'yes';
    inputs.dependants = [{ name: 'Child', age: 9, relationship: 'child', specialNeeds: false }];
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
    const words = document.body.textContent;
    expect(words).toContain('2 Critical Risks Identified');
    expect(words).toContain('Address 2 critical estate planning risks urgently');
    expect(words).toContain('Net Estate for Heirs-R55,000');
    expect(words).toContain('Capital Management: None');
    expect(screen.getByText('Liquidity Status').nextElementSibling?.textContent).toBe(
      'Severe risk',
    );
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
          // The database gives a stored object back in its own order of fields.
          realReturnsByProfile: {
            growth: 0.065,
            balanced: 0.05,
            moderate: 0.035,
            aggressive: 0.08,
            conservative: 0.02,
          },
        },
        goalResults: [],
        recommendations: [],
      },
    };
    render(<InvestmentINAResultsView session={session} onDownloadPDF={onDownloadPDF} />);
    expect(screen.getByText('NEEDS ATTENTION')).toBeTruthy();
    expect(screen.getByText(/^-.*50[ ,]000/)).toBeTruthy();
    expect(
      screen
        .getAllByText(/^(conservative|moderate|balanced|growth|aggressive)$/)
        .map((one) => one.textContent),
    ).toEqual(['conservative', 'moderate', 'balanced', 'growth', 'aggressive']);
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(onDownloadPDF).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });
});
