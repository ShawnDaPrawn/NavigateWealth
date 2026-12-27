/** The wizard's last three steps: screening, adverse media, and review and finalise. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import {
  emptyAdverseMedia,
  type AdverseMedia,
  type MediaFinding,
  type RiskReport,
  type ScreeningRun,
} from '../../../../../../shared/compliance';
import type { ReportPatch } from '../../api';
import type { Person } from '../../subjects';
import { mergePatch } from '../wizard/useDraftSaver';
import {
  allAnswers,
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

const scorePanel = () => within(screen.getByRole('region', { name: 'Risk score so far' }));

const verified = {
  ...makeReport().identity,
  idType: 'sa-id' as const,
  idNumber: '8001015009087',
  documentSeen: 'Smart ID card',
  photoCompared: true,
  namesMatch: true,
  method: 'manual' as const,
  verifiedBy: 'Shawn Francisco',
  verifiedAt: '2026-11-29T10:14:00.000Z',
};

const run = (over: Partial<ScreeningRun> = {}): ScreeningRun => ({
  ranAt: '2026-11-29T10:18:00.000Z',
  ranBy: 'Shawn Francisco',
  lists: [
    {
      listId: 'un-1',
      name: 'UN Security Council list',
      type: 'sanctions',
      versionDate: '2026-11-01',
      entries: 120,
      hits: 0,
    },
  ],
  hits: [],
  ...over,
});

const finding = (over: Partial<MediaFinding> = {}): MediaFinding => ({
  id: 'f1',
  title: 'Director charged with fraud',
  source: 'Daily News',
  date: '2024-03-02',
  url: 'https://news.example.com/fraud',
  summary: 'A person of the same name was charged.',
  aiView: 'relevant',
  decision: '',
  decidedBy: '',
  ...over,
});

const media = (over: Partial<AdverseMedia> = {}): AdverseMedia => ({
  ...emptyAdverseMedia(),
  status: 'done',
  ranAt: '2026-11-29T10:21:00.000Z',
  ranBy: 'Shawn Francisco',
  ...over,
});

/** A draft with every step done: nothing stands between it and sign-off. */
const complete = (over: Partial<RiskReport> = {}): RiskReport =>
  makeReport({
    step: 4,
    answers: allAnswers(),
    identity: verified,
    screening: run(),
    adverseMedia: media(),
    relationship: {
      purpose: 'Retirement planning',
      expectedPayments: 'Monthly debit order from own account',
      expectedValue: 'Under R250 000',
      sourceOfFunds: 'Salary or wages',
      sourceOfWealth: 'Earnings from employment',
    },
    ...over,
  });

beforeEach(() => {
  vi.clearAllMocks();
  allowed = ['view', 'create', 'edit', 'delete'];
  people = [makePerson()];
});

