/**
 * Who a calculation is for, a client's saved scenarios and the printed
 * report: the three things every calculator shares.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { bondRepaymentCalculator } from '@/shared/calculators/debt/bondRepayment';
import { debtPayoffCalculator } from '@/shared/calculators/debt/debtPayoff';
import { inflationCalculator } from '@/shared/calculators/utilities/inflation';
import { incomeTaxCalculator } from '@/shared/calculators/tax/incomeTax';
import { retirementPlannerCalculator } from '@/shared/calculators/retirement/retirementPlanner';
import {
  restoreCalculatorValues,
  type CalculatorDefinition,
  type CalculatorValues,
} from '@/shared/calculators/types';

const { api, print } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn(), put: vi.fn() },
  print: vi.fn((_input: { subjectName: string }) => true),
}));
vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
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
      <div>
        Picked {selectedClient.firstName}
        <button
          type="button"
          onClick={() =>
            onSelect({ id: 'client-2', firstName: 'Sipho', lastName: 'Dube', email: 's@x.co' })
          }
        >
          Pick another client
        </button>
      </div>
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
vi.mock('../../../../../../shared/calculators/report', async (original) => ({
  ...(await original<typeof import('../../../../../../shared/calculators/report')>()),
  printCalculatorReport: print,
}));

import { toast } from 'sonner';
import { CalculatorWorkspace } from '../framework/CalculatorWorkspace';
import { enterExample } from './enterExample';
import { buildCalculatorReportHtml, reportDate } from '../../../../../../shared/calculators/report';
import { ageFromDateOfBirth } from '../framework/usePrefill';

const inflation = inflationCalculator as unknown as CalculatorDefinition<CalculatorValues>;

/** Opens the inflation calculator and enters its worked example, so there is an answer to print and save. */
function renderWorkspace() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <CalculatorWorkspace calculator={inflation} onBack={vi.fn()} />
    </QueryClientProvider>,
  );
  enterExample(inflation);
  return view;
}

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ scenarios: [] });
});

describe('who a calculation is for', () => {
  it('prints for a person who is not on the system, under the name typed', () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'New person' }));
    fireEvent.change(screen.getByLabelText('Name on the report'), {
      target: { value: 'Pieter Botha' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));

    expect(print).toHaveBeenCalledTimes(1);
    expect(print.mock.calls[0][0]).toMatchObject({ subjectName: 'Pieter Botha' });
    // Nothing is saved for a person who is not a client.
    expect(screen.queryByText('Saved scenarios')).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('prints for an existing client under their name', () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(print.mock.calls[0][0]).toMatchObject({ subjectName: 'Thandi Mokoena' });
  });

  it('does not offer a report while the inputs cannot be calculated', () => {
    renderWorkspace();
    fireEvent.change(screen.getByLabelText('Years ahead'), { target: { value: '0' } });
    expect(screen.getByRole('button', { name: 'Download PDF' })).toHaveProperty('disabled', true);
  });
});

