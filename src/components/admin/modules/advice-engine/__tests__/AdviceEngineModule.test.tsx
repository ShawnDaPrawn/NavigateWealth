import { beforeEach, expect, it, vi } from 'vitest';
import type { InitialEntry } from 'react-router';
import { fireEvent, renderWithQueryClient, screen, waitFor } from '@/test/utils';
import { DataRouter } from '@/test/DataRouter';
import { ADVICE_CONTRACTS } from '@/shared/advice-records/contracts';
import { adviceRecordsApi } from '@/utils/advice-records/adviceRecordsApi';
import { AdviceEngineModule } from '../AdviceEngineModule';

const who = vi.hoisted(() => ({ role: 'super_admin' }));
vi.mock('@/components/auth/AuthContext', () => ({ useAuth: () => ({ user: who }) }));
vi.mock('../components/AskAIInterface', () => ({ AskAIInterface: () => <p>Ask away</p> }));
vi.spyOn(adviceRecordsApi, 'list').mockResolvedValue({ items: [], more: false });
vi.spyOn(adviceRecordsApi, 'contracts').mockResolvedValue([...ADVICE_CONTRACTS]);
vi.spyOn(adviceRecordsApi, 'contractEntries').mockResolvedValue(
  ADVICE_CONTRACTS.map((contract) => ({ contract, version: 0, from: 'library', hidden: false })),
);

const open = (address: InitialEntry = '/admin') =>
  renderWithQueryClient(
    <DataRouter initialEntries={[address]}>
      <AdviceEngineModule />
    </DataRouter>,
  );
const tabs = () => screen.getAllByRole('tab').map(({ textContent }) => textContent);

beforeEach(() => void (who.role = 'super_admin'));

it('opens on Vasco, and shows the contracts to a super admin only', () => {
  const { unmount } = open();
  expect(screen.getByText('Ask away')).toBeTruthy();
  expect(tabs()).toEqual(['Ask Vasco', 'Records of Advice', 'RoA contracts']);
  unmount();
  who.role = 'adviser';
  open('/admin?tab=roa-contracts');
  expect(tabs()).toEqual(['Ask Vasco', 'Records of Advice']);
});

it('shows a record as a page of its own, and comes back to the list', async () => {
  open('/admin?tab=records');
  fireEvent.click(await screen.findByRole('button', { name: 'New record' }));
  expect(await screen.findByRole('heading', { name: 'New Record of Advice' })).toBeTruthy();
  expect(screen.queryByRole('tab')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Back to records/ }));
  await waitFor(() => expect(tabs()).toContain('Records of Advice'));
});

it('has the client chosen when it is started from the page of a client', async () => {
  open({
    ...{ pathname: '/admin', search: '?tab=records&record=new' },
    state: { adviceFor: { id: 'c1', name: 'Cedar Example', email: 'cedar@example.invalid' } },
  });
  expect(await screen.findByRole('button', { name: 'Change Cedar Example' })).toBeTruthy();
  // Nothing was filled in yet, so leaving asks nothing.
  fireEvent.click(screen.getByRole('button', { name: /Back to records/ }));
  await waitFor(() => expect(tabs()).toContain('Records of Advice'));
});

it('shows what each contract asks, explains and discloses', async () => {
  open('/admin?tab=roa-contracts');
  const [contract] = ADVICE_CONTRACTS;
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(contract.title) }));
  expect(screen.getByText(contract.questions[0].ask)).toBeTruthy();
  expect(screen.getByText(contract.disclosures[0])).toBeTruthy();
  expect(screen.getByText(contract.rules[0])).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Search contracts'), { target: { value: 'zzz' } });
  expect(await screen.findByText('No contract matches.')).toBeTruthy();

  // A contract that is being changed is a page of its own, like a record.
  fireEvent.click(screen.getByRole('button', { name: 'New contract' }));
  expect(await screen.findByRole('heading', { name: 'New contract' })).toBeTruthy();
  expect(screen.queryByRole('tab')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Back to contracts/ }));
  await waitFor(() => expect(tabs()).toContain('RoA contracts'));
});