describe('ReportWizard: screening', () => {
  it('runs the screening, warns about an empty list and records a decision with its reason', async () => {
    const api = installServer(makeReport({ step: 2 }));
    api.screen.mockImplementation(() => {
      server.report = {
        ...server.report,
        screening: run({
          lists: [
            ...run().lists,
            {
              listId: 'pep-1',
              name: 'Domestic PEP list',
              type: 'pep',
              versionDate: '2026-10-01',
              entries: 40,
              hits: 1,
            },
            {
              listId: 'tfs-1',
              name: 'FIC targeted financial sanctions',
              type: 'sanctions',
              versionDate: '',
              entries: 0,
              hits: 0,
            },
          ],
          hits: [makeHit()],
        }),
      };
      return Promise.resolve({ report: server.report, emptyLists: ['tfs-1'] });
    });
    const pages = makePages();
    renderScreen(<WizardHarness pages={pages} />);

    expect(
      await screen.findByText('Screening has not been run for this report yet.'),
    ).toBeDefined();
    expect(screen.getByText('Screening has not been run yet.')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Run screening' }));

    await waitFor(() =>
      expect(api.screen).toHaveBeenCalledWith('r1', { name: 'Thandi Nkosi', dob: '1980-01-01' }),
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Screening found 1 possible match'),
    );

    const lists = within(await screen.findByRole('list', { name: 'Lists checked' }));
    expect(lists.getByText('UN Security Council list')).toBeDefined();
    expect(lists.getByText('No match')).toBeDefined();
    expect(lists.getByText('1 possible match')).toBeDefined();
    expect(lists.getByText('Not checked')).toBeDefined();

    expect(
      screen.getByText('FIC targeted financial sanctions has no entries uploaded.'),
    ).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Open screening lists' }));
    expect(pages.openRmcp).toHaveBeenCalledWith('lists');

    // A decision needs its reason.
    expect(screen.getByText('A possible match is waiting for your decision.')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Not the same person' }));
    expect(screen.getByText('Give the reason for your decision.')).toBeDefined();
    expect(api.decideHit).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Reason for your decision'), {
      target: { value: 'Born 14 years apart' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Not the same person' }));
    await waitFor(() =>
      expect(api.decideHit).toHaveBeenCalledWith('r1', 'h1', 'cleared', 'Born 14 years apart'),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Match ruled out'));
    expect(
      await screen.findByText(/Ruled out by Shawn Francisco.*Born 14 years apart/),
    ).toBeDefined();
    expect(screen.getByText('Match ruled out')).toBeDefined();

    // The decision can be changed, and a confirmed PEP says what follows.
    fireEvent.click(screen.getByRole('button', { name: 'Change decision' }));
    await waitFor(() => expect(api.decideHit).toHaveBeenCalledWith('r1', 'h1', 'open', ''));
    fireEvent.change(await screen.findByLabelText('Reason for your decision'), {
      target: { value: 'Same person, confirmed by the client' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmed match' }));
    expect(await screen.findByText('Recorded as a politically exposed person.')).toBeDefined();
    expect(toast.success).toHaveBeenCalledWith('Match confirmed');
    expect(screen.getByRole('button', { name: 'Run again' })).toBeDefined();
  });

  it('asks before confirming a sanctions match, then stops the report', async () => {
    const api = installServer(
      makeReport({
        step: 2,
        screening: run({ hits: [makeHit({ id: 'h9', listId: 'un-1', listType: 'sanctions' })] }),
      }),
    );
    renderScreen(<WizardHarness pages={makePages()} />);

    fireEvent.change(await screen.findByLabelText('Reason for your decision'), {
      target: { value: 'Same ID number' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmed match' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(api.decideHit).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm the match' }));

    await waitFor(() =>
      expect(api.decideHit).toHaveBeenCalledWith('r1', 'h9', 'confirmed', 'Same ID number'),
    );
    expect(await screen.findByText('Stop. A sanctions match is confirmed.')).toBeDefined();
    expect(toast.error).toHaveBeenCalledWith('Sanctions match confirmed. The report is stopped.');
  });

  it('reports a screening that fails', async () => {
    const api = installServer(makeReport({ step: 2 }));
    api.screen.mockRejectedValue(new Error('No screening lists are set up.'));
    renderScreen(<WizardHarness pages={makePages()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Run screening' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('No screening lists are set up.'));
  });
});

describe('ReportWizard: adverse media', () => {
  it('runs the check and lets a person judge each result', async () => {
    const api = installServer(makeReport({ step: 3, answers: allAnswers() }));
    api.adverseMedia.mockImplementationOnce(() => {
      server.report = {
        ...server.report,
        adverseMedia: media({
          findings: [
            finding(),
            finding({
              id: 'f2',
              title: 'Old blog post',
              url: 'javascript:alert(1)',
              aiView: 'possibly',
            }),
            finding({ id: 'f3', title: 'Charity fun run', url: '', aiView: 'not_adverse' }),
          ],
        }),
      };
      return Promise.resolve(server.report);
    });
    renderScreen(<WizardHarness pages={makePages()} />);

    expect(await screen.findByText(/The results are leads, not findings/)).toBeDefined();
    expect(screen.getByText('Name, city and occupation only. Never the ID number.')).toBeDefined();
    expect(screen.getByText('Optional for this rating')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Run adverse media check' }));

    await waitFor(() =>
      expect(api.adverseMedia).toHaveBeenCalledWith('r1', {
        action: 'run',
        subject: { name: 'Thandi Nkosi', city: 'Cape Town', occupation: 'Engineer' },
      }),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Adverse media check finished'));

    const results = within(await screen.findByRole('list', { name: 'Results' }));
    expect(screen.getByText('2 need your decision')).toBeDefined();
    expect(results.getByText('AI: likely relevant')).toBeDefined();
    expect(results.getByText('AI: not adverse')).toBeDefined();
    // Only a plain https link is offered.
    const links = results.getAllByRole('link', { name: /Read the article/ });
    expect(links.length).toBe(1);
    expect(links[0].getAttribute('href')).toBe('https://news.example.com/fraud');
    expect(links[0].getAttribute('rel')).toBe('noopener noreferrer');
    expect(results.getByText('No safe link was given for this result.')).toBeDefined();

    fireEvent.click(results.getAllByRole('button', { name: 'Relevant' })[0]);
    await waitFor(() => expect(api.decideFinding).toHaveBeenCalledWith('r1', 'f1', 'relevant'));
    expect(await screen.findByText('A relevant result raises the rating to High.')).toBeDefined();
    expect(scorePanel().getByText('High')).toBeDefined();
    expect(results.getByText(/Marked relevant by Shawn Francisco/)).toBeDefined();

    fireEvent.click(results.getByRole('button', { name: 'Change' }));
    await waitFor(() => expect(api.decideFinding).toHaveBeenCalledWith('r1', 'f1', ''));
    await waitFor(() =>
      expect(screen.queryByText('A relevant result raises the rating to High.')).toBeNull(),
    );
    fireEvent.click(results.getAllByRole('button', { name: 'Dismiss' })[1]);
    await waitFor(() => expect(api.decideFinding).toHaveBeenCalledWith('r1', 'f2', 'dismissed'));

    fireEvent.click(screen.getByRole('button', { name: 'Reset the check' }));
    await waitFor(() => expect(api.adverseMedia).toHaveBeenCalledWith('r1', { action: 'reset' }));
    expect(await screen.findByRole('button', { name: 'Run adverse media check' })).toBeDefined();
  });

  it('skips the check with a reason, and can run it after all', async () => {
    const api = installServer(makeReport({ step: 3, answers: allAnswers() }));
    renderScreen(<WizardHarness pages={makePages()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Skip this check' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip the check' }));
    expect(screen.getByText('Give a reason.')).toBeDefined();
    expect(api.adverseMedia).not.toHaveBeenCalled();

    // Cancelling puts the choices back.
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip this check' }));
    fireEvent.change(screen.getByLabelText('Reason for skipping'), {
      target: { value: 'Checked last month' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Skip the check' }));
    await waitFor(() =>
      expect(api.adverseMedia).toHaveBeenCalledWith('r1', {
        action: 'skip',
        reason: 'Checked last month',
      }),
    );
    expect(await screen.findByText(/Skipped by Shawn Francisco.*Checked last month/)).toBeDefined();
    expect(toast.success).toHaveBeenCalledWith('Adverse media check skipped');

    fireEvent.click(screen.getByRole('button', { name: 'Run it after all' }));
    await waitFor(() => expect(api.adverseMedia).toHaveBeenCalledWith('r1', { action: 'reset' }));
  });

  it('records a search done by hand', async () => {
    const api = installServer(makeReport({ step: 3, answers: allAnswers() }));
    renderScreen(<WizardHarness pages={makePages()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'I searched by hand' }));
    fireEvent.change(screen.getByLabelText('What you searched and what you found'), {
      target: { value: 'Google and News24, nothing found' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Record my search' }));
    await waitFor(() =>
      expect(api.adverseMedia).toHaveBeenCalledWith('r1', {
        action: 'manual',
        reason: 'Google and News24, nothing found',
      }),
    );
    expect(await screen.findByText(/Searched by hand by Shawn Francisco/)).toBeDefined();
    expect(screen.getByText('Google and News24, nothing found')).toBeDefined();
    expect(screen.getByText('Your own search is the record.')).toBeDefined();
  });

  it('cannot be skipped when the rating requires it', async () => {
    // A foreign politically exposed person is always High.
    installServer(makeReport({ step: 3, answers: { ...allAnswers(), q2: 4 } }));
    renderScreen(<WizardHarness pages={makePages()} />);
    expect(await screen.findByText('Required for this rating')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Skip this check' })).toBeNull();
    expect(
      screen.getByText('The current rating requires this check, so it cannot be skipped.'),
    ).toBeDefined();
  });

  it('says plainly when the check could not run, and when it found nothing', async () => {
    const api = installServer(
      makeReport({
        step: 3,
        answers: allAnswers(),
        adverseMedia: {
          ...emptyAdverseMedia(),
          status: 'unavailable',
          error: 'The search service is not set up.',
        },
      }),
    );
    renderScreen(<WizardHarness pages={makePages()} />);

    expect((await screen.findAllByText('The check could not run.')).length).toBeGreaterThan(0);
    expect(
      screen.getByText(/The search service is not set up\..*not a clear result/),
    ).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(api.adverseMedia).toHaveBeenCalled());
    expect(await screen.findByText('The search found nothing adverse')).toBeDefined();
    expect(screen.getByText('Nothing adverse')).toBeDefined();
  });

  it('reports a check that fails to start', async () => {
    const api = installServer(makeReport({ step: 3, answers: allAnswers() }));
    api.adverseMedia.mockRejectedValue(new Error('Too many checks. Try again shortly.'));
    renderScreen(<WizardHarness pages={makePages()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Run adverse media check' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Too many checks. Try again shortly.'),
    );
  });
});

describe('ReportWizard: review and finalise', () => {
  it('finalises a finished report once the adviser confirms it', async () => {
    const api = installServer(complete());
    renderScreen(<WizardHarness pages={makePages()} />);

    expect(await screen.findByText('Results')).toBeDefined();
    expect(screen.getByText(/13 of 13 answered · score/)).toBeDefined();
    expect(screen.getByText(/Smart ID card checked by Shawn Francisco/)).toBeDefined();
    expect(screen.getByText(/Checked against 1 list · no match/)).toBeDefined();
    expect(
      screen.getByText(/Retirement planning · funds: Salary or wages · wealth: Earnings/),
    ).toBeDefined();
    expect(screen.getByText('Nothing adverse found.')).toBeDefined();
    expect(screen.getByText('What a Low rating requires')).toBeDefined();
    expect(screen.getByText('Ready')).toBeDefined();
    expect(screen.queryByText(/goes to the key individual/)).toBeNull();

    const finalise = screen.getByRole('button', { name: 'Finalise report' }) as HTMLButtonElement;
    expect(finalise.disabled).toBe(true);
    expect(screen.getByText('Tick the confirmation to finish.')).toBeDefined();
    fireEvent.click(screen.getByLabelText(/I have checked these results/));
    expect(finalise.disabled).toBe(false);
    fireEvent.click(finalise);

    await waitFor(() => expect(api.finalise).toHaveBeenCalledWith('r1'));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('RR-2026-0001 finalised. Next review 29 Nov 2029'),
    );
    expect(await screen.findByText('Finished report RR-2026-0001')).toBeDefined();
  });

  it('calls screening clear only when it checked something and confirmed nothing', async () => {
    const list = {
      listId: 'watchlist',
      name: 'Internal watchlist',
      type: 'internal' as const,
      versionDate: '2026-11-20',
      entries: 1,
    };
    const ran = { ranAt: '2026-11-29T08:00:00.000Z', ranBy: 'Tebogo Sithole', input: { name: '' } };
    const show = async (screening: unknown) => {
      installServer(makeReport({ step: 4, screening: screening as ScreeningRun }));
      const view = renderScreen(<WizardHarness pages={makePages()} />);
      await screen.findByText('Results');
      const text = document.body.textContent ?? '';
      view.unmount();
      return text;
    };
    const confirmed = await show({
      ...ran,
      lists: [list],
      hits: [makeHit({ listId: 'watchlist', listType: 'internal', decision: 'confirmed' })],
    });
    expect(confirmed).toContain('Checked against 1 list · 1 match confirmedMatch confirmed');

    const nothing = await show({ ...ran, lists: [{ ...list, entries: 0 }], hits: [] });
    expect(nothing).toContain('No list had any entries, so nothing was checked.Not checked');
  });

  it('lists what still has to be fixed, with a way to each step', async () => {
    installServer(makeReport({ step: 4 }));
    renderScreen(<WizardHarness pages={makePages()} />);

    expect(await screen.findByText('13 risk questions are not answered.')).toBeDefined();
    expect(screen.getByText('Identity has not been verified.')).toBeDefined();
    expect(
      screen.getByText(
        'The purpose of the relationship is not recorded. Add it on step 2 (Identity).',
      ),
    ).toBeDefined();
    expect(
      screen.getByText('The source of funds is not recorded. Add it on step 2 (Identity).'),
    ).toBeDefined();
    expect(screen.getByText('Still to record: purpose, source of funds.')).toBeDefined();
    expect(screen.getByText('Screening has not been run.')).toBeDefined();
    expect(screen.getByText(/things to fix before this can be finalised/)).toBeDefined();
    expect(
      (screen.getByRole('button', { name: 'Finalise report' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.queryByLabelText(/I have checked these results/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Edit screening' }));
    expect(await screen.findByText('Who will be screened')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Next: Adverse media/ }));
    fireEvent.click(screen.getByRole('button', { name: /Next: Review and finalise/ }));

    // Identity and both relationship blockers are fixed on step 2.
    const toIdentity = await screen.findAllByRole('button', { name: 'Go to step 2' });
    expect(toIdentity).toHaveLength(3);
    fireEvent.click(toIdentity[1]);
    expect(await screen.findByText('Identity is verified by a person.')).toBeDefined();
    expect(screen.getByLabelText('Purpose of the relationship')).toBeDefined();
  });

  it('will not finalise a High rating until the source of wealth is recorded', async () => {
    installServer(
      complete({
        relationship: {
          purpose: 'Retirement planning',
          expectedPayments: '',
          expectedValue: '',
          sourceOfFunds: 'Salary or wages',
          sourceOfWealth: '',
        },
      }),
    );
    renderScreen(<WizardHarness pages={makePages()} />);

    expect(await screen.findByText('Ready')).toBeDefined();
    fireEvent.change(screen.getByLabelText('Final rating'), { target: { value: 'high' } });
    fireEvent.change(screen.getByLabelText('Reason for changing the rating'), {
      target: { value: 'Unusual source of funds' },
    });
    expect(await screen.findByText(/The source of wealth is not recorded\./)).toBeDefined();
    expect(screen.getByText('Still to record: source of wealth.')).toBeDefined();
    expect(
      (screen.getByRole('button', { name: 'Send for approval' }) as HTMLButtonElement).disabled,
    ).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Go to step 2' }));
    fireEvent.change(await screen.findByLabelText('Source of wealth'), {
      target: { value: 'Sale of a business' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Next: Screening/ }));
    fireEvent.click(screen.getByRole('button', { name: /Next: Adverse media/ }));
    fireEvent.click(screen.getByRole('button', { name: /Next: Review and finalise/ }));
    expect(await screen.findByText('Ready')).toBeDefined();
  });

  it('lets an adviser raise the rating with a reason, and sends a High rating for approval', async () => {
    const api = installServer(complete());
    api.finalise.mockImplementation(() => {
      server.report = { ...server.report, status: 'awaiting_approval' };
      return Promise.resolve(server.report);
    });
    renderScreen(<WizardHarness pages={makePages()} />);

    const rating = (await screen.findByLabelText('Final rating')) as HTMLSelectElement;
    expect(rating.disabled).toBe(false);
    expect(screen.getByText(/You can raise a rating/)).toBeDefined();
    expect(
      within(rating)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Keep the calculated rating (Low)', 'Raise to Medium', 'Raise to High']);

    fireEvent.change(rating, { target: { value: 'high' } });
    expect(screen.getAllByText('Give a reason for changing the rating.').length).toBe(2);
    expect(
      await screen.findByText('This report goes to the key individual for approval.'),
    ).toBeDefined();
    expect(screen.getByText('What a High rating requires')).toBeDefined();

    fireEvent.change(screen.getByLabelText('Reason for changing the rating'), {
      target: { value: 'Unusual source of funds' },
    });
    await waitFor(() =>
      expect(sent(api)).toMatchObject({ manualBand: 'high', note: 'Unusual source of funds' }),
    );

    // A High rating requires the adverse media check, which was done.
    fireEvent.click(screen.getByLabelText(/I have checked these results/));
    fireEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'RR-2026-0001 sent to the key individual for approval',
      ),
    );
  });

  it('does not let an adviser change the rating when the RMCP forbids it', async () => {
    const config = liveConfig();
    config.settings.advisersMayRaise = false;
    installServer(complete(), { live: config, draft: null, versions: [] });
    renderScreen(<WizardHarness pages={makePages()} />);
    expect(((await screen.findByLabelText('Final rating')) as HTMLSelectElement).disabled).toBe(
      true,
    );
    expect(screen.getByText(/Your RMCP does not let advisers change a rating/)).toBeDefined();
  });

  it('lets the key individual raise a rating whatever the setting', async () => {
    allowed = ['view', 'create', 'edit', 'approve'];
    const config = liveConfig();
    config.settings.advisersMayRaise = false;
    installServer(complete(), { live: config, draft: null, versions: [] });
    renderScreen(<WizardHarness pages={makePages()} />);
    expect(((await screen.findByLabelText('Final rating')) as HTMLSelectElement).disabled).toBe(
      false,
    );
  });

  it('sends a confirmed politically exposed person for approval and reports a failed finalise', async () => {
    const api = installServer(
      complete({
        screening: run({
          hits: [
            makeHit({
              decision: 'confirmed',
              reason: 'Same person',
              decidedBy: 'Shawn Francisco',
              decidedAt: '2026-11-29T10:19:00.000Z',
            }),
          ],
        }),
      }),
    );
    api.finalise.mockRejectedValue(new Error('This report changed. Reload it.'));
    renderScreen(<WizardHarness pages={makePages()} />);

    expect(await screen.findByText(/politically exposed person confirmed/)).toBeDefined();
    expect(screen.getByText(/A politically exposed person is confirmed\./)).toBeDefined();
    fireEvent.click(screen.getByLabelText(/I have checked these results/));
    fireEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('This report changed. Reload it.'),
    );
  });
});
