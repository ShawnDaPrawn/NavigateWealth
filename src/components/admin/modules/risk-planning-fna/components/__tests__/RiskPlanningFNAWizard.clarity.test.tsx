/**
 * Risk Planning FNA wizard: the parts that used to confuse advisers.
 *
 * - "Run calculation" with something missing opened no section and listed raw
 *   field keys ("current Age: …"). It now opens the first section that needs
 *   attention and names the sections.
 * - "Calculated by" and "Overridden by" were the literal text "Current User",
 *   stored with the FNA and printed on the published copy and its PDF. They
 *   are now the signed-in adviser.
 *
 * The review prefill and the API are mocked so no HTTP calls run.
 */
import { describe, it, expect, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, renderInRouter as render, screen, waitFor } from '@/test/utils';
import type { InformationGatheringInput } from '../../types';

vi.mock('@/components/admin/modules/form-prefill/useFormPrefill', () => ({
  useFormPrefill: () => ({
    PrefillUI: null,
    startPrefill: vi.fn(),
    refreshFromPolicies: vi.fn(),
    refreshing: false,
  }),
}));

vi.mock('@/components/auth/AuthContext', () => ({
  useAuth: () => ({ user: { firstName: 'Thandi', lastName: 'Mokoena', email: 't@example.com' } }),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const exportPdf = vi.hoisted(() => vi.fn());
vi.mock('@/components/shared/pdf/exportComponentToPdf', () => ({
  exportComponentToPdf: exportPdf,
}));

import { Step1InformationGathering } from '../Step1InformationGathering';
import { RiskPlanningFNAWizard } from '../RiskPlanningFNAWizard';

const input: InformationGatheringInput = {
  grossMonthlyIncome: 80_000,
  grossAnnualIncome: 960_000,
  netMonthlyIncome: 55_000,
  netAnnualIncome: 660_000,
  incomeEscalationAssumption: 6,
  currentAge: 35,
  retirementAge: 65,
  employmentType: 'employed',
  dependants: [],
  totalOutstandingDebts: 1_500_000,
  totalCurrentAssets: 3_000_000,
  totalEstateValue: 1_500_000,
  spouseFullName: undefined,
  spouseAverageMonthlyIncome: undefined,
  combinedHouseholdIncome: 80_000,
  clientIncomePercentage: 100,
  totalHouseholdMonthlyExpenditure: 45_000,
  existingCover: {
    life: { personal: 0, group: 0 },
    disability: { personal: 0, group: 0 },
    severeIllness: { personal: 0, group: 0 },
    incomeProtection: {
      temporary: { personal: 0, group: 0 },
      permanent: { personal: 0, group: 0 },
    },
  },
  incomeProtectionSettings: {
    temporary: { benefitPeriod: '12-months' },
    permanent: { escalation: 'cpi-linked' },
  },
} as InformationGatheringInput;

function selectTab(name: string) {
  const tab = screen.getByRole('tab', { name: new RegExp(`^${name}`) });
  // Radix tabs switch on mouse down.
  fireEvent.mouseDown(tab, { button: 0 });
  return tab;
}

describe('Risk Step 1: running the calculation with details missing', () => {
  it('opens the first section that needs attention and names it', async () => {
    const onNext = vi.fn();
    render(<Step1InformationGathering clientId="client-1" onNext={onNext} />);

    // The adviser is on a section that looks complete.
    selectTab('Existing cover');
    expect(screen.getByRole('tab', { name: /^Existing cover/ }).getAttribute('aria-selected')).toBe(
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Run calculation' }));

    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: /^Income & personal/ }).getAttribute('aria-selected'),
      ).toBe('true'),
    );
    expect(onNext).not.toHaveBeenCalled();
    expect(screen.getByText('Some details are missing or need a change.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Income & personal: \d+ fields?$/ })).toBeTruthy();
    // No raw field keys.
    expect(screen.queryByText(/gross Monthly Income|current Age/)).toBeNull();
  });
});

describe('Risk wizard: who calculated and adjusted', () => {
  it('names the signed-in adviser and the client, not "Current User" and "Client"', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RiskPlanningFNAWizard
          open
          onClose={vi.fn()}
          clientId="client-1"
          clientName="Jane Client"
          startAtStep={2}
          intakePrefill={input as unknown as Record<string, unknown>}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByText('Jane Client · Draft')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Next: Adjustments/ }));
    fireEvent.click(screen.getByRole('button', { name: /Next: Review & publish/ }));

    expect(screen.getByText('Calculated by: Thandi Mokoena')).toBeTruthy();
    expect(screen.queryByText(/Current User/)).toBeNull();

    // The document said that it was prepared for "Client", with "Client ID: N/A".
    fireEvent.click(screen.getByRole('button', { name: 'Export PDF' }));
    expect(exportPdf.mock.calls[0][1].printTitle).toMatch(/^Risk Planning FNA - Jane Client \(/);
    const exported = render(exportPdf.mock.calls[0][0]);
    expect(exported.getByRole('cell', { name: 'Jane Client' })).toBeTruthy();
    expect(exported.queryByText('Client ID')).toBeNull();
  });
});
