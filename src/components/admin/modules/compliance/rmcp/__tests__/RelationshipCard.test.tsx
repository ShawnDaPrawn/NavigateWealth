/** The purpose and source of funds questions on the wizard's Identity step. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { emptySubjectRecord } from '../../../../../../shared/compliance';
import type { ReportPatch } from '../../api';
import type { Person } from '../../subjects';
import { declaredSource, prefillFromRecord } from '../wizard/relationshipChoices';
import { mergePatch } from '../wizard/useDraftSaver';
import { liveConfig, makePages, makePerson, makeReport, renderScreen } from './reportFixtures';
import { WizardHarness } from './wizardHarness';
import { installServer, server } from './wizardServer';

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
    },
  };
});

const sent = (api: ReturnType<typeof installServer>): ReportPatch =>
  api.updateReport.mock.calls.reduce<ReportPatch>(
    (all, call) => mergePatch(all, call[1]) ?? all,
    {},
  );

/** Answers that rate the person High: the answer with the most points to every question. */
function highAnswers(): Record<string, number> {
  return Object.fromEntries(
    liveConfig().frameworks.individual.factors.flatMap((f) =>
      f.questions.map((q) => [
        q.id,
        q.answers.reduce((best, a, i) => (a.points > q.answers[best].points ? i : best), 0),
      ]),
    ),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  allowed = ['view', 'create', 'edit', 'delete'];
  people = [makePerson()];
});

