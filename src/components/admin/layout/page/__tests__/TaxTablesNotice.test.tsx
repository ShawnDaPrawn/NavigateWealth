/** Staff are told once the tax year behind the calculations is over. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, renderInRouter, screen } from '@/test/utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { TAX_YEAR_END } from '@/shared/tax/taxPeriod';
import { TaxTablesNotice } from '../TaxTablesNotice';
import { FNAWizardShell } from '../../../modules/fna/wizard/FNAWizardShell';
import { buildFNAWizardSteps, type FNAWizardType } from '../../../modules/fna/wizard/fnaWizardFlow';
import { CalculatorsManager } from '../../../modules/resources/calculators/CalculatorsManager';

vi.mock('../../../modules/personnel', () => ({
  useCurrentUserPermissions: () => ({ isSuperAdmin: false }),
}));
vi.mock('@/components/shared/ClientPicker', () => ({ ClientPicker: () => null }));

const told = () => screen.queryByText('The tax figures used here are out of date.') !== null;
/** The last minute of the tax year in South Africa, and the first of the next one. */
const LAST = new Date(`${TAX_YEAR_END}T23:59:00+02:00`);
const NEXT = new Date(LAST.getTime() + 60_000);

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

it('says nothing until the year has ended in South Africa, and then names it', () => {
  vi.setSystemTime(LAST);
  render(<TaxTablesNotice />);
  expect(told()).toBe(false);
  cleanup();

  vi.setSystemTime(NEXT);
  render(<TaxTablesNotice />);
  expect(told()).toBe(true);
  expect(screen.getByRole('status').textContent).toMatch(/for 2\d{3}\/\d\d, which ended on \d+ /);
});

it.each<[FNAWizardType, boolean]>([
  ['tax', true],
  ['estate', true],
  ['retirement', true],
  ['investment', false],
  ['medical', false],
  ['risk', false],
])('tells an adviser in the analyses that use the tables (%s: %s)', (fnaType, uses) => {
  vi.setSystemTime(NEXT);
  renderInRouter(
    <FNAWizardShell
      open
      onClose={vi.fn()}
      fnaType={fnaType}
      steps={buildFNAWizardSteps()}
      currentStep={1}
    >
      <p>body</p>
    </FNAWizardShell>,
  );
  expect(told()).toBe(uses);
});

it.each(['', '?calculator=retirement'])('tells staff in the calculators (%s)', (search) => {
  vi.setSystemTime(NEXT);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[`/admin${search}`]}>
        <CalculatorsManager />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(told()).toBe(true);
});