describe('saved scenarios', () => {
  it("lists the client's scenarios for this calculator and reopens one", async () => {
    api.get.mockResolvedValue({
      scenarios: [
        {
          id: 's1',
          clientId: 'client-1',
          name: 'High inflation',
          updatedAt: '2026-12-01T10:00:00Z',
          inputs: { amount: 50000, years: 10, inflation: 8 },
        },
      ],
    });
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));

    fireEvent.click(await screen.findByRole('button', { name: 'High inflation' }));
    expect(api.get).toHaveBeenCalledWith('/resources/calculators/inflation/scenarios/client-1');
    expect(screen.getByText('In 10 years')).toBeTruthy();
    expect(screen.getByText('01 Dec 2026')).toBeTruthy();
  });

  it('saves the inputs on screen under a name', async () => {
    api.post.mockResolvedValue({ scenario: { id: 's2' } });
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));
    await screen.findByText('Nothing saved for this client in this calculator yet.');

    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText('Save these inputs as'), {
      target: { value: 'Baseline' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/resources/calculators/inflation/scenarios', {
        clientId: 'client-1',
        name: 'Baseline',
        inputs: inflationCalculator.defaults,
      }),
    );
  });

  // Review finding: saving under a name already in use left two scenarios of
  // the same name, with nothing to tell them apart but the date.
  it('replaces a scenario saved under the same name, after asking', async () => {
    api.get.mockResolvedValue({
      scenarios: [
        { id: 's1', clientId: 'client-1', name: 'Baseline', updatedAt: '', inputs: { years: 5 } },
      ],
    });
    api.post.mockResolvedValue({ scenario: { id: 's2' } });
    api.delete.mockResolvedValue({ success: true });
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));
    await screen.findByRole('button', { name: 'Baseline' });

    fireEvent.change(screen.getByLabelText('Save these inputs as'), {
      target: { value: ' baseline ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(api.post).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole('button', { name: 'Replace scenario' }));
    await waitFor(() =>
      expect(api.delete).toHaveBeenCalledWith(
        '/resources/calculators/inflation/scenarios/client-1/s1',
      ),
    );
    // The new one is saved first, under the name as it was first written, so
    // a failed save can never lose the old inputs.
    expect(api.post).toHaveBeenCalledWith(
      '/resources/calculators/inflation/scenarios',
      expect.objectContaining({ name: 'Baseline' }),
    );
    expect(api.post.mock.invocationCallOrder[0]).toBeLessThan(
      api.delete.mock.invocationCallOrder[0],
    );
  });

  // Review finding on the replace itself: when the new scenario saved but the
  // old one could not be removed, the screen said the save had failed, and a
  // retry replaced only the newest copy, leaving the stale one for good.
  it('says so when the old copy could not be removed, and a retry clears every copy', async () => {
    const old = { id: 's1', clientId: 'client-1', name: 'Baseline', updatedAt: '', inputs: {} };
    const copy = { ...old, id: 's2' };
    // The list as it is first read, then as the server has it after the save.
    api.get.mockResolvedValueOnce({ scenarios: [old] });
    api.get.mockResolvedValue({ scenarios: [copy, old] });
    api.post.mockResolvedValue({ scenario: { id: 's2' } });
    api.delete.mockRejectedValueOnce(new Error('network'));
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));
    await screen.findByRole('button', { name: 'Baseline' });

    const replace = async () => {
      fireEvent.change(screen.getByLabelText('Save these inputs as'), {
        target: { value: 'Baseline' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Replace scenario' }));
    };

    await replace();
    await waitFor(() => expect(toast.warning).toHaveBeenCalled());
    expect(toast.error).not.toHaveBeenCalled();
    expect(vi.mocked(toast.warning).mock.calls[0][0]).toMatch(/earlier copy/);

    // The list now holds both copies. Replacing again removes both.
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Baseline' })).toHaveLength(2),
    );
    api.delete.mockResolvedValue({ success: true });
    await replace();
    await waitFor(() => expect(api.delete).toHaveBeenCalledTimes(3));
    const removed = api.delete.mock.calls.slice(1).map((call) => call[0]);
    expect(removed.sort()).toEqual([
      '/resources/calculators/inflation/scenarios/client-1/s1',
      '/resources/calculators/inflation/scenarios/client-1/s2',
    ]);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Scenario replaced'));
  });

  it('asks before deleting', async () => {
    api.get.mockResolvedValue({
      scenarios: [{ id: 's1', clientId: 'client-1', name: 'Old', updatedAt: '', inputs: {} }],
    });
    api.delete.mockResolvedValue({ success: true });
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Delete Old' }));
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete scenario' }));
    await waitFor(() =>
      expect(api.delete).toHaveBeenCalledWith(
        '/resources/calculators/inflation/scenarios/client-1/s1',
      ),
    );
  });

  it('says so when they cannot be loaded', async () => {
    api.get.mockRejectedValue(new Error('offline'));
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));
    expect(await screen.findByText('Saved scenarios could not be loaded.')).toBeTruthy();
  });
});

