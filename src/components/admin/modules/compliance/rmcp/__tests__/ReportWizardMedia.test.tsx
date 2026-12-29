/** The wizard's adverse media step: searched by the AI, searched by hand, or skipped. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import {
  emptyAdverseMedia,
  type AdverseMedia,
  type MediaFinding,
} from '../../../../../../shared/compliance';
import type { Person } from '../../subjects';
import { allAnswers, makePages, makePerson, makeReport, renderScreen } from './reportFixtures';
import { WizardHarness } from './wizardHarness';
import { installServer, server } from './wizardServer';

let people: Person[] = [];

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../personnel', () => ({
  useCurrentUserPermissions: () => ({
    isSuperAdmin: false,
    canDo: () => true,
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

const scorePanel = () => within(screen.getByRole('region', { name: 'Risk score so far' }));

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

beforeEach(() => {
  vi.clearAllMocks();
  people = [makePerson()];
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

    fireEvent.click(results.getAllByRole('button', { name: /^Relevant: / })[0]);
    await waitFor(() => expect(api.decideFinding).toHaveBeenCalledWith('r1', 'f1', 'relevant'));
    expect(await screen.findByText('A relevant result raises the rating to High.')).toBeDefined();
    expect(scorePanel().getByText('High')).toBeDefined();
    expect(results.getByText(/Marked relevant by Shawn Francisco/)).toBeDefined();

    fireEvent.click(results.getByRole('button', { name: /^Change decision: / }));
    await waitFor(() => expect(api.decideFinding).toHaveBeenCalledWith('r1', 'f1', ''));
    await waitFor(() =>
      expect(screen.queryByText('A relevant result raises the rating to High.')).toBeNull(),
    );
    fireEvent.click(results.getAllByRole('button', { name: /^Dismiss: / })[1]);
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

  const byHand = async (found: string | null, words: string) => {
    fireEvent.click(await screen.findByRole('button', { name: 'I searched by hand' }));
    const form = within(screen.getByRole('group', { name: /What did you find about/ }));
    if (found) fireEvent.click(form.getByRole('radio', { name: found }));
    fireEvent.change(screen.getByLabelText('What you searched, and what it says'), {
      target: { value: words },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Record my search' }));
  };

  it('records a search done by hand that found nothing', async () => {
    const api = installServer(makeReport({ step: 3, answers: allAnswers() }));
    renderScreen(<WizardHarness pages={makePages()} />);

    await byHand('Nothing adverse', 'Google and News24');
    await waitFor(() =>
      expect(api.adverseMedia).toHaveBeenCalledWith('r1', {
        action: 'manual',
        outcome: 'clear',
        reason: 'Google and News24',
      }),
    );
    expect(await screen.findByText(/Searched by hand by Shawn Francisco/)).toBeDefined();
    expect(screen.getByText('Google and News24')).toBeDefined();
    expect(screen.getByText('Nothing adverse')).toBeDefined();
    expect(screen.getByText('Your own search is the record.')).toBeDefined();
  });

  it('raises the rating when a search done by hand found something', async () => {
    installServer(makeReport({ step: 3, answers: allAnswers() }));
    renderScreen(<WizardHarness pages={makePages()} />);

    await byHand(
      'Something relevant: this raises the rating to High',
      'News24: convicted of fraud in 2024',
    );
    expect(await screen.findByText('1 relevant result')).toBeDefined();
    expect(screen.getByText('A relevant result raises the rating to High.')).toBeDefined();
    expect(screen.queryByText('Nothing adverse')).toBeNull();
    // The words stand once, with the result they belong to.
    expect(screen.getAllByText('News24: convicted of fraud in 2024')).toHaveLength(1);
    expect(screen.getByText('Found by hand')).toBeDefined();
    expect(screen.getByText(/Marked relevant by Shawn Francisco/)).toBeDefined();
  });

  it('asks what was found, and does not decide it for the person', async () => {
    const api = installServer(makeReport({ step: 3, answers: allAnswers() }));
    renderScreen(<WizardHarness pages={makePages()} />);

    await byHand(null, 'Google and News24');
    expect(screen.getByText('Say whether you found anything.')).toBeDefined();
    expect(api.adverseMedia).not.toHaveBeenCalled();
    // What was typed is still there.
    expect(screen.getByLabelText('What you searched, and what it says')).toHaveProperty(
      'value',
      'Google and News24',
    );
  });

  it('claims nothing for a search from before that was asked', async () => {
    installServer(
      makeReport({
        step: 4,
        answers: allAnswers(),
        adverseMedia: {
          ...emptyAdverseMedia(),
          status: 'done',
          skipReason: 'Searched by hand: one judgment for debt',
          ranBy: 'Shawn Francisco',
          ranAt: '2026-11-29T10:21:00.000Z',
        },
      }),
    );
    renderScreen(<WizardHarness pages={makePages()} />);
    expect(await screen.findByText('Searched by hand: one judgment for debt')).toBeDefined();
    expect(screen.getByText('Searched by hand')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Edit adverse media' }));
    expect(await screen.findByText('one judgment for debt')).toBeDefined();
    expect(screen.queryByText('Nothing adverse')).toBeNull();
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
