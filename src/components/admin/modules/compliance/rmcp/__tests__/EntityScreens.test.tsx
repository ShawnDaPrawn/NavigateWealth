/**
 * Companies and trusts on the People list, the entity's own page, and the
 * editor for the people behind it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import {
  emptySubjectRecord,
  type ComplianceEntity,
  type StoredList,
} from '../../../../../../shared/compliance';
import { complianceApi } from '../../api';
import type { Person } from '../../subjects';
import { EntityPage } from '../EntityPage';
import { PeopleList } from '../PeopleList';
import { liveConfig, person, report, staffPerson } from './b2Fixtures';
import { renderScreen, spyPages } from './b2Harness';
import { VERIFIED, completeCompany, makeEntity, makeRelated } from './entityFixtures';

let allowed: string[] = [];
let people: Person[] = [];

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../personnel', () => ({
  useCurrentUserPermissions: () => ({
    isSuperAdmin: false,
    canDo: (_module: string, capability: string) => allowed.includes(capability),
  }),
}));
vi.mock('../../subjects', () => ({
  usePeople: () => ({
    people,
    byId: new Map(people.map((p) => [p.id, p])),
    staffName: (id: string) => people.find((p) => p.id === id)?.name ?? '',
    isLoading: false,
  }),
}));
vi.mock('../StartReportDialog', () => ({
  StartReportDialog: ({ open, preset }: { open: boolean; preset?: Person }) =>
    open ? (
      <div role="dialog">
        Start a report for {preset?.name} ({preset?.kind})
      </div>
    ) : null,
}));
vi.mock('../../api', async (original) => {
  const actual = await original<typeof import('../../api')>();
  return {
    ...actual,
    complianceApi: {
      rmcp: vi.fn(),
      reports: vi.fn(),
      subjects: vi.fn(),
      subject: vi.fn(),
      lists: vi.fn(),
      entities: vi.fn(),
      createEntity: vi.fn(),
      updateEntity: vi.fn(),
      deleteEntity: vi.fn(),
      saveRelatedPerson: vi.fn(),
      removeRelatedPerson: vi.fn(),
      screenBatch: vi.fn(),
      updateSubject: vi.fn(),
    },
  };
});

const api = vi.mocked(complianceApi);
const list = (over: Partial<StoredList> = {}): StoredList => ({
  id: 'un',
  name: 'UN list',
  publisher: 'UN',
  type: 'sanctions',
  required: true,
  editable: false,
  versionDate: '2026-11-20',
  entries: 100,
  chunks: 1,
  versionKey: 'k',
  history: [],
  createdAt: '',
  updatedAt: '',
  ...over,
});

const trust = () =>
  makeEntity(
    {
      relatedPersons: [
        makeRelated({
          id: 'f',
          fullName: 'Ayanda Zulu',
          roles: ['founder', 'trustee'],
          ...VERIFIED,
        }),
      ],
    },
    'trust',
  );

function serve(entities: ComplianceEntity[]) {
  api.entities.mockResolvedValue(entities);
}

beforeEach(() => {
  vi.clearAllMocks();
  allowed = ['view', 'create', 'edit'];
  people = [person(), staffPerson()];
  api.rmcp.mockResolvedValue({ live: liveConfig(), draft: null, versions: [] });
  api.reports.mockResolvedValue([]);
  api.subjects.mockResolvedValue([]);
  api.lists.mockResolvedValue({ lists: [list()], alerts: [] });
  api.subject.mockImplementation((id, kind) =>
    Promise.resolve({ record: emptySubjectRecord(id, kind), reports: [] }),
  );
  serve([completeCompany({ adviserId: 's1' }), trust()]);
});

describe('PeopleList: companies and trusts', () => {
  const show = () => {
    const pages = spyPages();
    renderScreen(<PeopleList pages={pages} />);
    return pages;
  };
  const kind = (name: string) =>
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Who to show' })).getByRole('button', { name }),
    );

  it('lists companies with their type, number, adviser and due diligence', async () => {
    const pages = show();
    await screen.findByText('Thandi Nkosi');
    expect(screen.queryByText('Acme Trading (Pty) Ltd')).toBeNull();

    kind('Companies');
    expect(await screen.findByText('Acme Trading (Pty) Ltd')).toBeTruthy();
    expect(
      screen.getByText('Company · Private company · 2015/123456/07 · Adviser: Tebogo Sithole'),
    ).toBeTruthy();
    expect(screen.queryByText('The Zulu Family Trust')).toBeNull();
    expect(screen.queryByText('Thandi Nkosi')).toBeNull();
    expect(screen.queryByText('Beneficial owners incomplete')).toBeNull();
    expect(screen.getAllByText(/of \d+/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText('Acme Trading (Pty) Ltd'));
    expect(pages.openSubject).toHaveBeenCalledWith({ kind: 'company', id: 'e1' });
  });

  it('flags a trust whose beneficial owners are incomplete, and shows everyone under All', async () => {
    show();
    await screen.findByText('Thandi Nkosi');
    kind('Trusts');
    expect(await screen.findByText('The Zulu Family Trust')).toBeTruthy();
    // No beneficiary is named and no class is described.
    expect(screen.getByText('Beneficial owners incomplete')).toBeTruthy();
    expect(screen.getByText(/Trust · Inter vivos \(family\) trust · IT 1234\/2010/)).toBeTruthy();

    kind('All');
    expect(screen.getByText('Thandi Nkosi')).toBeTruthy();
    expect(screen.getByText('Tebogo Sithole')).toBeTruthy();
    expect(screen.getByText('Acme Trading (Pty) Ltd')).toBeTruthy();
    expect(screen.getByText('The Zulu Family Trust')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Search people'), { target: { value: 'it 1234' } });
    expect(screen.queryByText('Acme Trading (Pty) Ltd')).toBeNull();
    expect(screen.getByText('The Zulu Family Trust')).toBeTruthy();
  });

  it('shows a rating and a stopped flag from the entity’s reports and alerts', async () => {
    api.reports.mockResolvedValue([
      report({ id: 'r9', subjectId: 'e1', subjectKind: 'company', band: 'medium', score: 22 }),
    ]);
    api.lists.mockResolvedValue({
      lists: [list()],
      alerts: [
        {
          id: 'a1',
          subjectId: 't1~f',
          subjectName: 'Ayanda Zulu (founder of The Zulu Family Trust)',
          listId: 'un',
          listName: 'UN list',
          listType: 'sanctions',
          entryName: 'Ayanda Zulu',
          score: 96,
          details: '',
          status: 'confirmed',
          reason: 'Same person',
          decidedBy: 'KI',
          createdAt: '2026-11-25T08:00:00Z',
          updatedAt: '2026-11-25T08:00:00Z',
        },
      ],
    });
    show();
    await screen.findByText('Thandi Nkosi');
    kind('Companies');
    expect(await screen.findByText('Score 22')).toBeTruthy();
    kind('Trusts');
    // A match confirmed on a person behind the trust counts against the trust.
    expect(await screen.findByText('Stopped')).toBeTruthy();
  });

  it('adds a company and opens its record', async () => {
    const created = makeEntity({ id: 'new', name: 'Newco (Pty) Ltd' });
    api.createEntity.mockResolvedValue(created);
    const pages = show();
    await screen.findByText('Thandi Nkosi');

    fireEvent.click(screen.getByRole('button', { name: 'Add a company' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a company' });
    expect(within(dialog).getByText(/Nothing is checked against CIPC/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Registered name'), {
      target: { value: 'Newco (Pty) Ltd' },
    });
    fireEvent.change(within(dialog).getByLabelText('Type of entity'), {
      target: { value: 'Private company' },
    });
    fireEvent.click(within(dialog).getByLabelText('Listed on an exchange'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add the company' }));
    expect(within(dialog).getByRole('alert').textContent).toBe(
      'Say which exchange it is listed on.',
    );
    fireEvent.change(within(dialog).getByLabelText('Which exchange'), { target: { value: 'JSE' } });
    fireEvent.change(within(dialog).getByLabelText('Adviser'), { target: { value: 's1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add the company' }));

    await waitFor(() => expect(api.createEntity).toHaveBeenCalledTimes(1));
    expect(api.createEntity.mock.calls[0][0]).toMatchObject({
      kind: 'company',
      name: 'Newco (Pty) Ltd',
      entityType: 'Private company',
      listed: true,
      exchange: 'JSE',
      adviserId: 's1',
    });
    await waitFor(() =>
      expect(pages.openSubject).toHaveBeenCalledWith({ kind: 'company', id: 'new' }),
    );
  });

  it('hides the add buttons without the create permission, and says when entities did not load', async () => {
    allowed = ['view'];
    api.entities.mockRejectedValue(new Error('boom'));
    show();
    await screen.findByText('Thandi Nkosi');
    expect(screen.queryByRole('button', { name: 'Add a company' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add a trust' })).toBeNull();
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The company and trust records could not be loaded',
    );
    kind('Companies');
    expect(screen.getByText('The company and trust records could not be loaded')).toBeTruthy();
    expect(screen.queryByText(/No company is on record yet/)).toBeNull();
  });
});

describe('EntityPage', () => {
  const open = (kind: 'company' | 'trust' = 'company') => {
    const pages = spyPages();
    renderScreen(
      <EntityPage subject={{ kind, id: kind === 'company' ? 'e1' : 't1' }} pages={pages} />,
    );
    return pages;
  };
  const rail = (name: string) =>
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Compliance record sections' })).getByRole(
        'button',
        { name: new RegExp('^' + name) },
      ),
    );

  it('shows the header, the summary and every section', async () => {
    open();
    expect(await screen.findByRole('heading', { name: 'Acme Trading (Pty) Ltd' })).toBeTruthy();
    expect(
      screen.getByText('Private company · 2015/123456/07 · adviser Tebogo Sithole'),
    ).toBeTruthy();
    expect(screen.getByText('Not rated yet.')).toBeTruthy();
    expect(
      screen.getByText(/It is not a client record, and nothing on it is\s+checked against CIPC/),
    ).toBeTruthy();
    const nav = within(screen.getByRole('navigation', { name: 'Compliance record sections' }));
    for (const name of [
      'Summary',
      'Details',
      'People behind it',
      'Due diligence requirements',
      'Relationship',
      'Reports',
      'Screening',
      'Ending the relationship',
    ]) {
      expect(nav.getByRole('button', { name: new RegExp('^' + name) })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Start a report' }));
    expect(screen.getByRole('dialog').textContent).toContain(
      'Start a report for Acme Trading (Pty) Ltd (company)',
    );
  });

  it('lists the due diligence an entity needs, with the registration documents first', async () => {
    open();
    await screen.findByRole('heading', { name: 'Acme Trading (Pty) Ltd' });
    rail('Due diligence requirements');
    expect(
      await screen.findByText('Registration documents (CIPC certificate or founding statement)'),
    ).toBeTruthy();
    expect(screen.getByText('Identity of each beneficial owner verified')).toBeTruthy();
    expect(
      screen.getByText('Sanctions screening of the entity and every related person'),
    ).toBeTruthy();
  });

  it('edits the details', async () => {
    api.updateEntity.mockImplementation(async (_id, details) => ({
      ...completeCompany(),
      ...details,
    }));
    open();
    await screen.findByRole('heading', { name: 'Acme Trading (Pty) Ltd' });
    rail('Details');
    const save = screen.getByRole('button', { name: 'Save details' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Trading name'), { target: { value: 'Acme Build' } });
    fireEvent.change(screen.getByLabelText('Registered name'), { target: { value: '' } });
    fireEvent.click(save);
    expect(screen.getByRole('alert').textContent).toBe('Enter the registered name.');
    fireEvent.change(screen.getByLabelText('Registered name'), { target: { value: 'Acme Two' } });
    fireEvent.click(save);
    await waitFor(() => expect(api.updateEntity).toHaveBeenCalledTimes(1));
    const [id, sent] = api.updateEntity.mock.calls[0];
    expect(id).toBe('e1');
    expect(sent).toMatchObject({ name: 'Acme Two', tradingName: 'Acme Build' });
    expect('kind' in sent).toBe(false);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Details saved'));
  });

  it('removes a record added by mistake, but not one with a report', async () => {
    api.deleteEntity.mockResolvedValue({ ok: true });
    const pages = open();
    await screen.findByRole('heading', { name: 'Acme Trading (Pty) Ltd' });
    rail('Details');
    fireEvent.click(screen.getByRole('button', { name: 'Remove this record' }));
    const confirm = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.deleteEntity).toHaveBeenCalledWith('e1'));
    await waitFor(() => expect(pages.close).toHaveBeenCalled());
  });

  it('keeps the remove button away once there is a report, and offers the review', async () => {
    api.subject.mockResolvedValue({
      record: emptySubjectRecord('e1', 'company'),
      reports: [report({ id: 'r9', subjectId: 'e1', subjectKind: 'company', band: 'low' })],
    });
    const pages = open();
    await screen.findByRole('heading', { name: 'Acme Trading (Pty) Ltd' });
    expect(screen.getByRole('button', { name: 'Start a review' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open latest report' }));
    expect(pages.openReport).toHaveBeenCalledWith('r9');
    rail('Details');
    expect(screen.queryByRole('button', { name: 'Remove this record' })).toBeNull();
  });

  it('says what is missing for a trust and points at the people behind it', async () => {
    open('trust');
    expect(await screen.findByRole('heading', { name: 'The Zulu Family Trust' })).toBeTruthy();
    expect(screen.getAllByText('Beneficial owners incomplete').length).toBe(1);
    expect(screen.getByText('The beneficial ownership picture is not complete.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'See what is missing' }));
    expect(await screen.findByText(/No beneficiary is named, and nothing says how/)).toBeTruthy();
    expect(screen.getByText(/the founder, every trustee, every named beneficiary/)).toBeTruthy();
    expect(screen.getByText(/Nothing is checked against\s+the Master’s Office/)).toBeTruthy();
  });

  it('explains a framework that the approved RMCP still holds as a draft', async () => {
    const config = liveConfig();
    config.frameworks.company.status = 'draft';
    api.rmcp.mockResolvedValue({ live: config, draft: null, versions: [] });
    const pages = open();
    await screen.findByRole('heading', { name: 'Acme Trading (Pty) Ltd' });
    expect(
      screen.getByText('Reports for companies are not switched on in the approved RMCP.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start a report' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open the configuration' }));
    expect(pages.openRmcp).toHaveBeenCalledWith('config');
  });

  it('shows an ended relationship and stops new reports', async () => {
    serve([completeCompany({ status: 'ended' })]);
    api.subject.mockResolvedValue({
      record: {
        ...emptySubjectRecord('e1', 'company'),
        endedAt: '2026-11-20T08:00:00Z',
        endedReason: 'Could not complete due diligence: owners not identified',
      },
      reports: [],
    });
    open();
    await screen.findByRole('heading', { name: 'Acme Trading (Pty) Ltd' });
    expect(screen.getAllByText('Relationship ended').length).toBeGreaterThan(0);
    expect(screen.getByText(/Could not complete due diligence/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start a report' })).toBeNull();
    rail('People behind it');
    expect(screen.queryByRole('button', { name: 'Add a person' })).toBeNull();
  });

  it('shows screening alerts for the entity and the people behind it', async () => {
    api.lists.mockResolvedValue({
      lists: [list()],
      alerts: [
        {
          id: 'a1',
          subjectId: 'e1~owner',
          subjectName: 'Ayanda Zulu (director of Acme Trading (Pty) Ltd)',
          listId: 'un',
          listName: 'UN list',
          listType: 'sanctions',
          entryName: 'Ayanda Zulu',
          score: 96,
          details: '',
          status: 'open',
          reason: '',
          decidedBy: '',
          createdAt: '2026-11-25T08:00:00Z',
          updatedAt: '2026-11-25T08:00:00Z',
        },
      ],
    });
    open();
    await screen.findByRole('heading', { name: 'Acme Trading (Pty) Ltd' });
    expect(await screen.findByText('1 screening alert open')).toBeTruthy();
    rail('Screening');
    expect(screen.getByText('About Ayanda Zulu (director of Acme Trading (Pty) Ltd)')).toBeTruthy();
  });

  it('keeps the reports of an entity that is no longer on record', async () => {
    serve([]);
    api.subject.mockResolvedValue({
      record: emptySubjectRecord('e1', 'company'),
      reports: [report({ id: 'r9', subjectId: 'e1', subjectKind: 'company' })],
    });
    open();
    expect(await screen.findByText('This company is no longer on record.')).toBeTruthy();
    expect(screen.getByText(/Its 1 risk report is kept under Reports/)).toBeTruthy();
  });
});

describe('the people behind an entity', () => {
  const open = () => {
    const pages = spyPages();
    renderScreen(<EntityPage subject={{ kind: 'company', id: 'e1' }} pages={pages} />);
    return pages;
  };
  const toPeople = async () => {
    await screen.findByRole('heading', { name: 'Acme Trading (Pty) Ltd' });
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Compliance record sections' })).getByRole(
        'button',
        { name: /^People behind it/ },
      ),
    );
  };

  it('shows each person, the beneficial owners and how they were worked out', async () => {
    serve([
      completeCompany({
        relatedPersons: [
          makeRelated({
            id: 'a',
            fullName: 'Ayanda Zulu',
            roles: ['shareholder', 'director'],
            idNumber: '8001015009087',
            percentage: 60,
            holding: 'direct',
            linkedKind: 'individual',
            linkedId: 'c1',
            pep: true,
            pepCategory: 'Domestic politically exposed person',
            ...VERIFIED,
          }),
          makeRelated({
            id: 'b',
            fullName: 'Offshore Holdings Ltd',
            personType: 'company',
            roles: ['shareholder'],
            idNumber: 'BVI-1',
            percentage: 30,
            holding: 'direct',
          }),
          makeRelated({ id: 'c', fullName: 'Cebo Dube', roles: ['acting'] }),
        ],
      }),
    ]);
    const pages = open();
    await toPeople();

    const owners = within(screen.getByRole('list', { name: 'Beneficial owners' }));
    expect(owners.getByText('Ayanda Zulu')).toBeTruthy();
    expect(owners.getByText(/Holds 60% directly/)).toBeTruthy();
    expect(screen.getByText('Natural persons holding 5% or more')).toBeTruthy();
    expect(screen.getByText('2 things are missing or do not add up.')).toBeTruthy();
    expect(screen.getByText(/Direct holdings add up to 90%/)).toBeTruthy();
    expect(screen.getByText(/Offshore Holdings Ltd is a company/)).toBeTruthy();

    const rows = within(screen.getByRole('list', { name: 'People behind it' }));
    // The ID number is masked on screen.
    expect(rows.getByText(/ID 800101 ••••/)).toBeTruthy();
    expect(screen.queryByText(/8001015009087/)).toBeNull();
    expect(rows.getByText('Beneficial owner')).toBeTruthy();
    expect(rows.getByText('Politically exposed')).toBeTruthy();
    expect(rows.getByText('Smart ID card · 20 Nov 2026 · by Shawn Francisco')).toBeTruthy();
    expect(rows.getAllByText('Not verified').length).toBe(2);

    fireEvent.click(rows.getByRole('button', { name: 'Open the record of Ayanda Zulu' }));
    expect(pages.openSubject).toHaveBeenCalledWith({ kind: 'individual', id: 'c1' });
  });

  it('screens one unlinked person now, against every loaded list', async () => {
    serve([
      completeCompany({
        relatedPersons: [makeRelated({ id: 'c', fullName: 'Cebo Dube', roles: ['director'] })],
      }),
    ]);
    api.lists.mockResolvedValue({
      lists: [list(), list({ id: 'pep', name: 'PEP', type: 'pep' }), list({ id: 'x', entries: 0 })],
      alerts: [],
    });
    api.screenBatch.mockResolvedValueOnce({ screened: 1, alerts: 1 });
    api.screenBatch.mockResolvedValueOnce({ screened: 1, alerts: 0 });
    open();
    await toPeople();
    fireEvent.click(await screen.findByRole('button', { name: 'Screen Cebo Dube now' }));
    await waitFor(() => expect(api.screenBatch).toHaveBeenCalledTimes(2));
    expect(api.screenBatch.mock.calls[0]).toEqual([
      'un',
      [
        {
          id: 'e1~c',
          name: 'Cebo Dube',
          label: 'Cebo Dube (director of Acme Trading (Pty) Ltd)',
        },
      ],
    ]);
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        '1 possible match raised. Decide under Screening lists.',
      ),
    );
  });

  it('adds a person by linking an existing client, which fills in their details', async () => {
    api.saveRelatedPerson.mockResolvedValue(completeCompany());
    open();
    await toPeople();
    fireEvent.click(screen.getByRole('button', { name: 'Add a person' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Add a related person' }));

    fireEvent.click(dialog.getByRole('button', { name: 'Add the person' }));
    expect(dialog.getByRole('alert').textContent).toBe('Enter the full name.');

    fireEvent.change(dialog.getByLabelText('Already a client or staff member?'), {
      target: { value: 'nkosi thandi' },
    });
    fireEvent.click(
      within(dialog.getByRole('list', { name: 'Clients and staff' })).getByText('Thandi Nkosi'),
    );
    expect((dialog.getByLabelText('Full name') as HTMLInputElement).value).toBe('Thandi Nkosi');
    expect((dialog.getByLabelText('ID or passport number') as HTMLInputElement).value).toBe(
      '8001015009087',
    );
    expect((dialog.getByLabelText('Date of birth') as HTMLInputElement).value).toBe('1980-01-01');
    expect(dialog.getByText('Thandi Nkosi', { selector: 'b' })).toBeTruthy();

    fireEvent.click(dialog.getByLabelText('Shareholder or member'));
    fireEvent.click(dialog.getByRole('button', { name: 'Add the person' }));
    expect(dialog.getByRole('alert').textContent).toBe(
      'Enter the percentage this shareholder or member holds.',
    );
    fireEvent.change(dialog.getByLabelText('Percentage held'), { target: { value: 'half' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Add the person' }));
    expect(dialog.getByRole('alert').textContent).toContain('Enter the percentage as a number');
    fireEvent.change(dialog.getByLabelText('Percentage held'), { target: { value: '12,5' } });
    fireEvent.change(dialog.getByLabelText('Held'), { target: { value: 'indirect' } });

    fireEvent.click(dialog.getByLabelText(/Politically exposed/));
    fireEvent.change(dialog.getByLabelText('What kind'), {
      target: { value: 'Foreign politically exposed person' },
    });
    fireEvent.click(dialog.getByLabelText(/Identity verified from a document/));
    fireEvent.change(dialog.getByLabelText('Document seen'), { target: { value: 'Passport' } });
    fireEvent.change(dialog.getByLabelText('Date seen'), { target: { value: '2026-11-21' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Add the person' }));

    await waitFor(() => expect(api.saveRelatedPerson).toHaveBeenCalledTimes(1));
    const [entityId, sent, personId] = api.saveRelatedPerson.mock.calls[0];
    expect(entityId).toBe('e1');
    expect(personId).toBeUndefined();
    expect(sent).toMatchObject({
      roles: ['shareholder'],
      personType: 'natural',
      fullName: 'Thandi Nkosi',
      idNumber: '8001015009087',
      linkedKind: 'individual',
      linkedId: 'c1',
      percentage: 12.5,
      holding: 'indirect',
      pep: true,
      pepCategory: 'Foreign politically exposed person',
      verified: true,
      documentSeen: 'Passport',
      verifiedOn: '2026-11-21',
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Thandi Nkosi added'));
  });

  it('changes a person, recording a reason when identity is not verified', async () => {
    serve([
      completeCompany({
        relatedPersons: [makeRelated({ id: 'c', fullName: 'Cebo Dube', roles: ['acting'] })],
      }),
    ]);
    api.saveRelatedPerson.mockResolvedValue(completeCompany());
    open();
    await toPeople();
    fireEvent.click(await screen.findByRole('button', { name: 'Change Cebo Dube' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Change Cebo Dube' }));
    fireEvent.change(dialog.getByLabelText('This is'), { target: { value: 'company' } });
    expect(dialog.queryByLabelText('Date of birth')).toBeNull();
    expect(dialog.getByLabelText('Who is behind it')).toBeTruthy();
    fireEvent.change(dialog.getByLabelText('This is'), { target: { value: 'natural' } });
    fireEvent.change(dialog.getByLabelText('Why not'), {
      target: { value: 'Mandate on file; ID copy awaited' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.saveRelatedPerson).toHaveBeenCalledTimes(1));
    const [, sent, personId] = api.saveRelatedPerson.mock.calls[0];
    expect(personId).toBe('c');
    expect(sent).toMatchObject({
      verified: false,
      notVerifiedReason: 'Mandate on file; ID copy awaited',
    });
  });

  it('removes a person after a confirmation, and hides every change without the edit permission', async () => {
    api.removeRelatedPerson.mockResolvedValue(makeEntity());
    open();
    await toPeople();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Ayanda Zulu' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText(/Reports already finalised keep them/)).toBeTruthy();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.removeRelatedPerson).toHaveBeenCalledWith('e1', 'owner'));
  });

  it('is read-only without the edit permission', async () => {
    allowed = ['view'];
    open();
    await toPeople();
    expect(await screen.findByText('Ayanda Zulu', { selector: 'p' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a person' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change Ayanda Zulu' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Screen Ayanda Zulu now' })).toBeNull();
  });
});