describe("filling from a client's profile", () => {
  const planner = retirementPlannerCalculator as unknown as CalculatorDefinition<CalculatorValues>;
  const renderPlanner = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <CalculatorWorkspace calculator={planner} onBack={vi.fn()} />
      </QueryClientProvider>,
    );
  };

  it('uses the tax year end for the local date of birth fallback and leaves unconfirmed membership empty', async () => {
    api.post.mockResolvedValue({ data: { employmentIncome: 600_000 } });
    const client = {
      id: 'client-1',
      firstName: 'Thandi',
      lastName: 'Mokoena',
      email: 't@x.co',
      profile: { personalInformation: { dateOfBirth: '1962-02-28' } },
    };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CalculatorWorkspace
          calculator={incomeTaxCalculator as unknown as CalculatorDefinition<CalculatorValues>}
          carried={{ values: {}, subject: { kind: 'client', client }, fromTitle: '' }}
          onBack={vi.fn()}
        />
      </QueryClientProvider>,
    );
    await screen.findByText("Filled from the client's profile:");
    expect(screen.getByLabelText('Age at the end of the tax year')).toHaveProperty('value', '65');
    expect(screen.getByLabelText('People on the medical scheme')).toHaveProperty('value', '');
  });

  it('fills the inputs the profile has and says which', async () => {
    api.get.mockImplementation((url: string) =>
      url.includes('/auto-populate')
        ? Promise.resolve({
            data: {
              currentAge: 52,
              intendedRetirementAge: 63,
              grossMonthlyIncome: 82000,
              totalMonthlyContribution: 0,
              totalCurrentRetirementCapital: 1250000,
            },
          })
        : Promise.resolve({ scenarios: [] }),
    );
    renderPlanner();
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));

    expect(await screen.findByText("Filled from the client's profile:")).toBeTruthy();
    expect(api.get).toHaveBeenCalledWith('/retirement-fna/client/client-1/auto-populate');
    expect(
      screen.getByText(
        /Current age, Retirement age, Gross monthly income, Retirement savings now\./,
      ),
    ).toBeTruthy();
    expect(screen.getByLabelText('Current age')).toHaveProperty('value', '52');
    expect(screen.getByLabelText('Retirement savings now')).toHaveProperty('value', '1,250,000');
    // Not on the profile: left empty for the adviser, never a made-up figure.
    expect(screen.getByLabelText('Monthly contributions')).toHaveProperty('value', '');
  });

  it("does not leave one client's figures on screen under the next client", async () => {
    api.get.mockImplementation((url: string) => {
      if (url.includes('/client-1/auto-populate')) {
        return Promise.resolve({
          data: {
            currentAge: 52,
            grossMonthlyIncome: 82000,
            totalCurrentRetirementCapital: 1250000,
          },
        });
      }
      // The second client's profile has an age and nothing else.
      if (url.includes('/client-2/auto-populate'))
        return Promise.resolve({ data: { currentAge: 31 } });
      return Promise.resolve({ scenarios: [] });
    });
    renderPlanner();
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));
    await screen.findByText("Filled from the client's profile:");
    expect(screen.getByLabelText('Retirement savings now')).toHaveProperty('value', '1,250,000');
    // A figure typed for the first client goes too.
    fireEvent.change(screen.getByLabelText('Monthly contributions'), {
      target: { value: '25000' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Pick another client' }));
    await waitFor(() => expect(screen.getByLabelText('Current age')).toHaveProperty('value', '31'));
    expect(screen.getByLabelText('Retirement savings now')).toHaveProperty('value', '');
    expect(screen.getByLabelText('Gross monthly income')).toHaveProperty('value', '');
    expect(screen.getByLabelText('Monthly contributions')).toHaveProperty('value', '');
    expect(screen.getByText(/^Current age\./)).toBeTruthy();
    // The answer waits for what the second profile does not hold.
    expect(screen.getByText('Still to enter')).toBeTruthy();
    expect(screen.getByText('Retirement age.')).toBeTruthy();
  });

  it("goes back to the client's own figures on Reset, so the notice stays true", async () => {
    api.get.mockImplementation((url: string) =>
      url.includes('/auto-populate')
        ? Promise.resolve({ data: { currentAge: 52, totalCurrentRetirementCapital: 1250000 } })
        : Promise.resolve({ scenarios: [] }),
    );
    renderPlanner();
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));
    await screen.findByText("Filled from the client's profile:");
    fireEvent.change(screen.getByLabelText('Current age'), { target: { value: '60' } });
    fireEvent.change(screen.getByLabelText('Monthly contributions'), { target: { value: '9000' } });

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(screen.getByLabelText('Current age')).toHaveProperty('value', '52'));
    expect(screen.getByLabelText('Retirement savings now')).toHaveProperty('value', '1,250,000');
    expect(screen.getByLabelText('Monthly contributions')).toHaveProperty('value', '');
    expect(screen.getByText("Filled from the client's profile:")).toBeTruthy();
  });

  it('says so when the figures cannot be loaded, and still calculates', async () => {
    api.get.mockImplementation((url: string) =>
      url.includes('/auto-populate')
        ? Promise.reject(new Error('offline'))
        : Promise.resolve({ scenarios: [] }),
    );
    renderPlanner();
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));
    expect(await screen.findByText("The client's figures could not be loaded.")).toBeTruthy();
    enterExample(planner);
    expect(screen.getByText('Capital at retirement')).toBeTruthy();
  });

  /** The profile figures, held back until the test lets them arrive. */
  const heldProfile = (scenarios: unknown[] = []) => {
    let arrive: () => void = () => {};
    const profile = new Promise<{ data: Record<string, number> }>((resolve) => {
      arrive = () =>
        resolve({
          data: {
            currentAge: 52,
            intendedRetirementAge: 63,
            grossMonthlyIncome: 82000,
            totalCurrentRetirementCapital: 1250000,
          },
        });
    });
    api.get.mockImplementation((url: string) =>
      url.includes('/auto-populate') ? profile : Promise.resolve({ scenarios }),
    );
    return () => arrive();
  };

  it('keeps a figure the adviser typed while the profile was loading', async () => {
    const arrive = heldProfile();
    renderPlanner();
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));
    expect(screen.getByText("Loading the client's figures")).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Current age'), { target: { value: '47' } });
    arrive();

    expect(await screen.findByText("Filled from the client's profile:")).toBeTruthy();
    expect(screen.getByLabelText('Current age')).toHaveProperty('value', '47');
    expect(screen.getByLabelText('Retirement age')).toHaveProperty('value', '63');
    // The notice names only what was filled.
    expect(
      screen.getByText(/^Retirement age, Gross monthly income, Retirement savings now\./),
    ).toBeTruthy();
    expect(screen.queryByText("Loading the client's figures")).toBeNull();
  });

  it('leaves a scenario opened while the profile was loading as it was saved', async () => {
    const arrive = heldProfile([
      {
        id: 's1',
        clientId: 'client-1',
        name: 'Retire at 60',
        updatedAt: '2026-12-01T10:00:00Z',
        inputs: { ...retirementPlannerCalculator.defaults, currentAge: 41, retirementAge: 60 },
      },
    ]);
    renderPlanner();
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retire at 60' }));
    expect(screen.getByLabelText('Current age')).toHaveProperty('value', '41');

    arrive();
    await waitFor(() => expect(screen.queryByText("Loading the client's figures")).toBeNull());
    expect(screen.getByLabelText('Current age')).toHaveProperty('value', '41');
    expect(screen.getByLabelText('Retirement age')).toHaveProperty('value', '60');
    // Nothing was filled, and the profile was not empty: no notice either way.
    expect(screen.queryByText("Filled from the client's profile:")).toBeNull();
    expect(screen.queryByText("Nothing on the client's profile to fill in.")).toBeNull();
  });

  it('says so when the profile has nothing to fill in', async () => {
    api.get.mockImplementation((url: string) =>
      url.includes('/auto-populate')
        ? Promise.resolve({ data: {} })
        : Promise.resolve({ scenarios: [] }),
    );
    renderPlanner();
    fireEvent.click(screen.getByRole('button', { name: 'Pick client' }));
    expect(await screen.findByText("Nothing on the client's profile to fill in.")).toBeTruthy();
  });

  it('works out an age from a date of birth', () => {
    const today = new Date(2026, 11, 10);
    expect(ageFromDateOfBirth('1980-12-10', today)).toBe(46);
    expect(ageFromDateOfBirth('1980-12-11', today)).toBe(45);
    expect(ageFromDateOfBirth('not a date', today)).toBeUndefined();
    expect(ageFromDateOfBirth(undefined, today)).toBeUndefined();
  });
});

