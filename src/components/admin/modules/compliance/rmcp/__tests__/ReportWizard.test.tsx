import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import type { ReportPatch } from '../../api';
import { PageTitleContext } from '../../pageTitle';
import type { Person } from '../../subjects';
import { ReportWizard } from '../ReportWizard';
import { mergePatch } from '../wizard/useDraftSaver';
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

/** Every change sent to the draft so far, as one patch. */
const sent = (api: ReturnType<typeof installServer>): ReportPatch =>
  api.updateReport.mock.calls.reduce<ReportPatch>(
    (all, call) => mergePatch(all, call[1]) ?? all,
    {},
  );

const scorePanel = () => within(screen.getByRole('region', { name: 'Risk score so far' }));

beforeEach(() => {
  vi.clearAllMocks();
  allowed = ['view', 'create', 'edit', 'delete'];
  people = [makePerson()];
});

describe('ReportWizard', () => {
  it('names the report in the heading and the breadcrumb', async () => {
    installServer(makeReport());
    const setTitle = vi.fn();
    renderScreen(
      <PageTitleContext.Provider value={setTitle}>
        <WizardHarness pages={makePages()} />
      </PageTitleContext.Provider>,
    );

    expect(await screen.findByRole('heading', { level: 1, name: 'Thandi Nkosi' })).toBeDefined();
    expect(screen.getByText('RR-2026-0001')).toBeDefined();
    expect(screen.getByText('New client')).toBeDefined();
    expect(screen.getByText('RMCP version 1.0')).toBeDefined();
    expect(setTitle).toHaveBeenCalledWith('RR-2026-0001');
    for (const step of ['Risk questions', 'Identity', 'Screening', 'Adverse media']) {
      expect(screen.getAllByText(step).length).toBeGreaterThan(0);
    }
    expect(screen.queryByText(/is live now/)).toBeNull();
  });

  it('scores answers as they are chosen and saves them to the draft', async () => {
    const api = installServer(makeReport({ answers: { q3: 0 }, prefilled: ['q3'] }));
    renderScreen(<WizardHarness pages={makePages()} />);

    expect(await screen.findByText('1 of 13 answered.')).toBeDefined();
    expect(scorePanel().getByText('1 of 13 questions answered')).toBeDefined();
    expect(scorePanel().getByText('Low')).toBeDefined();
    expect(screen.getByText(/Counts 20% of the score/)).toBeDefined();
    // Points are shown on every answer.
    expect(screen.getAllByText('10 points').length).toBeGreaterThan(0);

    // The answer filled in from the profile says where it came from.
    expect(
      screen.getByText('From the profile (Profile: nationality). Check that it is still true.'),
    ).toBeDefined();

    fireEvent.click(screen.getByLabelText(/Self-employed professional/));
    expect(screen.getByText('2 of 13 answered.')).toBeDefined();
    expect(screen.getByText(/questions are still to answer/)).toBeDefined();

    // An "always High" answer says what it does and moves the rating at once.
    fireEvent.click(screen.getByLabelText(/Foreign politically exposed person/));
    expect(
      screen.getByText('This answer rates the person High whatever the total score.'),
    ).toBeDefined();
    expect(scorePanel().getByText('High')).toBeDefined();
    expect(scorePanel().getByText(/Rated High whatever the score/)).toBeDefined();

    // Changing the pre-filled answer clears its mark.
    fireEvent.click(screen.getByLabelText(/Permanent resident/));
    expect(screen.queryByText(/From the profile/)).toBeNull();

    await waitFor(() => expect(sent(api).answers).toEqual({ q1: 1, q2: 5, q3: 1 }));
    expect(api.updateReport.mock.calls[0][0]).toBe('r1');
    await waitFor(() => expect(screen.getByText('Saved to the draft.')).toBeDefined());
    expect(server.report.prefilled).toEqual([]);
  });

  it('marks answers carried over from the last report', async () => {
    installServer(makeReport({ answers: { q1: 0, q3: 0 }, prefilled: ['q1', 'q3'] }));
    renderScreen(<WizardHarness pages={makePages()} />);
    expect(
      (
        await screen.findAllByText(
          'Carried over from the last report. Check that it is still true.',
        )
      ).length,
    ).toBe(2);
    // Choosing the same answer again confirms it.
    fireEvent.click(screen.getByLabelText(/Salaried employee or pensioner/));
    expect(screen.getAllByText(/Carried over from the last report/).length).toBe(1);
  });

  it('moves between steps, remembers the step and lets finished steps be revisited', async () => {
    const api = installServer(makeReport());
    renderScreen(<WizardHarness pages={makePages()} />);

    fireEvent.click(await screen.findByRole('button', { name: /Next: Identity/ }));
    expect(await screen.findByText('Identity is verified by a person.')).toBeDefined();
    await waitFor(() => expect(sent(api).step).toBe(1));

    fireEvent.click(screen.getByRole('button', { name: /Next: Screening/ }));
    expect(await screen.findByText('Who will be screened')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByText('Identity is verified by a person.')).toBeDefined();

    // A finished step in the progress row is a button.
    fireEvent.click(screen.getByRole('button', { name: /Risk questions/ }));
    expect(screen.getByText('0 of 13 answered.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    await waitFor(() => expect(server.report.step).toBe(0));
  });

  it('opens on the step the draft had reached', async () => {
    installServer(makeReport({ step: 3 }));
    renderScreen(<WizardHarness pages={makePages()} />);
    expect(await screen.findByRole('button', { name: 'Run adverse media check' })).toBeDefined();
  });

  it('saves and closes, and stays open when the save fails', async () => {
    const api = installServer(makeReport());
    const pages = makePages();
    renderScreen(<WizardHarness pages={pages} />);

    fireEvent.click(await screen.findByLabelText(/Self-employed professional/));
    api.updateReport.mockRejectedValueOnce(new Error('The connection dropped.'));
    fireEvent.click(screen.getByRole('button', { name: 'Save and close' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The connection dropped.'));
    expect(pages.close).not.toHaveBeenCalled();
    expect(screen.getByText(/Not saved yet/)).toBeDefined();

    // The unsaved answer is sent again.
    fireEvent.click(screen.getByRole('button', { name: 'Save and close' }));
    await waitFor(() => expect(pages.close).toHaveBeenCalled());
    expect(server.report.answers).toEqual({ q1: 1 });
    expect(toast.success).toHaveBeenCalledWith('Draft saved');
  });

  it('saves before going back to the reports', async () => {
    installServer(makeReport());
    const pages = makePages();
    renderScreen(<WizardHarness pages={pages} />);
    fireEvent.click(await screen.findByLabelText(/Self-employed professional/));
    fireEvent.click(screen.getByRole('button', { name: 'Back to reports' }));
    await waitFor(() => expect(pages.close).toHaveBeenCalled());
    expect(server.report.answers).toEqual({ q1: 1 });
  });

  it('checks the ID number and records identity only when a person confirms it', async () => {
    const api = installServer(
      makeReport({
        step: 1,
        identity: {
          ...makeReport().identity,
          idNumber: '8001015009087',
          address: '12 Long Street',
        },
      }),
    );
    renderScreen(<WizardHarness pages={makePages()} />);

    // Honest about what is and is not checked.
    expect(
      await screen.findByText(/A Home Affairs photo check is not\s+connected yet/),
    ).toBeDefined();
    expect(screen.getByText(/It does not show that Home Affairs issued it/)).toBeDefined();

    // Details from the profile, with a way to the client record.
    expect(screen.getByRole('link', { name: /Open the client record/ }).getAttribute('href')).toBe(
      '/admin?module=clients&client=c1',
    );
    expect(screen.getByText('South African')).toBeDefined();
    expect(screen.getByText('12 Long Street, Cape Town')).toBeDefined();

    expect(screen.getByText('Well-formed ID number')).toBeDefined();
    expect(screen.getByText(/date of birth of 1 Jan 1980 and the holder as\s+male/)).toBeDefined();
    expect(screen.getByText('The date of birth matches the profile.')).toBeDefined();
    expect(screen.getByText('Not verified')).toBeDefined();

    const record = screen.getByRole('button', {
      name: 'Record identity as verified',
    }) as HTMLButtonElement;
    expect(record.disabled).toBe(true);
    expect(screen.getByText('Say which document you looked at.')).toBeDefined();

    fireEvent.change(screen.getByLabelText('Document you looked at'), {
      target: { value: 'Smart ID card' },
    });
    expect(screen.getByText('Tick both checks once you have done them.')).toBeDefined();
    fireEvent.click(screen.getByLabelText('I compared the photo on the document with the person'));
    fireEvent.click(screen.getByLabelText(/The names match/));
    expect(record.disabled).toBe(false);
    fireEvent.click(record);

    await waitFor(() =>
      expect(sent(api).identity).toEqual({
        documentSeen: 'Smart ID card',
        photoCompared: true,
        namesMatch: true,
        method: 'manual',
      }),
    );
    expect(
      await screen.findByText(/Verified by hand by Shawn Francisco on 29 Nov 2026/),
    ).toBeDefined();
    expect(screen.getByText('Verified')).toBeDefined();
    expect(screen.queryByText('Identity is not verified yet.')).toBeNull();

    // Unticking a check withdraws the confirmation.
    fireEvent.click(screen.getByLabelText('I compared the photo on the document with the person'));
    expect(screen.getByText('Not verified')).toBeDefined();
    await waitFor(() => expect(server.report.identity.method).toBe(''));
  });

  it('flags a bad ID number, a date of birth that differs, and handles passports and other documents', async () => {
    const api = installServer(makeReport({ step: 1 }));
    people = [makePerson({ dateOfBirth: '1979-05-05', proofOfAddressOnFile: true })];
    renderScreen(<WizardHarness pages={makePages()} />);

    const number = await screen.findByLabelText('South African ID number');
    expect(screen.getByText('Enter the ID or passport number.')).toBeDefined();
    fireEvent.change(number, { target: { value: '8001015009080' } });
    expect(screen.getByText('Not a valid ID number')).toBeDefined();

    fireEvent.change(number, { target: { value: '8001015009087' } });
    expect(
      screen.getByText(/The profile gives a different date of birth: 5 May 1979/),
    ).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Passport' }));
    expect(screen.getByLabelText('Passport number')).toBeDefined();
    expect(screen.queryByText('Well-formed ID number')).toBeNull();

    fireEvent.change(screen.getByLabelText('Document you looked at'), {
      target: { value: 'Other' },
    });
    fireEvent.change(screen.getByLabelText('Which document'), {
      target: { value: 'Refugee permit' },
    });

    expect(screen.getByText('Proof of residence on the profile')).toBeDefined();
    fireEvent.change(screen.getByLabelText('Proof of address'), {
      target: { value: 'Municipal account' },
    });
    fireEvent.click(screen.getByLabelText(/A copy is on file/));
    fireEvent.change(screen.getByLabelText('Home address'), { target: { value: '1 New Road' } });
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'Seen at the office' } });

    await waitFor(() =>
      expect(sent(api).identity).toEqual({
        idNumber: '8001015009087',
        idType: 'passport',
        documentSeen: 'Refugee permit',
        proofOfAddress: 'Municipal account, on file',
        address: '1 New Road',
        notes: 'Seen at the office',
      }),
    );
  });

  it('says when the profile behind the report is gone, and links staff to Personnel', async () => {
    installServer(makeReport({ step: 1, subjectId: 'gone' }));
    renderScreen(<WizardHarness pages={makePages()} />);
    expect(
      await screen.findByText(/The profile for Thandi Nkosi could not be found/),
    ).toBeDefined();
  });

  it('links a staff report to the Personnel record', async () => {
    people = [
      makePerson({
        id: 's1',
        kind: 'staff',
        name: 'Sam Staff',
        roleLabel: 'Paraplanner',
        idNumber: '',
      }),
    ];
    installServer(
      makeReport({ step: 1, subjectId: 's1', subjectKind: 'staff', subjectName: 'Sam Staff' }),
    );
    renderScreen(<WizardHarness pages={makePages()} />);
    expect(
      (await screen.findByRole('link', { name: /Open the staff record/ })).getAttribute('href'),
    ).toBe('/admin?module=personnel&person=s1');
    expect(screen.getByText('Paraplanner')).toBeDefined();
    expect(screen.getByText(/The staff record has no identity details yet/)).toBeDefined();
    expect(screen.getByText(/saved on the person’s Personnel record/)).toBeDefined();
    expect(
      screen.getByText(/Staff records hold no address, so the address is typed in/),
    ).toBeDefined();
  });

  it('shows the identity details a staff record holds, and still says the address is typed in', async () => {
    people = [
      makePerson({
        id: 's1',
        kind: 'staff',
        name: 'Sam Staff',
        roleLabel: 'Paraplanner',
        idNumber: '8001015009087',
        address: '',
      }),
    ];
    installServer(
      makeReport({
        step: 1,
        subjectId: 's1',
        subjectKind: 'staff',
        subjectName: 'Sam Staff',
        identity: { ...makeReport().identity, idNumber: '8001015009087' },
      }),
    );
    renderScreen(<WizardHarness pages={makePages()} />);
    expect(
      ((await screen.findByLabelText('South African ID number')) as HTMLInputElement).value,
    ).toBe('8001015009087');
    expect(screen.getByText('8001015009087')).toBeDefined();
    expect(screen.getByText('South African')).toBeDefined();
    expect(screen.queryByText(/has no identity details yet/)).toBeNull();
    expect(
      screen.getByText(/Staff records hold no address, so the address is typed in/),
    ).toBeDefined();
    expect(
      screen.getByText('Staff records hold no address. Type it in from the document.'),
    ).toBeDefined();
  });

  it('is read-only without the edit permission', async () => {
    allowed = ['view'];
    const api = installServer(makeReport());
    renderScreen(<WizardHarness pages={makePages()} />);

    expect(await screen.findByText('You can read this draft but not change it.')).toBeDefined();
    expect((screen.getByLabelText(/Self-employed professional/) as HTMLInputElement).disabled).toBe(
      true,
    );
    expect(screen.queryByRole('button', { name: 'Save and close' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Next: Identity/ }));
    expect(
      (screen.getByRole('button', { name: 'Record identity as verified' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Next: Screening/ }));
    expect(screen.queryByRole('button', { name: 'Run screening' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Next: Adverse media/ }));
    expect(screen.queryByRole('button', { name: 'Run adverse media check' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Next: Review and finalise/ }));
    expect(screen.queryByRole('button', { name: /Finalise report/ })).toBeNull();
    expect((screen.getByLabelText('Final rating') as HTMLSelectElement).disabled).toBe(true);
    expect(api.updateReport).not.toHaveBeenCalled();
  });

  it('says that the report was sent back, by whom and why, until it is sent again', async () => {
    const history = [
      { at: '2026-11-20T10:00:00Z', by: 'Tebogo Sithole', what: 'Sent for approval' },
      {
        at: '2026-11-21T10:00:00Z',
        by: 'Shawn Francisco',
        what: 'Sent back: The proof of address is missing.',
      },
    ];
    installServer(makeReport({ history }));
    const first = renderScreen(<WizardHarness pages={makePages()} />);
    expect(await screen.findByText('Sent back by Shawn Francisco on 21 Nov 2026.')).toBeDefined();
    expect(screen.getByText('The proof of address is missing.')).toBeDefined();
    first.unmount();

    installServer(makeReport({ history: history.slice(0, 1) }));
    renderScreen(<WizardHarness pages={makePages()} />);
    expect(await screen.findByRole('heading', { level: 1 })).toBeDefined();
    expect(screen.queryByText(/^Sent back by/)).toBeNull();
  });

  it('says when a newer RMCP version is live', async () => {
    installServer(makeReport({ rmcpVersion: '0.9' }));
    renderScreen(<WizardHarness pages={makePages()} />);
    expect(await screen.findByText('RMCP version 1.0 is live now.')).toBeDefined();
    expect(screen.getByText(/This report was started under version 0.9/)).toBeDefined();
  });

  it('cannot score a report before the RMCP is approved', async () => {
    installServer(makeReport(), { live: null, draft: liveConfig(), versions: [] });
    const pages = makePages();
    renderScreen(<ReportWizard report={makeReport()} pages={pages} />);
    expect(await screen.findByText('The RMCP has not been approved yet.')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Open the configuration' }));
    expect(pages.openRmcp).toHaveBeenCalledWith('config');
    fireEvent.click(screen.getByRole('button', { name: 'Back to reports' }));
    expect(pages.close).toHaveBeenCalled();
  });

  it('offers to try again when the RMCP does not load', async () => {
    const api = installServer(makeReport());
    api.rmcp.mockRejectedValueOnce(new Error('offline'));
    renderScreen(<ReportWizard report={makeReport()} pages={makePages()} />);
    expect(
      await screen.findByText('The RMCP this report is scored with could not be loaded.'),
    ).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Thandi Nkosi' })).toBeDefined();
  });

  describe('a confirmed sanctions match', () => {
    const stopped = () =>
      makeReport({
        status: 'stopped',
        step: 2,
        screening: {
          ranAt: '2026-11-27T08:00:00.000Z',
          ranBy: 'Shawn Francisco',
          lists: [],
          hits: [
            makeHit({
              id: 'h9',
              listType: 'sanctions',
              entryName: 'Thandi P. Nkosi',
              decision: 'confirmed',
              reason: 'Same date of birth and ID number',
              decidedBy: 'Shawn Francisco',
              decidedAt: '2026-11-27T09:00:00.000Z',
            }),
          ],
        },
      });

    it('shows what to do and who was told', async () => {
      const config = liveConfig();
      config.settings.complianceOfficer = 'Lerato Dlamini';
      installServer(stopped(), { live: config, draft: null, versions: [] });
      const pages = makePages();
      renderScreen(<WizardHarness pages={pages} />);

      expect(await screen.findByText('Stop. A sanctions match is confirmed.')).toBeDefined();
      expect(screen.getByText('Do not proceed.')).toBeDefined();
      expect(screen.getByText('Freeze.')).toBeDefined();
      // Five business days from Friday 27 November 2026.
      expect(
        screen.getByText(/section 28A of FICA within 5 business days.*by 4 Dec 2026/),
      ).toBeDefined();
      expect(screen.getByText('Do not tell the person.')).toBeDefined();
      expect(
        screen.getByText(/Whoever may approve reports gets a task and an email/),
      ).toBeDefined();
      expect(screen.getByText(/Do not wait for that: tell the compliance officer/)).toBeDefined();
      expect(screen.getByText(/Lerato Dlamini/)).toBeDefined();
      expect(screen.getByText(/Same date of birth and ID number/)).toBeDefined();
      // No wizard steps: the report cannot continue.
      expect(screen.queryByRole('button', { name: /Next:/ })).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Raise the FIC report in Registers' }));
      expect(pages.openRegister).toHaveBeenCalledWith('fic-reports');

      // Reopening is for the key individual only.
      expect(screen.queryByRole('button', { name: /reopen the decision/ })).toBeNull();
      expect(
        screen.getByText(/the key individual or compliance officer can\s+reopen/),
      ).toBeDefined();
    });

    it('counts the five business days from the South African day of the confirmation', async () => {
      const report = stopped();
      report.screening!.hits[0]!.decidedAt = '2026-11-16T23:30:00Z';
      installServer(report);
      renderScreen(<WizardHarness pages={makePages()} />);
      expect(await screen.findByText(/5 business days.*by 24 Nov 2026/)).toBeDefined();
    });

    it('lets an approver reopen a decision made in error', async () => {
      allowed = ['view', 'edit', 'approve'];
      const api = installServer(stopped());
      renderScreen(<WizardHarness pages={makePages()} />);

      fireEvent.click(
        await screen.findByRole('button', { name: /This was a mistake: reopen the decision/ }),
      );
      const dialog = await screen.findByRole('alertdialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Reopen the decision' }));

      await waitFor(() => expect(api.reopenHit).toHaveBeenCalledWith('r1', 'h9'));
      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith(
          'Decision reopened. The report is a draft again.',
        ),
      );
      // The report is a draft again, back on the screening step.
      expect(await screen.findByText('Needs your decision')).toBeDefined();
    });

    it('reports a failed reopen', async () => {
      allowed = ['view', 'approve'];
      const api = installServer(stopped());
      api.reopenHit.mockRejectedValue(new Error('This report is not stopped.'));
      renderScreen(<WizardHarness pages={makePages()} />);
      fireEvent.click(await screen.findByRole('button', { name: /reopen the decision/ }));
      fireEvent.click(
        within(await screen.findByRole('alertdialog')).getByRole('button', {
          name: 'Reopen the decision',
        }),
      );
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('This report is not stopped.'));
    });
  });
});
