import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import type { ComplianceEntity, RiskReport } from '../../../../../../shared/compliance';
import { complianceApi, type RmcpState } from '../../api';
import type { Person } from '../../subjects';
import { StartReportDialog } from '../StartReportDialog';
import {
  allAnswers,
  liveConfig,
  makePages,
  makePerson,
  makeReport,
  renderScreen,
} from './reportFixtures';
import { makeEntity } from './entityFixtures';

let people: Person[] = [];
let peopleLoading = false;
let clientsFailed = false;

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../personnel', () => ({
  useCurrentUserPermissions: () => ({ isSuperAdmin: true, canDo: () => true }),
}));
vi.mock('../../subjects', () => ({
  usePeople: () => ({
    people,
    byId: new Map(people.map((p) => [p.id, p])),
    staffName: () => '',
    isLoading: peopleLoading,
    clientsFailed,
  }),
}));
vi.mock('../../api', async (original) => {
  const actual = await original<typeof import('../../api')>();
  return {
    ...actual,
    complianceApi: {
      reports: vi.fn(),
      rmcp: vi.fn(),
      createReport: vi.fn(),
      entities: vi.fn(),
      createEntity: vi.fn(),
    },
  };
});

const api = vi.mocked(complianceApi);

const thandi = makePerson();
const pieter = makePerson({
  id: 'c2',
  name: 'Pieter Botha',
  idNumber: '',
  passportNumber: 'M1234567',
  nationality: 'Dutch',
  country: 'Netherlands',
  address: '',
});
const sam = makePerson({
  id: 's1',
  kind: 'staff',
  name: 'Sam Staff',
  roleLabel: 'Paraplanner',
  idNumber: '',
  nationality: '',
  country: '',
  address: '',
});

const rmcpState = (live: RmcpState['live']): RmcpState => ({ live, draft: null, versions: [] });
const created = makeReport({ id: 'new-1', number: 'RR-2026-0009' });

function open(props: { preset?: Person } = {}) {
  const pages = makePages();
  const onOpenChange = vi.fn();
  renderScreen(<StartReportDialog open onOpenChange={onOpenChange} pages={pages} {...props} />);
  return { pages, onOpenChange };
}

const input = () => api.createReport.mock.calls[0][0];

beforeEach(() => {
  vi.clearAllMocks();
  people = [thandi, pieter, sam];
  peopleLoading = false;
  clientsFailed = false;
  api.rmcp.mockResolvedValue(rmcpState(liveConfig()));
  api.reports.mockResolvedValue([]);
  api.createReport.mockResolvedValue(created);
  api.entities.mockResolvedValue([]);
});

