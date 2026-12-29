/** The report wizard for a company or trust: step 2, screening and the blockers. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ComplianceEntity } from '../../../../../../shared/compliance';
import type { ReportPatch } from '../../api';
import type { Person } from '../../subjects';
import { mergePatch } from '../wizard/useDraftSaver';
import { blockerStep, stepText } from '../reportHelpers';
import {
  VERIFIED,
  completeCompany,
  lowestAnswers,
  makeEntity,
  makeRelated,
} from './entityFixtures';
import {
  liveConfig,
  makeHit,
  makePages,
  makePerson,
  makeReport,
  renderScreen,
} from './reportFixtures';
import { WizardHarness } from './wizardHarness';
import { installServer, server } from './wizardServer';

let allowed: string[] = [];
let people: Person[] = [];
let entities: ComplianceEntity[] = [];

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
    staffName: () => '',
    isLoading: false,
  }),
}));
vi.mock('../../api', async (original) => {
  const actual = await original<typeof import('../../api')>();
  return {
    ...actual,
    complianceApi: {
      rmcp: vi.fn(),
      report: vi.fn(),
      subject: vi.fn(),
      updateReport: vi.fn(),
      screen: vi.fn(),
      decideHit: vi.fn(),
      reopenHit: vi.fn(),
      adverseMedia: vi.fn(),
      decideFinding: vi.fn(),
      finalise: vi.fn(),
      entities: vi.fn(),
      lists: vi.fn(),
      saveRelatedPerson: vi.fn(),
      removeRelatedPerson: vi.fn(),
      screenBatch: vi.fn(),
    },
  };
});

const config = liveConfig();
const companyReport = (over = {}) =>
  makeReport({
    subjectId: 'e1',
    subjectKind: 'company',
    subjectName: 'Acme Trading (Pty) Ltd',
    ...over,
  });

function start(report = companyReport(), step = 1) {
  const api = installServer({ ...report, step });
  api.entities.mockImplementation(() => Promise.resolve(entities));
  api.lists.mockResolvedValue({ lists: [], alerts: [] });
  const pages = makePages();
  renderScreen(<WizardHarness pages={pages} />);
  return { api, pages };
}

const sent = (api: ReturnType<typeof installServer>): ReportPatch =>
  api.updateReport.mock.calls.reduce<ReportPatch>(
    (all, call) => mergePatch(all, call[1]) ?? all,
    {},
  );

beforeEach(() => {
  vi.clearAllMocks();
  allowed = ['view', 'create', 'edit'];
  people = [makePerson()];
  entities = [completeCompany()];
});

describe('the wizard for a company', () => {
  it('names step 2 for an entity, and says plainly that nothing is checked at CIPC', async () => {
    start();
    expect(await screen.findByRole('heading', { name: 'Acme Trading (Pty) Ltd' })).toBeTruthy();
    expect(screen.getAllByText('Entity and people behind it').length).toBeGreaterThan(0);
    expect(screen.queryByText('The identity document')).toBeNull();
    expect(screen.getByText('The details are confirmed by a person.')).toBeTruthy();
    expect(screen.getByText(/There is no connection\s+to CIPC/)).toBeTruthy();
    // The client's portal declarations do not apply to an entity.
    expect(
      screen.getByText('What the client declared in the portal').closest('.hidden'),
    ).toBeTruthy();
    expect(stepText(1, 'company')).toBe('Step 2 of 5: Entity and people behind it');
    expect(stepText(1)).toBe('Step 2 of 5: Identity');
  });

  it('confirms the details against the document seen, and withdraws when they change', async () => {
    const { api } = start();
    await screen.findByRole('heading', { name: 'Acme Trading (Pty) Ltd' });
    expect(screen.getByText('2015/123456/07')).toBeTruthy();
    const confirm = screen.getByRole('button', {
      name: 'Confirm the details match the document',
    }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(screen.getByText('Say which document you looked at.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Document you looked at'), {
      target: { value: 'CIPC registration certificate (CoR14.3)' },
    });
    expect(screen.getByText('Give the date you saw it.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Date you saw it'), { target: { value: '2026-11-20' } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);

    await waitFor(() => expect(sent(api).entity?.confirmed).toBe(true));
    expect(sent(api).entity).toMatchObject({
      documentType: 'CIPC registration certificate (CoR14.3)',
      documentSeenOn: '2026-11-20',
    });
    expect(
      await screen.findByText(/Confirmed against the document by Shawn Francisco/),
    ).toBeTruthy();
    expect(screen.getByText('Confirmed')).toBeTruthy();

    // Changing what was checked withdraws the confirmation.
    fireEvent.change(screen.getByLabelText('Date you saw it'), { target: { value: '2026-11-21' } });
    expect(screen.getByText('Not confirmed')).toBeTruthy();
    await waitFor(() => expect(sent(api).entity?.confirmed).toBe(false));
  });

  it('shows the people behind it and what still needs dealing with', async () => {
    entities = [
      makeEntity({
        relatedPersons: [
          makeRelated({
            id: 'a',
            fullName: 'Ayanda Zulu',
            roles: ['shareholder'],
            percentage: 100,
            holding: 'direct',
          }),
        ],
      }),
    ];
    const { pages } = start();
    await screen.findByRole('heading', { name: 'Acme Trading (Pty) Ltd' });
    const todo = screen.getByText('Identities still to deal with').closest('div')!.parentElement!;
    expect(
      within(todo).getByText(
        /Beneficial owner Ayanda Zulu: verify their identity, or record why not/,
      ),
    ).toBeTruthy();
    expect(
      within(todo).getByText(/Nobody is recorded as acting on behalf of the company/),
    ).toBeTruthy();
    expect(
      within(screen.getByRole('list', { name: 'Beneficial owners' })).getByText('Ayanda Zulu'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add a person' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open its record' }));
    expect(pages.openSubject).toHaveBeenCalledWith({ kind: 'company', id: 'e1' });
  });

  it('lists the entity’s blockers on the last step and sends each to step 2', async () => {
    entities = [makeEntity({ relatedPersons: [makeRelated({ roles: ['director'] })] })];
    start(companyReport({ answers: lowestAnswers(config, 'company') }), 4);
    await screen.findByRole('heading', { name: 'Acme Trading (Pty) Ltd' });
    expect(
      await screen.findByText(
        /The entity details have not been confirmed against the registration document/,
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(/No beneficial owner is identified, and no senior managing official/),
    ).toBeTruthy();
    expect(screen.getByText(/Nobody is recorded as acting on behalf of the company/)).toBeTruthy();
    expect(screen.queryByText('Identity has not been verified.')).toBeNull();
    expect(
      screen.getByText(
        'Details not yet confirmed against the registration document · no beneficial owner identified',
      ),
    ).toBeTruthy();
    expect(
      blockerStep('No beneficial owner is identified for the trust. Record them on step 2.'),
    ).toBe(1);
    expect(
      blockerStep(
        'A person behind the entity is recorded as politically exposed, but the risk question about politically exposed people says there are none.',
      ),
    ).toBe(0);
  });

  it('has nothing left to block once the record and the report are complete', async () => {
    start(
      companyReport({
        answers: lowestAnswers(config, 'company'),
        entity: {
          confirmed: true,
          documentType: 'CIPC registration certificate (CoR14.3)',
          documentSeenOn: '2026-11-20',
          notes: '',
          confirmedBy: 'Shawn Francisco',
          confirmedAt: '2026-11-20T09:00:00Z',
        },
        relationship: {
          purpose: 'Employee benefits',
          expectedPayments: '',
          expectedValue: '',
          sourceOfFunds: 'Trading income',
          sourceOfWealth: '',
        },
        screening: {
          ranAt: '2026-11-20T09:05:00Z',
          ranBy: 'Shawn Francisco',
          lists: [
            {
              listId: 'un',
              name: 'UN',
              type: 'sanctions',
              versionDate: '2026-11-18',
              entries: 5,
              hits: 0,
            },
          ],
          hits: [],
        },
        adverseMedia: {
          status: 'skipped',
          skipReason: 'Low rating',
          ranAt: '',
          ranBy: '',
          findings: [],
          error: '',
        },
      }),
      4,
    );
    await screen.findByRole('heading', { name: 'Acme Trading (Pty) Ltd' });
    expect(
      await screen.findByText(
        /Details confirmed against CIPC registration certificate \(CoR14.3\) by Shawn Francisco · 1 beneficial owner, identities verified or explained/,
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/things? to fix before this can be finalised/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Finalise report' })).toBeTruthy();
  });

  it('asks for approval and source of wealth when a person behind it is politically exposed', async () => {
    entities = [
      completeCompany({
        relatedPersons: [
          makeRelated({
            id: 'owner',
            fullName: 'Ayanda Zulu',
            roles: ['shareholder', 'acting'],
            percentage: 100,
            holding: 'direct',
            pep: true,
            pepCategory: 'Foreign politically exposed person',
            ...VERIFIED,
          }),
        ],
      }),
    ];
    start(companyReport({ answers: lowestAnswers(config, 'company') }), 4);
    await screen.findByRole('heading', { name: 'Acme Trading (Pty) Ltd' });
    // Foreign exposure is High whatever the answers say.
    expect(
      within(screen.getByRole('region', { name: 'Risk score so far' })).getByText('High'),
    ).toBeTruthy();
    expect(
      await screen.findByText(/recorded as politically exposed, but the risk question/),
    ).toBeTruthy();
    expect(screen.getByText(/The source of wealth is not recorded/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send for approval' })).toBeTruthy();
  });

  it('screens the entity and everyone behind it, and labels each match', async () => {
    entities = [
      completeCompany({
        relatedPersons: [
          ...completeCompany().relatedPersons,
          makeRelated({ id: 'b', fullName: 'Bongi Khumalo', roles: ['director'] }),
        ],
      }),
    ];
    const { api } = start(
      companyReport({
        screening: {
          ranAt: '2026-11-20T09:05:00Z',
          ranBy: 'Shawn Francisco',
          lists: [
            {
              listId: 'un',
              name: 'UN',
              type: 'sanctions',
              versionDate: '2026-11-18',
              entries: 5,
              hits: 1,
            },
          ],
          hits: [
            makeHit({
              id: 'h9',
              listId: 'un',
              listType: 'sanctions',
              entryName: 'Bongi Khumalo',
              matchedName: 'Bongi Khumalo',
              concerns: { personId: 'b', name: 'Bongi Khumalo', role: 'Director' },
            }),
          ],
        },
      }),
      2,
    );
    await screen.findByRole('heading', { name: 'Acme Trading (Pty) Ltd' });
    const who = within(screen.getByRole('list', { name: 'Who will be screened' }));
    expect(who.getByText('Acme Trading (Pty) Ltd')).toBeTruthy();
    expect(who.getByText(/also as Acme/)).toBeTruthy();
    expect(who.getByText('Ayanda Zulu')).toBeTruthy();
    expect(who.getByText('Bongi Khumalo')).toBeTruthy();
    expect(
      screen.getByText(/every person recorded behind it is screened in the same run/),
    ).toBeTruthy();

    const card = within(screen.getByRole('region', { name: 'Possible match: Bongi Khumalo' }));
    expect(card.getByText('Possible match: Bongi Khumalo')).toBeTruthy();
    expect(card.getByText('Bongi Khumalo · Director')).toBeTruthy();

    fireEvent.change(card.getByLabelText(/^Reason for your decision on /), {
      target: { value: 'Same date of birth' },
    });
    fireEvent.click(card.getByRole('button', { name: /^Confirmed match: / }));
    const confirm = await screen.findByRole('alertdialog');
    expect(
      within(confirm).getByText(/Only confirm when you are sure the entry is Bongi Khumalo/),
    ).toBeTruthy();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Confirm the match' }));
    await waitFor(() => expect(api.decideHit).toHaveBeenCalled());

    // The report stops exactly as it does for one person.
    expect(await screen.findByText('Stop. A sanctions match is confirmed.')).toBeTruthy();
    expect(screen.getByText('Matched with Bongi Khumalo (director)')).toBeTruthy();
    expect(
      screen.getByText(/any new business for this company, or for the person the match is about/),
    ).toBeTruthy();
    expect(server.report.status).toBe('stopped');
  });

  it('says so when the entity record is gone', async () => {
    entities = [];
    start();
    expect(
      await screen.findByText('The company record for Acme Trading (Pty) Ltd could not be found.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Next: Screening/ }));
    expect(
      (screen.getByRole('button', { name: 'Run screening' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});
