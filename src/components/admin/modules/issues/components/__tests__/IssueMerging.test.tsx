/**
 * IssueMerging — merging one issue into another from its page, and undoing it.
 *
 * issues/api is mocked: no HTTP.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import type { QualityIssue } from '../../types';
import type { IssueOverview } from '@/shared/quality/issueInsights';

vi.mock('@/components/admin/modules/issues/api', () => ({
  mergeQualityIssue: vi.fn(),
  unmergeQualityIssue: vi.fn(),
}));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { toast } from 'sonner';
import { mergeQualityIssue, unmergeQualityIssue } from '@/components/admin/modules/issues/api';
import { IssueMerging } from '../IssueMerging';
import { mergeCandidates } from '../../issueMerging';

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
    summary: 'Something failed.',
    message: 'Something failed',
    firstSeenAt: '2026-12-01T08:00:00Z',
    lastSeenAt: '2026-12-06T10:00:00Z',
    occurrences: 1,
    ...overrides,
  };
}

const safari = makeIssue({ title: 'undefined is not an object', occurrences: 6 });
const chrome = makeIssue({
  title: 'Cannot read properties of undefined',
  occurrences: 4,
  lastSeenAt: '2026-12-05T10:00:00Z',
});
const server = makeIssue({ title: 'Policies request failed', source: 'runtime-server' });
const audit = makeIssue({ title: 'Vulnerable package', source: 'audit', category: 'security' });
const everything = [safari, chrome, server, audit];

const onMerged = vi.fn();
const onUnmerged = vi.fn();

function renderFor(issue: QualityIssue, issues = everything, overview?: IssueOverview) {
  return renderWithQueryClient(
    <IssueMerging
      issue={issue}
      issues={issues}
      overview={overview}
      onMerged={onMerged}
      onUnmerged={onUnmerged}
    />,
  );
}

const pointingAt = (culprit: string) => ({
  events24h: 1,
  events14d: 1,
  users: 0,
  daily: Array.from({ length: 14 }, () => 0),
  culprit,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('mergeCandidates', () => {
  it('offers the other errors caught while the app runs, seen most recently first', () => {
    expect(mergeCandidates(safari, everything, '').map((issue) => issue.title)).toEqual([
      'Policies request failed',
      'Cannot read properties of undefined',
    ]);
  });

  it('narrows to the issues that contain every word typed', () => {
    expect(mergeCandidates(safari, everything, 'READ undefined').map((i) => i.title)).toEqual([
      'Cannot read properties of undefined',
    ]);
    expect(mergeCandidates(safari, everything, 'nothing like it')).toEqual([]);
  });
});

describe('IssueMerging', () => {
  it('shows nothing for a finding that is not an error caught while the app runs', () => {
    const { container } = renderFor(audit);
    expect(container.textContent).toBe('');
  });

  it('merges this issue into the one chosen, after asking', async () => {
    vi.mocked(mergeQualityIssue).mockResolvedValue(chrome.fingerprint);
    renderFor(safari);

    fireEvent.click(screen.getByRole('button', { name: 'Merge into another issue…' }));
    fireEvent.change(screen.getByLabelText('Merge into'), { target: { value: 'cannot read' } });
    expect(screen.queryByRole('button', { name: /Policies request failed/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Cannot read properties of undefined/ }));

    // Choosing is not merging: nothing is sent until it is confirmed.
    expect(mergeQualityIssue).not.toHaveBeenCalled();
    expect(screen.getByText(/keeps its own status, owner and notes/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Merge issues' }));

    await waitFor(() =>
      expect(mergeQualityIssue).toHaveBeenCalledWith(safari.fingerprint, chrome.fingerprint),
    );
    await waitFor(() => expect(onMerged).toHaveBeenCalledWith(chrome.fingerprint));
    expect(toast.success).toHaveBeenCalledWith('Issues merged');
  });

  it('lets the choice be changed or dropped before anything is merged', () => {
    renderFor(safari);

    fireEvent.click(screen.getByRole('button', { name: 'Merge into another issue…' }));
    fireEvent.click(screen.getByRole('button', { name: /Policies request failed/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Choose another' }));
    expect(screen.getByLabelText('Merge into')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Merge into another issue…' })).toBeTruthy();
    expect(mergeQualityIssue).not.toHaveBeenCalled();
  });

  it('says so when the merge fails, and stays on the issue', async () => {
    vi.mocked(mergeQualityIssue).mockRejectedValue(new Error('Those two are already one issue.'));
    renderFor(safari);

    fireEvent.click(screen.getByRole('button', { name: 'Merge into another issue…' }));
    fireEvent.click(screen.getByRole('button', { name: /Policies request failed/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Merge issues' }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'The issues could not be merged. Those two are already one issue.',
      ),
    );
    expect(onMerged).not.toHaveBeenCalled();
  });

  it('says there is nothing to merge into when this is the only such issue', () => {
    renderFor(safari, [safari, audit]);
    fireEvent.click(screen.getByRole('button', { name: 'Merge into another issue…' }));
    expect(screen.getByText('There is no other issue to merge this one into.')).toBeTruthy();
  });

  it('shows the six seen most recently and says how many there are', () => {
    const many = Array.from({ length: 9 }, (_, index) =>
      makeIssue({ title: `Crash number ${index}` }),
    );
    renderFor(safari, [safari, ...many]);

    fireEvent.click(screen.getByRole('button', { name: 'Merge into another issue…' }));

    expect(screen.getAllByRole('button', { name: /Crash number/ })).toHaveLength(6);
    expect(screen.getByText(/Showing the 6 seen most recently of 9/)).toBeTruthy();
  });

  it('suggests an issue that points at the same code, and merges into it once confirmed', async () => {
    vi.mocked(mergeQualityIssue).mockResolvedValue(chrome.fingerprint);
    renderFor(safari, everything, {
      [safari.fingerprint]: pointingAt('src/calendar/CalendarModule.tsx:215 in loadEvents'),
      [chrome.fingerprint]: pointingAt('src/calendar/CalendarModule.tsx:214 in loadEvents'),
      [server.fingerprint]: pointingAt('policies-routes.ts:88 in listPolicies'),
    });

    expect(screen.getByText('Possibly the same fault')).toBeTruthy();
    expect(screen.getByText('src/calendar/CalendarModule.tsx in loadEvents')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Merge into Policies request failed' })).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Merge into Cannot read properties of undefined' }),
    );

    // A suggestion is not a merge: it still asks.
    expect(mergeQualityIssue).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Merge issues' }));

    await waitFor(() =>
      expect(mergeQualityIssue).toHaveBeenCalledWith(safari.fingerprint, chrome.fingerprint),
    );
  });

  it('does not suggest an issue that already holds as many merged issues as it can', () => {
    const full = makeIssue({
      title: 'Holds the limit',
      mergedIssues: Array.from({ length: 25 }, (_, index) => ({
        fingerprint: `alias-${index}`,
        source: 'runtime-client' as const,
        title: `Alias ${index}`,
        message: 'x',
        occurrences: 1,
        lastSeenAt: '2026-12-01T10:00:00Z',
      })),
    });
    renderFor(safari, [safari, full], {
      [safari.fingerprint]: pointingAt('src/calendar/CalendarModule.tsx:215 in loadEvents'),
      [full.fingerprint]: pointingAt('src/calendar/CalendarModule.tsx:214 in loadEvents'),
    });

    // The server would answer 409: an offer that cannot be taken is not made.
    expect(screen.queryByText('Possibly the same fault')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Merge into Holds the limit' })).toBeNull();
  });

  it('suggests nothing when no other issue points at the same code', () => {
    renderFor(safari, everything, {
      [safari.fingerprint]: pointingAt('src/calendar/CalendarModule.tsx:215 in loadEvents'),
      [chrome.fingerprint]: pointingAt('src/notes/NotesModule.tsx:40 in saveNote'),
    });
    expect(screen.queryByText('Possibly the same fault')).toBeNull();
  });

  it('lists the issues merged into this one and unmerges one', async () => {
    vi.mocked(unmergeQualityIssue).mockResolvedValue(undefined);
    const primary = makeIssue({
      title: 'Cannot read properties of undefined',
      occurrences: 10,
      mergedIssues: [
        {
          fingerprint: safari.fingerprint,
          source: 'runtime-client',
          title: 'undefined is not an object',
          message: 'undefined is not an object',
          summary: 'Something failed.',
          occurrences: 6,
          lastSeenAt: '2026-12-06T10:00:00Z',
        },
      ],
    });
    renderFor(primary, [primary, server]);

    const row = screen.getByText('undefined is not an object').closest('li') as HTMLElement;
    expect(within(row).getByText(/Seen 6 times/)).toBeTruthy();
    fireEvent.click(
      within(row).getByRole('button', { name: 'Unmerge undefined is not an object' }),
    );

    await waitFor(() => expect(unmergeQualityIssue).toHaveBeenCalled());
    expect(vi.mocked(unmergeQualityIssue).mock.calls[0][0]).toBe(safari.fingerprint);
    await waitFor(() => expect(onUnmerged).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith('Issue unmerged');
  });

  it('will not offer an issue that already holds as many merged issues as it can', () => {
    const full = makeIssue({
      title: 'Holds the limit',
      mergedIssues: Array.from({ length: 25 }, (_, index) => ({
        fingerprint: `alias-${index}`,
        source: 'runtime-client' as const,
        title: `Alias ${index}`,
        message: 'x',
        occurrences: 1,
        lastSeenAt: '2026-12-01T10:00:00Z',
      })),
    });
    renderFor(safari, [safari, full]);

    fireEvent.click(screen.getByRole('button', { name: 'Merge into another issue…' }));

    const option = screen.getByRole('button', { name: /Holds the limit/ });
    expect(option.hasAttribute('disabled')).toBe(true);
    expect(within(option).getByText(/as many merged issues as it can/)).toBeTruthy();
  });
});