describe('the relationship questions on a client report', () => {
  it('records the purpose and source of funds from the common answers or in the adviser’s words', async () => {
    const api = installServer(makeReport({ step: 1 }));
    renderScreen(<WizardHarness pages={makePages()} />);

    const purpose = (await screen.findByLabelText(
      'Purpose of the relationship',
    )) as HTMLSelectElement;
    expect(screen.getByText('Incomplete')).toBeDefined();
    expect(
      screen.getByText(
        'The purpose of the relationship and the source of funds are still to record.',
      ),
    ).toBeDefined();
    expect(
      screen.getByText('Nothing about source of funds or wealth has been declared yet.'),
    ).toBeDefined();
    // Not asked for a rating that is not High.
    expect(screen.queryByLabelText('Source of wealth')).toBeNull();

    fireEvent.change(purpose, { target: { value: 'Retirement planning' } });
    fireEvent.change(screen.getByLabelText('Source of funds'), { target: { value: '__other__' } });
    fireEvent.change(screen.getByLabelText('Source of funds, in your own words'), {
      target: { value: 'Salary, and a bonus each March' },
    });
    fireEvent.change(screen.getByLabelText('Expected payments'), {
      target: { value: 'Monthly debit order from own account' },
    });
    fireEvent.change(screen.getByLabelText('Expected value over the next 12 months'), {
      target: { value: 'Under R250 000' },
    });

    expect(screen.getByText('Recorded')).toBeDefined();
    expect(screen.getByText('Identity is not verified yet.')).toBeDefined();
    await waitFor(() =>
      expect(sent(api).relationship).toEqual({
        purpose: 'Retirement planning',
        sourceOfFunds: 'Salary, and a bonus each March',
        expectedPayments: 'Monthly debit order from own account',
        expectedValue: 'Under R250 000',
      }),
    );
  });

  it('starts from the person’s record and says so', async () => {
    const api = installServer(makeReport({ step: 1 }));
    server.record = {
      ...emptySubjectRecord('c1', 'individual'),
      purpose: 'Offshore investment for the children',
      expectedPayments: 'Lump sums from own account',
      expectedValue: 'R1 million to R5 million',
    };
    renderScreen(<WizardHarness pages={makePages()} />);

    const own = (await screen.findByLabelText(
      'Purpose of the relationship, in your own words',
    )) as HTMLInputElement;
    expect(own.value).toBe('Offshore investment for the children');
    expect((screen.getByLabelText('Expected payments') as HTMLSelectElement).value).toBe(
      'Lump sums from own account',
    );
    expect(screen.getAllByText(/Carried over from the client’s record: check it\./)).toHaveLength(
      3,
    );
    await waitFor(() =>
      expect(sent(api).relationship).toEqual({
        purpose: 'Offshore investment for the children',
        expectedPayments: 'Lump sums from own account',
        expectedValue: 'R1 million to R5 million',
      }),
    );

    // Changing a carried-over answer makes it the adviser's own.
    fireEvent.change(screen.getByLabelText('Expected payments'), {
      target: { value: 'Paid by employer' },
    });
    expect(screen.getAllByText(/Carried over from the client’s record/)).toHaveLength(2);
  });

  it('keeps what the report already says over what is on the record', async () => {
    const api = installServer(
      makeReport({
        step: 1,
        relationship: {
          purpose: 'Retirement planning',
          expectedPayments: '',
          expectedValue: '',
          sourceOfFunds: 'Salary or wages',
          sourceOfWealth: '',
        },
      }),
    );
    server.record = { ...emptySubjectRecord('c1', 'individual'), purpose: 'Something older' };
    renderScreen(<WizardHarness pages={makePages()} />);
    const purpose = (await screen.findByLabelText(
      'Purpose of the relationship',
    )) as HTMLSelectElement;
    await waitFor(() => expect(api.subject).toHaveBeenCalled());
    expect(purpose.value).toBe('Retirement planning');
    expect(screen.queryByText(/Carried over/)).toBeNull();
    expect(api.updateReport).not.toHaveBeenCalled();
  });

  it('shows what the client declared and lets the adviser use it', async () => {
    people = [
      makePerson({
        declared: [
          'Politically exposed: no, and not related to or associated with one',
          'Source of funds: salary, savings, Bonus from employer',
          'Source of wealth: business-ownership',
        ],
      }),
    ];
    const api = installServer(makeReport({ step: 1, answers: highAnswers() }));
    renderScreen(<WizardHarness pages={makePages()} />);

    expect(
      await screen.findByText(
        'Source of funds: Salary or wages, Existing savings, Bonus from employer',
      ),
    ).toBeDefined();
    expect(screen.getByText('Source of wealth: Business ownership')).toBeDefined();
    // Rated High, so source of wealth is asked.
    expect(screen.getByLabelText('Source of wealth')).toBeDefined();
    expect(screen.getByText(/Needed because the rating is High/)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Use for source of funds' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use for source of wealth' }));
    expect((screen.getByLabelText('Source of wealth') as HTMLSelectElement).value).toBe(
      'Business ownership',
    );
    await waitFor(() =>
      expect(sent(api).relationship).toMatchObject({
        sourceOfFunds: 'Salary or wages, Existing savings, Bonus from employer',
        sourceOfWealth: 'Business ownership',
      }),
    );
    expect(screen.queryByRole('button', { name: 'Use for source of funds' })).toBeNull();
  });

  it('is not asked on a staff report', async () => {
    people = [makePerson({ id: 's1', kind: 'staff', roleLabel: 'Paraplanner' })];
    const api = installServer(makeReport({ step: 1, subjectId: 's1', subjectKind: 'staff' }));
    renderScreen(<WizardHarness pages={makePages()} />);
    expect(await screen.findByText('Identity is verified by a person.')).toBeDefined();
    expect(screen.queryByLabelText('Purpose of the relationship')).toBeNull();
    expect(screen.getByText('Identity is not verified yet.')).toBeDefined();
    expect(api.subject).not.toHaveBeenCalled();
  });

  it('cannot be changed without the edit permission', async () => {
    allowed = ['view'];
    const api = installServer(makeReport({ step: 1 }));
    server.record = { ...emptySubjectRecord('c1', 'individual'), purpose: 'Retirement planning' };
    renderScreen(<WizardHarness pages={makePages()} />);
    const purpose = (await screen.findByLabelText(
      'Purpose of the relationship',
    )) as HTMLSelectElement;
    expect(purpose.disabled).toBe(true);
    await waitFor(() => expect(api.subject).toHaveBeenCalled());
    expect(api.updateReport).not.toHaveBeenCalled();
  });
});

describe('relationship helpers', () => {
  it('reads a declaration line into readable words', () => {
    expect(declaredSource(['Source of funds: salary, loan'], 'Source of funds')).toBe(
      'Salary or wages, Loan',
    );
    expect(declaredSource(['Source of funds: salary'], 'Source of wealth')).toBe('');
    expect(declaredSource(undefined, 'Source of funds')).toBe('');
  });

  it('carries over only what the report has not filled in', () => {
    const blank = {
      purpose: '',
      expectedPayments: 'Paid by employer',
      expectedValue: ' ',
      sourceOfFunds: '',
      sourceOfWealth: '',
    };
    expect(
      prefillFromRecord(blank, {
        purpose: ' Retirement ',
        expectedPayments: 'Lump sums from own account',
        expectedValue: '',
      }),
    ).toEqual({ purpose: 'Retirement' });
    expect(prefillFromRecord(blank, null)).toEqual({});
  });
});