describe('StartReportDialog', () => {
  it('starts a report for a client, pre-filling only what the profile settles', async () => {
    const { pages, onOpenChange } = open();

    const list = await screen.findByRole('list', { name: 'Clients' });
    expect(within(list).queryByText('Sam Staff')).toBeNull();
    expect(within(list).getByText('800101 ••••')).toBeDefined();
    expect(within(list).getAllByText('No report').length).toBe(2);

    const next = screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    fireEvent.click(within(list).getByRole('button', { name: /Thandi Nkosi/ }));
    fireEvent.click(next);

    expect(await screen.findByText('Why is this report being done?')).toBeDefined();
    expect((screen.getByLabelText('New client') as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/One answer is filled in from the profile/)).toBeDefined();
    fireEvent.click(screen.getByLabelText('Trigger event'));
    fireEvent.click(screen.getByRole('button', { name: 'Start report' }));

    await waitFor(() => expect(api.createReport).toHaveBeenCalledTimes(1));
    expect(input()).toEqual({
      subjectId: 'c1',
      subjectKind: 'individual',
      subjectName: 'Thandi Nkosi',
      reason: 'Trigger event',
      // q3 is the residency question filled from the profile's nationality.
      answers: { q3: 0 },
      prefilled: ['q3'],
      identity: {
        idType: 'sa-id',
        idNumber: '8001015009087',
        address: '12 Long Street, Cape Town',
      },
    });
    await waitFor(() => expect(pages.openReport).toHaveBeenCalledWith('new-1'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(toast.success).toHaveBeenCalledWith('Report RR-2026-0009 started for Thandi Nkosi');
  });

  it('uses the passport and fills nothing in when the profile does not settle it', async () => {
    open();
    fireEvent.change(await screen.findByLabelText('Client'), { target: { value: 'pieter' } });
    expect(screen.queryByRole('button', { name: /Thandi Nkosi/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Pieter Botha/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Start report' }));

    await waitFor(() => expect(api.createReport).toHaveBeenCalled());
    expect(input()).toMatchObject({
      subjectId: 'c2',
      reason: 'New client',
      answers: {},
      prefilled: [],
      identity: { idType: 'passport', idNumber: 'M1234567', address: '' },
    });
  });

  it('needs the reason written out when it is "Other"', async () => {
    open({ preset: sam });
    expect(await screen.findByLabelText('Staff onboarding')).toBeDefined();
    // With a preset there is no picker to go back to.
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();

    fireEvent.click(screen.getByLabelText('Other'));
    const start = screen.getByRole('button', { name: 'Start report' }) as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Asked by the board' } });
    expect(start.disabled).toBe(false);
    fireEvent.click(start);

    await waitFor(() => expect(api.createReport).toHaveBeenCalled());
    expect(input()).toMatchObject({
      subjectId: 's1',
      subjectKind: 'staff',
      reason: 'Asked by the board',
    });
  });

  it('continues an existing draft instead of starting a second one', async () => {
    api.reports.mockResolvedValue([makeReport({ id: 'draft-7', number: 'RR-2026-0007' })]);
    const { pages, onOpenChange } = open();

    const row = await screen.findByRole('button', { name: /Thandi Nkosi/ });
    expect(within(row).getByText('Draft in progress')).toBeDefined();
    fireEvent.click(row);
    fireEvent.click(screen.getByRole('button', { name: 'Continue the draft' }));

    expect(pages.openReport).toHaveBeenCalledWith('draft-7');
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(api.createReport).not.toHaveBeenCalled();
  });

  it('says so when a preset person already has a draft', async () => {
    api.reports.mockResolvedValue([makeReport({ id: 'draft-7', number: 'RR-2026-0007' })]);
    const { pages } = open({ preset: thandi });
    expect(await screen.findByText('Draft RR-2026-0007 is already in progress.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Start report' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continue the draft' }));
    expect(pages.openReport).toHaveBeenCalledWith('draft-7');
  });

  it('is for the person whose button was pressed, whoever was picked before', async () => {
    // As the people list uses it: one dialog, and a preset once a button is pressed.
    function List() {
      const [person, setPerson] = useState<Person | null>(null);
      return (
        <>
          {people.map((p) => (
            <button key={p.id} type="button" onClick={() => setPerson(p)}>
              Report on {p.name}
            </button>
          ))}
          <StartReportDialog
            open={person !== null}
            onOpenChange={(next) => !next && setPerson(null)}
            pages={makePages()}
            preset={person ?? undefined}
          />
        </>
      );
    }
    renderScreen(<List />);

    for (const name of ['Thandi Nkosi', 'Sam Staff']) {
      fireEvent.click(screen.getByText(`Report on ${name}`));
      expect(await screen.findByText('Why is this report being done?')).toBeDefined();
      expect(within(screen.getByRole('dialog')).getByText(name)).toBeDefined();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('dialog')).toBeNull();
    }
  });

  it('offers to carry over the last finalised answers for a review', async () => {
    const last: RiskReport = makeReport({
      id: 'old',
      number: 'RR-2025-0003',
      status: 'finalised',
      band: 'medium',
      finalisedAt: '2025-11-01T10:00:00.000Z',
      rmcpVersion: '0.9',
      answers: { ...allAnswers(), q1: 2 },
    });
    api.reports.mockResolvedValue([last]);
    open();

    const row = await screen.findByRole('button', { name: /Thandi Nkosi/ });
    // The current rating is shown beside the name.
    expect(within(row).getByText('Medium')).toBeDefined();
    fireEvent.click(row);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    // Someone rated before is most likely being reviewed.
    expect(((await screen.findByLabelText('Scheduled review')) as HTMLInputElement).checked).toBe(
      true,
    );
    const carry = screen.getByLabelText(
      /Carry over the answers from RR-2025-0003/,
    ) as HTMLInputElement;
    expect(carry.checked).toBe(true);
    expect(screen.getByText(/changed in RMCP version 1.0 are asked again/)).toBeDefined();

    // Only a review carries answers over.
    fireEvent.click(screen.getByLabelText('Trigger event'));
    expect(screen.queryByLabelText(/Carry over the answers/)).toBeNull();
    fireEvent.click(screen.getByLabelText('Scheduled review'));

    fireEvent.click(screen.getByRole('button', { name: 'Start report' }));
    await waitFor(() => expect(api.createReport).toHaveBeenCalled());
    const sent = input();
    // A stored answer is a position, and only the server can read what it meant
    // under the version that report was scored with. The dialog names the report.
    expect(sent).toMatchObject({ carryFrom: 'old' });
    expect(sent.answers).toBeUndefined();
    expect(sent.reason).toBe('Scheduled review');
  });

  it('does not carry answers over when the person unticks it', async () => {
    const last = makeReport({ id: 'old', status: 'finalised', band: 'low', answers: allAnswers() });
    api.reports.mockResolvedValue([last]);
    open({ preset: thandi });
    fireEvent.click(await screen.findByLabelText(/Carry over the answers/));
    fireEvent.click(screen.getByRole('button', { name: 'Start report' }));
    await waitFor(() => expect(api.createReport).toHaveBeenCalled());
    expect(input().answers).toEqual({ q3: 0 });
  });

  it('hides the carry-over choice when the RMCP switches it off', async () => {
    const config = liveConfig();
    config.automation.copyLastAnswers = false;
    api.rmcp.mockResolvedValue(rmcpState(config));
    api.reports.mockResolvedValue([makeReport({ id: 'old', status: 'finalised', band: 'low' })]);
    open({ preset: thandi });
    expect(await screen.findByLabelText('Scheduled review')).toBeDefined();
    expect(screen.queryByLabelText(/Carry over the answers/)).toBeNull();
  });

  it('lists staff, and says where people who are not on the system are added', async () => {
    open();
    await screen.findByRole('list', { name: 'Clients' });

    fireEvent.click(screen.getByRole('button', { name: 'Staff' }));
    const staff = screen.getByRole('list', { name: 'Staff members' });
    expect(within(staff).getByText('Paraplanner')).toBeDefined();
    fireEvent.click(within(staff).getByRole('button', { name: /Sam Staff/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(
      await screen.findByText(/copied from the staff record, which holds no address/),
    ).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /^(Back|Change|Pick someone else)/ }));

    expect(screen.getByText(/Add the person as a client or staff member first/)).toBeDefined();
    expect(screen.getByRole('link', { name: 'Open Client Management' }).getAttribute('href')).toBe(
      '/admin?module=clients',
    );
  });

  it('starts a report for a company picked from the entity records', async () => {
    api.entities.mockResolvedValue([
      makeEntity(),
      makeEntity({ id: 't1', name: 'The Zulu Family Trust' }, 'trust'),
    ]);
    const { pages } = open();
    await screen.findByRole('list', { name: 'Clients' });

    fireEvent.click(screen.getByRole('button', { name: 'Company' }));
    const list = await screen.findByRole('list', { name: 'Companies' });
    expect(within(list).queryByText('The Zulu Family Trust')).toBeNull();
    expect(within(list).getByText('Private company · 2015/123456/07')).toBeDefined();
    expect(screen.getByText(/kept in Compliance, not in Client Management/)).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Open Client Management' })).toBeNull();

    fireEvent.change(screen.getByLabelText('Company'), { target: { value: '2015/123456' } });
    fireEvent.click(within(list).getByRole('button', { name: /Acme Trading/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText(/Nothing is looked up at CIPC or the Master/)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Start report' }));

    await waitFor(() => expect(api.createReport).toHaveBeenCalledTimes(1));
    expect(input()).toEqual({
      subjectId: 'e1',
      subjectKind: 'company',
      subjectName: 'Acme Trading (Pty) Ltd',
      reason: 'New client',
      answers: {},
      prefilled: [],
    });
    await waitFor(() => expect(pages.openReport).toHaveBeenCalledWith('new-1'));
  });

  it('adds a trust from inside the dialog and picks it', async () => {
    const trust: ComplianceEntity = makeEntity({ id: 't9', name: 'Dube Trust' }, 'trust');
    api.createEntity.mockResolvedValue(trust);
    open();
    await screen.findByRole('list', { name: 'Clients' });
    fireEvent.click(screen.getByRole('button', { name: 'Trust' }));
    expect(
      await screen.findByText('No trust is on record yet. Add one to start its report.'),
    ).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Add a trust' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a trust' });
    expect(
      within(dialog).getByText(/Nothing is checked against the Master’s Office/),
    ).toBeDefined();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Add the trust' }));
    expect(within(dialog).getByRole('alert').textContent).toBe('Enter the name of the trust.');
    expect(api.createEntity).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText('Name of the trust'), {
      target: { value: 'Dube Trust' },
    });
    fireEvent.change(within(dialog).getByLabelText('Type of trust'), {
      target: { value: 'Testamentary trust' },
    });
    api.entities.mockResolvedValue([trust]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add the trust' }));

    await waitFor(() => expect(api.createEntity).toHaveBeenCalledTimes(1));
    expect(api.createEntity.mock.calls[0][0]).toMatchObject({
      kind: 'trust',
      name: 'Dube Trust',
      entityType: 'Testamentary trust',
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Dube Trust added'));
    const next = screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement;
    await waitFor(() => expect(next.disabled).toBe(false));
  });

  it('blocks companies while the approved RMCP still holds their framework as a draft', async () => {
    const config = liveConfig();
    config.frameworks.company.status = 'draft';
    api.rmcp.mockResolvedValue(rmcpState(config));
    api.entities.mockResolvedValue([makeEntity()]);
    const { pages, onOpenChange } = open();
    await screen.findByRole('list', { name: 'Clients' });

    fireEvent.click(screen.getByRole('button', { name: 'Company' }));
    expect(
      screen.getByText('Reports for companies are not switched on in the approved RMCP.'),
    ).toBeDefined();
    expect(screen.getByText(/switch the\s+framework to live/)).toBeDefined();
    expect(screen.queryByRole('list', { name: 'Companies' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open the configuration' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(pages.openRmcp).toHaveBeenCalledWith('config', 'factors');

    // Trusts are live in this version, so they are offered.
    fireEvent.click(screen.getByRole('button', { name: 'Trust' }));
    expect(
      screen.queryByText('Reports for trusts are not switched on in the approved RMCP.'),
    ).toBeNull();
  });

  it('shows empty and loading states in the picker', async () => {
    people = [];
    open();
    expect(await screen.findByText('There are no clients yet.')).toBeDefined();
    fireEvent.change(screen.getByLabelText('Client'), { target: { value: 'zzz' } });
    expect(screen.getByText('No one matches that search.')).toBeDefined();
  });

  it('never says there are no clients when the client list did not load', async () => {
    people = [];
    clientsFailed = true;
    open();
    expect(
      await screen.findByText(
        'The client records could not be loaded. Reload the page to try again.',
      ),
    ).toBeDefined();
    expect(screen.queryByText('There are no clients yet.')).toBeNull();
  });

  it('cannot start before the RMCP is approved, or for a framework still in draft', async () => {
    api.rmcp.mockResolvedValue(rmcpState(null));
    const { pages, onOpenChange } = open();
    expect(await screen.findByText('The RMCP has not been approved yet.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open the configuration' }));
    expect(pages.openRmcp).toHaveBeenCalledWith('config');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('explains a framework that is not switched on', async () => {
    const config = liveConfig();
    config.frameworks.staff.status = 'draft';
    api.rmcp.mockResolvedValue(rmcpState(config));
    open({ preset: sam });
    expect(
      await screen.findByText('Reports for this type are not switched on in the approved RMCP.'),
    ).toBeDefined();
    expect(screen.getByRole('button', { name: 'Open the configuration' })).toBeDefined();
    expect(
      (screen.getByRole('button', { name: 'Start report' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('reports a failure and stays open', async () => {
    api.createReport.mockRejectedValue(new Error('Reports for this type are not switched on yet.'));
    const { pages, onOpenChange } = open({ preset: thandi });
    fireEvent.click(await screen.findByRole('button', { name: 'Start report' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Reports for this type are not switched on yet.'),
    );
    expect(pages.openReport).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
