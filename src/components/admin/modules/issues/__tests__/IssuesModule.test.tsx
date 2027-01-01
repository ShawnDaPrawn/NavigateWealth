/**
 * IssuesModule — render and interaction tests
 * ===========================================
 *
 * Covers the page an admin actually uses: the four view cards that switch the
 * list, search, the "needs attention" banner that only appears when something
 * needs escalating, and the review sheet's save.
 *
 * issues/api is mocked so no real HTTP calls are made.
 * renderWithQueryClient wraps the required QueryClientProvider (the component
 * calls useQueryClient to invalidate pending-counts queries).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within, renderWithQueryClient } from '@/test/utils';
import { summarizeQualityIssues } from '@/shared/quality/qualityIssues';
import { emptyIssueInsights } from '@/shared/quality/issueInsights';
import type { QualityIssue, QualityIssueSnapshot } from '../types';
import { BreadcrumbContext } from '../../../layout/page/breadcrumbContext';

vi.mock('@/components/admin/modules/issues/api', () => ({
  fetchQualityIssuesSnapshot: vi.fn(),
  runQualityIssueAutomation: vi.fn(),
  updateQualityIssueWorkflow: vi.fn(),
  createQualityIssueRemediationTask: vi.fn(),
  fetchIssueOverview: vi.fn(),
  fetchIssueInsights: vi.fn(),
  fetchIssueEvents: vi.fn(),
  fetchInboundFilters: vi.fn(),
  createInboundFilter: vi.fn(),
  deleteInboundFilter: vi.fn(),
  searchIssueEvents: vi.fn(),
  mergeQualityIssue: vi.fn(),
  unmergeQualityIssue: vi.fn(),
}));

/** Whether the reader has To-Do. */
const may = vi.hoisted(() => ({ useTasks: true }));
vi.mock('../../personnel/shell', () => ({
  useCurrentUserPermissions: () => ({ canDo: () => may.useTasks }),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import {
  fetchInboundFilters,
  fetchIssueEvents,
  fetchIssueInsights,
  fetchIssueOverview,
  fetchQualityIssuesSnapshot,
  mergeQualityIssue,
  runQualityIssueAutomation,
  searchIssueEvents,
  updateQualityIssueWorkflow,
} from '@/components/admin/modules/issues/api';
import { IssuesModule } from '../IssuesModule';
import { MemoryRouter } from 'react-router';

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

let sequence = 0;
function makeIssue(overrides: Partial<QualityIssue> = {}): QualityIssue {
  sequence += 1;
  return {
    id: `issue-${sequence}`,
    fingerprint: `fp-${sequence}`,
    source: 'runtime-client',
    category: 'runtime',
    priority: 'medium',
    severity: 'error',
    status: 'open',
    title: `Issue ${sequence}`,
    // A stored summary keeps the stored title; without one, runtime issues
    // are relabelled from their message by shared/quality/issueLabels.
    summary: 'Something failed.',
    message: 'Something failed',
    firstSeenAt: hoursAgo(1),
    lastSeenAt: hoursAgo(1),
    occurrences: 1,
    ...overrides,
  };
}

function makeSnapshot(issues: QualityIssue[]): QualityIssueSnapshot {
  return {
    generatedAt: hoursAgo(1),
    branch: '368/merge',
    issues,
    summary: summarizeQualityIssues(issues),
  };
}

const calendarCrash = makeIssue({
  title: 'Calendar crashed',
  summary: 'The calendar crashed while loading events.',
  area: 'Admin · Calendar',
});
const policiesError = makeIssue({
  title: 'Policies request failed',
  source: 'runtime-server',
  priority: 'high',
  ownerName: 'Shawn',
  status: 'acknowledged',
});
const fixedBug = makeIssue({
  title: 'Old date bug',
  status: 'resolved',
  resolutionEvidence: 'PR #340',
});

beforeEach(() => {
  vi.clearAllMocks();
  may.useTasks = true;
  vi.mocked(fetchQualityIssuesSnapshot).mockResolvedValue(
    makeSnapshot([calendarCrash, policiesError, fixedBug]),
  );
  vi.mocked(fetchIssueOverview).mockResolvedValue({});
  vi.mocked(fetchIssueInsights).mockResolvedValue(emptyIssueInsights());
  vi.mocked(fetchIssueEvents).mockResolvedValue({ events: [] });
  vi.mocked(searchIssueEvents).mockResolvedValue({ matches: {}, truncated: false });
});

async function renderLoaded() {
  renderWithQueryClient(
    <MemoryRouter>
      <IssuesModule />
    </MemoryRouter>,
  );
  await screen.findByRole('heading', { name: /Unresolved issues/ });
}

describe('IssuesModule', () => {
  it('shows the heading, where the report came from, and the unresolved list first', async () => {
    await renderLoaded();

    expect(screen.getByRole('heading', { name: 'Issue Manager' })).toBeTruthy();
    expect(screen.getByText('PR #368')).toBeTruthy();
    expect(screen.getByText('Calendar crashed')).toBeTruthy();
    expect(screen.getByText('Policies request failed')).toBeTruthy();
    expect(screen.queryByText('Old date bug')).toBeNull();
  });

  it('shows the views as tabs with counts that match the list each opens', async () => {
    await renderLoaded();

    const tabs = screen.getByRole('tablist', { name: 'Issue views' });
    const unresolved = within(tabs).getByRole('tab', { name: /^Unresolved/ });
    const unassigned = within(tabs).getByRole('tab', { name: /^Unassigned/ });
    const resolved = within(tabs).getByRole('tab', { name: /^Resolved/ });

    expect(unresolved.getAttribute('aria-selected')).toBe('true');
    expect(within(unresolved).getByText('2')).toBeTruthy();
    expect(within(unassigned).getByText('1')).toBeTruthy();
    expect(within(resolved).getByText('1')).toBeTruthy();
    // The active view's caption sits under the tabs.
    expect(screen.getByText('Open or acknowledged')).toBeTruthy();

    fireEvent.mouseDown(resolved);

    await waitFor(() => expect(resolved.getAttribute('aria-selected')).toBe('true'));
    expect(screen.getByRole('heading', { name: /Resolved issues/ })).toBeTruthy();
    expect(screen.getByText('Old date bug')).toBeTruthy();
    expect(screen.queryByText('Calendar crashed')).toBeNull();
  });

  it('keeps the source and priority filters in the address', async () => {
    renderWithQueryClient(
      <MemoryRouter initialEntries={['/admin?module=issues&priority=critical']}>
        <IssuesModule />
      </MemoryRouter>,
    );
    expect(await screen.findByText('No issues match your filters')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]);
    expect(await screen.findByText('Calendar crashed')).toBeTruthy();
  });

  it('filters the list by search and offers to clear it when nothing matches', async () => {
    await renderLoaded();

    const search = screen.getByRole('textbox', { name: 'Search issues and their events' });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: 'calendar' } });

    expect(screen.getByText('Calendar crashed')).toBeTruthy();
    expect(screen.queryByText('Policies request failed')).toBeNull();

    // Nothing on the issues themselves matches; the events are asked before
    // the list says there is nothing.
    fireEvent.change(search, { target: { value: 'nothing like this' } });
    expect(screen.getByText('Searching events…')).toBeTruthy();
    expect(screen.queryByText('No issues match your filters')).toBeNull();
    expect(await screen.findByText('No issues match your filters')).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]);
    expect(screen.getByText('Calendar crashed')).toBeTruthy();
    expect(screen.getByText('Policies request failed')).toBeTruthy();
  });

  it('shows no attention banner when nothing needs escalating', async () => {
    await renderLoaded();

    expect(screen.queryByText(/need(s)? attention/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Create .* task/ })).toBeNull();
  });

  it('names what needs escalating and creates the missing tasks on request', async () => {
    const critical = makeIssue({ title: 'Payments down', priority: 'critical' });
    const snapshot = makeSnapshot([critical, calendarCrash]);
    vi.mocked(fetchQualityIssuesSnapshot).mockResolvedValue(snapshot);
    vi.mocked(runQualityIssueAutomation).mockResolvedValue({
      automation: {
        runAt: new Date().toISOString(),
        runBy: 'admin',
        activeAlerts: 1,
        criticalAlerts: 1,
        tasksCreated: 1,
        tasksLinked: 1,
        alerts: [],
      },
      snapshot: makeSnapshot([{ ...critical, linkedTaskId: 'task-1' }, calendarCrash]),
    });

    await renderLoaded();

    expect(screen.getByText(/1 issue needs attention/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Create 1 task' }));

    await waitFor(() => expect(runQualityIssueAutomation).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Each one already has a remediation task/)).toBeTruthy();
  });

  it('opens the task of an issue, not the whole board', async () => {
    vi.mocked(fetchQualityIssuesSnapshot).mockResolvedValue(
      makeSnapshot([{ ...calendarCrash, linkedTaskId: 'task-1' }]),
    );
    await renderLoaded();
    const task = '/admin?module=tasks&task=task-1';
    const fromTheList = screen.getByRole('link', { name: 'Task linked' });
    expect(fromTheList.getAttribute('href')).toBe(task);
    fireEvent.click(screen.getByRole('button', { name: 'Calendar crashed' }));
    const link = await screen.findByRole('link', { name: 'View linked task' });
    expect(link.getAttribute('href')).toBe(task);
  });

  it.each([
    ['a new issue', undefined, 'Create remediation task'],
    ['an issue with a task', 'task-1', 'View linked task'],
  ])('offers the task of %s only to those who have To-Do', async (_, linkedTaskId, offer) => {
    vi.mocked(fetchQualityIssuesSnapshot).mockResolvedValue(
      makeSnapshot([{ ...calendarCrash, linkedTaskId }]),
    );
    for (const useTasks of [true, false]) {
      may.useTasks = useTasks;
      await renderLoaded();
      expect(screen.queryByText('Task linked') !== null).toBe(useTasks && !!linkedTaskId);
      fireEvent.click(screen.getByRole('button', { name: 'Calendar crashed' }));
      expect(await screen.findByRole('button', { name: 'Save changes' })).toBeTruthy();
      expect(screen.queryByText(offer) !== null).toBe(useTasks);
      cleanup();
    }
  });

  it('opens an issue and saves the owner from the review sheet', async () => {
    vi.mocked(updateQualityIssueWorkflow).mockResolvedValue({
      fingerprint: calendarCrash.fingerprint,
      status: 'open',
      ownerName: 'Thandi',
    });

    await renderLoaded();

    fireEvent.click(screen.getByRole('button', { name: 'Calendar crashed' }));
    const sheet = (await screen.findByRole('button', { name: 'Back to issues' }))
      .parentElement as HTMLElement;
    expect(within(sheet).getByText('The calendar crashed while loading events.')).toBeTruthy();

    const save = within(sheet).getByRole('button', { name: 'Save changes' });
    expect(save.hasAttribute('disabled')).toBe(true);

    fireEvent.change(within(sheet).getByLabelText('Owner'), { target: { value: ' Thandi ' } });
    expect(save.hasAttribute('disabled')).toBe(false);
    fireEvent.click(save);

    await waitFor(() =>
      expect(updateQualityIssueWorkflow).toHaveBeenCalledWith({
        fingerprint: calendarCrash.fingerprint,
        status: 'open',
        ownerName: 'Thandi',
        statusNote: null,
        resolutionEvidence: null,
      }),
    );
  });

  it('shows how often each issue happened lately, and where in the code', async () => {
    vi.mocked(fetchIssueOverview).mockResolvedValue({
      [calendarCrash.fingerprint]: {
        events24h: 3,
        events14d: 5,
        users: 2,
        daily: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 3],
        culprit: 'src/components/Calendar.tsx:42 in loadEvents',
      },
    });

    await renderLoaded();

    expect(
      await screen.findByRole('img', {
        name: '5 events in the last 14 days, 3 in the last 24 hours',
      }),
    ).toBeTruthy();
    expect(screen.getByText('src/components/Calendar.tsx:42 in loadEvents')).toBeTruthy();
    // Issues with no recent event get no chart, not an empty one.
    expect(screen.getAllByRole('img', { name: /in the last 14 days/ })).toHaveLength(1);
  });

  it('still lists the issues when the activity count fails', async () => {
    vi.mocked(fetchIssueOverview).mockRejectedValue(new Error('count failed'));

    await renderLoaded();

    expect(screen.getByRole('button', { name: 'Calendar crashed' })).toBeTruthy();
    expect(screen.queryByRole('img', { name: /in the last 14 days/ })).toBeNull();
  });

  it('can hold a resolved issue closed until the next release', async () => {
    vi.mocked(updateQualityIssueWorkflow).mockResolvedValue({
      fingerprint: calendarCrash.fingerprint,
      status: 'resolved',
      resolvedInNextRelease: true,
    });

    await renderLoaded();

    fireEvent.click(screen.getByRole('button', { name: 'Calendar crashed' }));
    const sheet = (await screen.findByRole('button', { name: 'Back to issues' }))
      .parentElement as HTMLElement;
    expect(within(sheet).queryByLabelText('The fix ships with the next release')).toBeNull();

    fireEvent.click(within(sheet).getByRole('radio', { name: 'Resolved' }));
    fireEvent.click(within(sheet).getByLabelText('The fix ships with the next release'));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));

    await waitFor(() =>
      expect(updateQualityIssueWorkflow).toHaveBeenCalledWith({
        fingerprint: calendarCrash.fingerprint,
        status: 'resolved',
        ownerName: null,
        statusNote: null,
        resolutionEvidence: null,
        resolvedInNextRelease: true,
      }),
    );
  });

  it('says nothing about the release when a resolved issue only has its note edited', async () => {
    const fixed = makeIssue({ title: 'Fixed crash', status: 'resolved' });
    vi.mocked(fetchQualityIssuesSnapshot).mockResolvedValue(makeSnapshot([fixed]));
    vi.mocked(updateQualityIssueWorkflow).mockResolvedValue({
      fingerprint: fixed.fingerprint,
      status: 'resolved',
    });

    renderWithQueryClient(
      <MemoryRouter initialEntries={['/admin?module=issues&view=resolved']}>
        <IssuesModule />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Fixed crash' }));
    const sheet = (await screen.findByRole('button', { name: 'Back to issues' }))
      .parentElement as HTMLElement;

    fireEvent.change(within(sheet).getByLabelText('Note'), { target: { value: 'Fixed in #606' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));

    // Sending the unticked box here would tell the server to move the fix to
    // the newest release, and an older build could then never reopen the issue.
    await waitFor(() =>
      expect(updateQualityIssueWorkflow).toHaveBeenCalledWith({
        fingerprint: fixed.fingerprint,
        status: 'resolved',
        ownerName: null,
        statusNote: 'Fixed in #606',
        resolutionEvidence: null,
      }),
    );
  });

  it('says so when the next-release box is unticked on a resolved issue', async () => {
    const waiting = makeIssue({
      title: 'Waiting crash',
      status: 'resolved',
      resolvedInNextRelease: true,
    });
    vi.mocked(fetchQualityIssuesSnapshot).mockResolvedValue(makeSnapshot([waiting]));
    vi.mocked(updateQualityIssueWorkflow).mockResolvedValue({
      fingerprint: waiting.fingerprint,
      status: 'resolved',
    });

    renderWithQueryClient(
      <MemoryRouter initialEntries={['/admin?module=issues&view=resolved']}>
        <IssuesModule />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Waiting crash' }));
    const sheet = (await screen.findByRole('button', { name: 'Back to issues' }))
      .parentElement as HTMLElement;

    fireEvent.click(within(sheet).getByLabelText('The fix ships with the next release'));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));

    await waitFor(() =>
      expect(updateQualityIssueWorkflow).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'resolved', resolvedInNextRelease: false }),
      ),
    );
  });

  it('ignores an issue until it has happened ten more times', async () => {
    vi.mocked(updateQualityIssueWorkflow).mockResolvedValue({
      fingerprint: calendarCrash.fingerprint,
      status: 'ignored',
      ignoreUntilOccurrences: calendarCrash.occurrences + 10,
    });

    await renderLoaded();

    fireEvent.click(screen.getByRole('button', { name: 'Calendar crashed' }));
    const sheet = (await screen.findByRole('button', { name: 'Back to issues' }))
      .parentElement as HTMLElement;
    expect(within(sheet).queryByText('Bring it back')).toBeNull();

    fireEvent.click(within(sheet).getByRole('radio', { name: 'Ignored' }));
    fireEvent.click(
      within(sheet).getByRole('radio', { name: 'When it has happened 10 more times' }),
    );
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));

    await waitFor(() =>
      expect(updateQualityIssueWorkflow).toHaveBeenCalledWith({
        fingerprint: calendarCrash.fingerprint,
        status: 'ignored',
        ownerName: null,
        statusNote: null,
        resolutionEvidence: null,
        ignoreUntilAt: null,
        ignoreUntilOccurrences: calendarCrash.occurrences + 10,
      }),
    );
  });

  it('opens the Filters page from the list and comes back', async () => {
    vi.mocked(fetchInboundFilters).mockResolvedValue([]);
    await renderLoaded();

    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    expect(await screen.findByText('No filters')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Calendar crashed' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Back to issues' }));
    expect(await screen.findByRole('button', { name: 'Calendar crashed' })).toBeTruthy();
  });

  it('lists ignored issues under their own tab and nowhere else', async () => {
    const ignored = makeIssue({ title: 'Third-party widget failed', status: 'ignored' });
    vi.mocked(fetchQualityIssuesSnapshot).mockResolvedValue(makeSnapshot([calendarCrash, ignored]));

    await renderLoaded();

    expect(screen.queryByRole('button', { name: 'Third-party widget failed' })).toBeNull();
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Ignored/ }));
    expect(await screen.findByRole('button', { name: 'Third-party widget failed' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Calendar crashed' })).toBeNull();
  });

  it('finds an issue through its events, and says how many matched', async () => {
    vi.mocked(searchIssueEvents).mockResolvedValue({
      matches: { [policiesError.fingerprint]: { events: 2 } },
      truncated: false,
    });
    await renderLoaded();

    const search = screen.getByRole('textbox', { name: 'Search issues and their events' });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: 'Safari' } });

    // "Safari" is nowhere on either issue; only the events know the browser.
    expect(await screen.findByText('2 events match your search')).toBeTruthy();
    expect(screen.getByText('Policies request failed')).toBeTruthy();
    expect(screen.queryByText('Calendar crashed')).toBeNull();
    expect(screen.queryByText('Searching events…')).toBeNull();
    expect(screen.queryByText(/more issues than one search can show/)).toBeNull();
    expect(searchIssueEvents).toHaveBeenCalledWith('safari');
  });

  it('says so when the search matched more issues than it could name', async () => {
    vi.mocked(searchIssueEvents).mockResolvedValue({
      matches: { [policiesError.fingerprint]: { events: 2 } },
      truncated: true,
    });
    await renderLoaded();

    const search = screen.getByRole('textbox', { name: 'Search issues and their events' });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: 'Safari' } });

    expect(await screen.findByText('2 events match your search')).toBeTruthy();
    expect(screen.getByText(/more issues than one search can show/)).toBeTruthy();
  });

  it('does not say nothing matches when the answer that came back was cut short', async () => {
    // The 200 issues named are all in other views, so this one is empty. An
    // older issue here may match too: the screen must not rule it out.
    vi.mocked(searchIssueEvents).mockResolvedValue({
      matches: { 'runtime-client:somewhere-else': { events: 4 } },
      truncated: true,
    });
    await renderLoaded();

    const search = screen.getByRole('textbox', { name: 'Search issues and their events' });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: 'Safari' } });

    expect(await screen.findByText(/more issues than one search can show/)).toBeTruthy();
    expect(screen.getByText('No issue shown here matches')).toBeTruthy();
    expect(screen.queryByText('No issues match your filters')).toBeNull();
  });

  it('keeps the issues whose own text matches when the events cannot be searched', async () => {
    vi.mocked(searchIssueEvents).mockRejectedValue(new Error('search failed'));
    await renderLoaded();

    const search = screen.getByRole('textbox', { name: 'Search issues and their events' });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: 'calendar' } });

    expect(await screen.findByText(/The events could not be searched/)).toBeTruthy();
    expect(screen.getByText('Calendar crashed')).toBeTruthy();
  });

  it('does not search the events for a word too short to mean anything', async () => {
    await renderLoaded();

    const search = screen.getByRole('textbox', { name: 'Search issues and their events' });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: 'ca' } });

    expect(screen.getByText('Calendar crashed')).toBeTruthy();
    expect(screen.queryByText('Searching events…')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(searchIssueEvents).not.toHaveBeenCalled();
  });

  it('merges an issue into another, then shows the one it was merged into', async () => {
    vi.mocked(mergeQualityIssue).mockResolvedValue(policiesError.fingerprint);
    await renderLoaded();

    fireEvent.click(screen.getByRole('button', { name: 'Calendar crashed' }));
    await screen.findByRole('heading', { level: 1, name: 'Calendar crashed' });
    fireEvent.click(screen.getByRole('button', { name: 'Merge into another issue' }));
    // What the list answers with once the two are one issue.
    vi.mocked(fetchQualityIssuesSnapshot).mockResolvedValue(
      makeSnapshot([
        {
          ...policiesError,
          occurrences: 2,
          mergedIssues: [
            {
              fingerprint: calendarCrash.fingerprint,
              source: calendarCrash.source,
              title: calendarCrash.title,
              message: calendarCrash.message,
              summary: calendarCrash.summary,
              occurrences: 1,
              lastSeenAt: calendarCrash.lastSeenAt,
            },
          ],
        },
        fixedBug,
      ]),
    );
    fireEvent.click(screen.getByRole('button', { name: /Policies request failed/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Merge issues' }));

    await waitFor(() =>
      expect(mergeQualityIssue).toHaveBeenCalledWith(
        calendarCrash.fingerprint,
        policiesError.fingerprint,
      ),
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Policies request failed' }),
    ).toBeTruthy();
    // The merged issue is now listed on that page, with a way back.
    expect(await screen.findByRole('button', { name: 'Unmerge Calendar crashed' })).toBeTruthy();
    expect(fetchQualityIssuesSnapshot).toHaveBeenCalledTimes(2);
  });

  it('says on the list that an issue includes merged ones', async () => {
    vi.mocked(fetchQualityIssuesSnapshot).mockResolvedValue(
      makeSnapshot([
        {
          ...policiesError,
          mergedIssues: [
            {
              fingerprint: 'fp-merged',
              source: 'runtime-client',
              title: 'Same fault, other wording',
              message: 'x',
              occurrences: 1,
              lastSeenAt: hoursAgo(2),
            },
          ],
        },
      ]),
    );
    await renderLoaded();
    expect(screen.getByText('Includes 1 merged issue')).toBeTruthy();
  });

  it('shows activity and releases only for errors caught while the app runs', async () => {
    const auditFinding = makeIssue({ title: 'Vulnerable package', source: 'audit' });
    vi.mocked(fetchQualityIssuesSnapshot).mockResolvedValue(makeSnapshot([auditFinding]));

    await renderLoaded();

    fireEvent.click(screen.getByRole('button', { name: 'Vulnerable package' }));
    const sheet = (await screen.findByRole('button', { name: 'Back to issues' }))
      .parentElement as HTMLElement;
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Resolved' }));

    expect(within(sheet).queryByLabelText('The fix ships with the next release')).toBeNull();
    expect(fetchIssueInsights).not.toHaveBeenCalled();
  });

  it('asks for evidence only once an issue is being resolved', async () => {
    await renderLoaded();

    fireEvent.click(screen.getByRole('button', { name: 'Calendar crashed' }));
    const sheet = (await screen.findByRole('button', { name: 'Back to issues' }))
      .parentElement as HTMLElement;
    expect(within(sheet).queryByLabelText(/How do you know it's fixed/)).toBeNull();

    fireEvent.click(within(sheet).getByRole('radio', { name: 'Resolved' }));
    expect(within(sheet).getByLabelText(/How do you know it's fixed/)).toBeTruthy();
  });

  it('keeps drafted evidence visible after switching away from Resolved', async () => {
    await renderLoaded();

    fireEvent.click(screen.getByRole('button', { name: 'Calendar crashed' }));
    const sheet = (await screen.findByRole('button', { name: 'Back to issues' }))
      .parentElement as HTMLElement;
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Resolved' }));
    fireEvent.change(within(sheet).getByLabelText(/How do you know it's fixed/), {
      target: { value: 'PR #380' },
    });

    // The draft is still saved with the issue, so it must not vanish from view.
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Open' }));
    const evidence = within(sheet).getByLabelText(/How do you know it's fixed/);
    expect((evidence as HTMLTextAreaElement).value).toBe('PR #380');
  });

  it('explains a failed load and offers a retry', async () => {
    vi.mocked(fetchQualityIssuesSnapshot).mockRejectedValueOnce(new Error('Gateway timeout'));

    renderWithQueryClient(
      <MemoryRouter>
        <IssuesModule />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Couldn't load issues")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show details' }));
    expect(screen.getByText('Gateway timeout')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: /Unresolved issues/ })).toBeTruthy();
  });

  it('opens an issue as a page with its own address, and goes back to the list', async () => {
    await renderLoaded();
    fireEvent.click(screen.getByRole('button', { name: 'Calendar crashed' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Calendar crashed' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Issue Manager' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to issues' }));
    expect(await screen.findByRole('heading', { name: /Unresolved issues/ })).toBeTruthy();
  });

  it('opens the issue named in the address', async () => {
    renderWithQueryClient(
      <MemoryRouter initialEntries={[`/admin?module=issues&issue=${calendarCrash.fingerprint}`]}>
        <IssuesModule />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Calendar crashed' })).toBeTruthy();
  });

  it('sets the top-bar breadcrumb to the view', async () => {
    const setTrail = vi.fn();
    renderWithQueryClient(
      <BreadcrumbContext.Provider value={{ trail: [], setTrail }}>
        <MemoryRouter initialEntries={['/admin?module=issues&view=overdue']}>
          <IssuesModule />
        </MemoryRouter>
      </BreadcrumbContext.Provider>,
    );
    await waitFor(() => expect(setTrail).toHaveBeenLastCalledWith([{ label: 'Overdue' }]));
  });

  it('names the Filters page in the breadcrumb, which is its only title on a phone', async () => {
    vi.mocked(fetchInboundFilters).mockResolvedValue([]);
    const setTrail = vi.fn();
    renderWithQueryClient(
      <BreadcrumbContext.Provider value={{ trail: [], setTrail }}>
        <MemoryRouter initialEntries={['/admin?module=issues&page=filters']}>
          <IssuesModule />
        </MemoryRouter>
      </BreadcrumbContext.Provider>,
    );
    await waitFor(() => expect(setTrail).toHaveBeenLastCalledWith([{ label: 'Filters' }]));
  });
});