describe('restoreCalculatorValues', () => {
  it('keeps saved values the calculator still has and drops the rest', () => {
    const restored = restoreCalculatorValues(inflationCalculator, {
      amount: 250000,
      years: '12', // wrong kind: ignored
      inflation: Number.NaN, // unusable: ignored
      retired: true, // no such field: ignored
    });
    expect(restored).toEqual({ amount: 250000, years: 20, inflation: 5 });
  });

  it("applies a calculator's own mapping for inputs saved under old names", () => {
    const restored = restoreCalculatorValues(
      {
        defaults: { loan: 0, rate: 10 },
        restore: (stored) => ({ loan: Number(stored.principal) }),
      },
      { principal: 900000, rate: 11.5 },
    );
    expect(restored).toEqual({ loan: 900000, rate: 11.5 });
  });
});

describe('the printed report', () => {
  const values = { ...bondRepaymentCalculator.defaults, extraMonthly: 1000 };
  const html = buildCalculatorReportHtml({
    calculator: bondRepaymentCalculator as unknown as CalculatorDefinition<CalculatorValues>,
    values,
    result: bondRepaymentCalculator.compute(values),
    subjectName: 'Thandi <Mokoena>',
    preparedOn: '10 Dec 2026',
    logoUrl: '/brand-assets/navigate-wealth-logo-light.svg',
  });

  it('names the calculator, the person and the date', () => {
    expect(html).toContain('<h1>Bond repayment</h1>');
    expect(html).toContain('Prepared for <b>Thandi &lt;Mokoena&gt;</b> · 10 Dec 2026');
    expect(html).toContain(
      '<title>Navigate Wealth - Bond repayment - Thandi &lt;Mokoena&gt;</title>',
    );
  });

  it('shows the answer, every figure and the inputs that produced them', () => {
    expect(html).toContain('The instalment is R14,976 a month');
    for (const label of ['Monthly instalment', 'Total interest', 'Paid off in', 'Interest saved']) {
      expect(html).toContain(label);
    }
    expect(html).toContain('<td>Loan amount</td><td>R1,500,000</td>');
    expect(html).toContain('<td>Interest rate</td><td>10.5%</td>');
    expect(html).toContain('<td>Term</td><td>20 years</td>');
    expect(html).toContain('How this is worked out');
  });

  it('carries the regulatory footer and the Navigator faces, not the admin theme', () => {
    expect(html).toContain('Authorised Financial Services Provider – FSP 54606');
    expect(html).toContain('Registration Number: 2024/071953/07');
    expect(html).toContain("'NWR Newsreader'");
    expect(html).not.toContain('nw-admin');
  });

  it('prints without a name when nobody is named', () => {
    const anonymous = buildCalculatorReportHtml({
      calculator: inflation,
      values: inflationCalculator.defaults,
      result: inflationCalculator.compute(inflationCalculator.defaults),
      subjectName: '  ',
      preparedOn: '10 Dec 2026',
      logoUrl: '/logo.svg',
    });
    expect(anonymous).not.toContain('Prepared for');
    expect(anonymous).toContain('<p class="meta">10 Dec 2026</p>');
    // A table's rows are printed formatted.
    expect(anonymous).toContain('<td>20 years</td><td>R265,330</td><td>R37,689</td>');
  });

  it('numbers every page and names the report at the top of every page after the first', () => {
    expect(html).toContain('counter(page)');
    expect(html).toContain('counter(pages)');
    expect(html).toMatch(/@page :first \{ @top-left \{ content: none; \} \}/);
    // The running title is a CSS string: the name is escaped for it, and
    // nothing in it can close the stylesheet.
    expect(html).toContain('content: "Bond repayment \\B7  Thandi \\3C Mokoena\\3E ";');
    const style = html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>'));
    expect(style).not.toContain('<');
  });

  it('keeps a short table on one page and lets a long one run on', () => {
    const short = buildCalculatorReportHtml({
      calculator: inflation,
      values: inflationCalculator.defaults,
      result: inflationCalculator.compute(inflationCalculator.defaults),
      subjectName: '',
      preparedOn: '10 Dec 2026',
      logoUrl: '/logo.svg',
    });
    expect(short).toContain('<section class="keep"><h2>');
    const long = buildCalculatorReportHtml({
      calculator: inflation,
      values: { ...inflationCalculator.defaults, years: 80 },
      result: inflationCalculator.compute({ ...inflationCalculator.defaults, years: 80 }),
      subjectName: '',
      preparedOn: '10 Dec 2026',
      logoUrl: '/logo.svg',
    });
    expect(long).not.toContain('<section class="keep">');
    expect(long).toContain('<section><h2>');
  });

  it('keeps each group of inputs on one page', () => {
    // A debt's balance, rate and payment were split across a page break.
    const grouped = buildCalculatorReportHtml({
      calculator: debtPayoffCalculator as unknown as CalculatorDefinition<CalculatorValues>,
      values: debtPayoffCalculator.defaults,
      result: debtPayoffCalculator.compute(debtPayoffCalculator.defaults),
      subjectName: '',
      preparedOn: '10 Dec 2026',
      logoUrl: '/logo.svg',
    });
    expect(grouped).toContain('<tbody class="group"><tr class="group"><th colspan="2">Debt 3</th>');
    expect(grouped).toContain('table.inputs tbody.group { break-inside: avoid; }');
    // Each group closes before the next opens.
    expect(grouped).not.toMatch(/<\/tr><tr class="group">/);
  });

  it('writes dates as dd MMM yyyy', () => {
    expect(reportDate(new Date(2026, 11, 5))).toBe('05 Dec 2026');
  });
});
