/**
 * IssueEvents — one occurrence at a time.
 *
 * issues/api is mocked: no HTTP.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import type { IssueEvent } from '@/shared/quality/issueEvents';
import type { QualityIssue } from '../../types';

vi.mock('@/components/admin/modules/issues/api', () => ({
  fetchIssueEvents: vi.fn(),
  fetchIssueInsights: vi.fn(),
  fetchIssueOverview: vi.fn(),
}));

import { fetchIssueEvents } from '@/components/admin/modules/issues/api';
import { IssueEvents } from '../IssueEvents';

const SHA = '99003363aa11bb22cc33dd44ee55ff6677889900';

const issue: QualityIssue = {
  id: 'issue-1',
  fingerprint: 'runtime-client:typeerror:calendar',
  source: 'runtime-client',
  category: 'runtime',
  priority: 'medium',
  severity: 'error',
  status: 'open',
  title: 'Calendar crashed',
  message: 'Calendar crashed',
  firstSeenAt: '2026-12-01T08:00:00Z',
  lastSeenAt: '2026-12-06T10:00:00Z',
  occurrences: 3,
};

const event = (id: string, overrides: Partial<IssueEvent> = {}): IssueEvent => ({
  id,
  occurredAt: '2026-12-06T10:00:00Z',
  source: 'runtime-client',
  kind: 'window-error',
  message: `Event ${id}`,
  frames: [],
  signedIn: true,
  breadcrumbs: [],
  linked: [],
  ...overrides,
});

const readable = event('3', {
  release: SHA,
  route: '/admin?module=calendar',
  browser: 'Chrome',
  browserVersion: '126',
  os: 'Windows',
  device: 'desktop',
  stack: 'TypeError: x\n at a (https://app/assets/Calendar-abc.js:1:2345)',
  frames: [
    {
      function: 'useMemo',
      file: 'node_modules/react/index.js',
      line: 9,
      inApp: false,
      mapped: true,
    },
    {
      function: 'loadEvents',
      file: 'src/components/Calendar.tsx',
      line: 42,
      inApp: true,
      mapped: true,
    },
  ],
  breadcrumbs: ['10:00:00 navigate /admin?module=calendar', '10:00:02 click "Next month"'],
  linked: [
    {
      fingerprint: 'runtime-server:calendar',
      source: 'runtime-server',
      message: 'relation "events" does not exist',
      occurredAt: '2026-12-06T10:00:00Z',
      method: 'GET',
      path: '/calendar/events',
      statusCode: 500,
    },
  ],
});

const onOpenIssue = vi.fn();

function renderEvents() {
  return renderWithQueryClient(<IssueEvents issue={issue} onOpenIssue={onOpenIssue} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchIssueEvents).mockResolvedValue({ events: [readable, event('2'), event('1')] });
});

describe('IssueEvents', () => {
  it('shows the newest event: where, on what, and which release', async () => {
    renderEvents();

    expect(await screen.findByText('1 of 3')).toBeTruthy();
    expect(screen.getByText('/admin?module=calendar')).toBeTruthy();
    expect(screen.getByText('Chrome 126 · Windows · desktop')).toBeTruthy();
    expect(screen.getByText('Signed in')).toBeTruthy();
    expect(screen.getByRole('link', { name: '9900336' }).getAttribute('href')).toBe(
      `https://github.com/ShawnDaPrawn/NavigateWealth/commit/${SHA}`,
    );
  });

  it('shows what each event itself said, which grouping leaves out of the issue', async () => {
    // One issue: the client id and the count differ per event, and grouping
    // collapses them in the issue's own message.
    vi.mocked(fetchIssueEvents).mockResolvedValue({
      events: [
        event('2', { errorName: 'TypeError', message: 'Client 4417 has no policies' }),
        event('1', { errorName: 'TypeError', message: 'TypeError: Client 902 has no policies' }),
      ],
    });
    renderEvents();

    expect(await screen.findByText('TypeError: Client 4417 has no policies')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Older' }));
    // The name is not said twice when the message already starts with it.
    expect(await screen.findByText('TypeError: Client 902 has no policies')).toBeTruthy();
    expect(screen.queryByText('TypeError: Client 4417 has no policies')).toBeNull();
  });

  it('shows no message line for an event that has none', async () => {
    vi.mocked(fetchIssueEvents).mockResolvedValue({ events: [event('1', { message: '' })] });
    renderEvents();

    expect(await screen.findByText('1 of 1')).toBeTruthy();
    expect(screen.queryByText('Message')).toBeNull();
  });

  it('shows our own code first, linked to its line, and library frames on request', async () => {
    renderEvents();

    const frame = await screen.findByRole('link', {
      name: 'Open src/components/Calendar.tsx:42 on GitHub',
    });
    expect(frame.getAttribute('href')).toBe(
      `https://github.com/ShawnDaPrawn/NavigateWealth/blob/${SHA}/src/components/Calendar.tsx#L42`,
    );
    expect(screen.getByText('loadEvents')).toBeTruthy();
    expect(screen.queryByText('useMemo')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show 1 library frame as well' }));
    expect(screen.getByText('useMemo')).toBeTruthy();
  });

  it('can show the stack as the browser sent it', async () => {
    renderEvents();

    fireEvent.click(await screen.findByRole('button', { name: 'Show as the browser sent it' }));
    expect(screen.getByText(/Calendar-abc\.js:1:2345/)).toBeTruthy();
    expect(screen.queryByText('loadEvents')).toBeNull();
  });

  it('says why a stack is still bundle positions when it could not be resolved', async () => {
    vi.mocked(fetchIssueEvents).mockResolvedValue({
      events: [event('9', { stack: 'Error: x\n at a (https://app/assets/a.js:1:2)' })],
    });
    renderEvents();

    expect(await screen.findByText(/at a \(https:\/\/app\/assets\/a\.js:1:2\)/)).toBeTruthy();
    expect(screen.getByText(/could not be\s+read when the event arrived/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show as the browser sent it' })).toBeNull();
  });

  it('shows what led up to it and opens the error on the same server request', async () => {
    renderEvents();

    expect(await screen.findByText('10:00:02 click "Next month"')).toBeTruthy();
    const linked = screen.getByRole('button', { name: /relation "events" does not exist/ });
    expect(within(linked).getByText(/GET \/calendar\/events · 500/)).toBeTruthy();

    fireEvent.click(linked);
    expect(onOpenIssue).toHaveBeenCalledWith('runtime-server:calendar');
  });

  it('walks to older events and back', async () => {
    renderEvents();
    await screen.findByText('1 of 3');
    const newer = screen.getByRole('button', { name: 'Newer' });
    const older = screen.getByRole('button', { name: 'Older' });
    expect(newer.hasAttribute('disabled')).toBe(true);

    fireEvent.click(older);
    expect(await screen.findByText('2 of 3')).toBeTruthy();
    // The second event has no stack: the section is gone, not empty.
    expect(screen.queryByText('Stack')).toBeNull();

    fireEvent.click(older);
    expect(await screen.findByText('3 of 3')).toBeTruthy();
    expect(older.hasAttribute('disabled')).toBe(true);

    fireEvent.click(newer);
    expect(await screen.findByText('2 of 3')).toBeTruthy();
  });

  it('fetches the next page when it reaches the end of what is loaded', async () => {
    vi.mocked(fetchIssueEvents)
      .mockResolvedValueOnce({ events: [event('2')], nextBefore: '2026-12-06T09:00:00+00:00_2' })
      .mockResolvedValueOnce({ events: [event('1')] });
    renderEvents();

    expect(await screen.findByText('1 of 1+')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Older' }));

    expect(await screen.findByText('2 of 2')).toBeTruthy();
    expect(fetchIssueEvents).toHaveBeenLastCalledWith(
      issue.fingerprint,
      '2026-12-06T09:00:00+00:00_2',
    );
  });

  it('renders nothing when the issue has no events', async () => {
    vi.mocked(fetchIssueEvents).mockResolvedValue({ events: [] });
    const { container } = renderEvents();
    await waitFor(() => expect(fetchIssueEvents).toHaveBeenCalled());
    await waitFor(() => expect(container.textContent).toBe(''));
  });

  it('offers a retry when the events cannot be loaded', async () => {
    vi.mocked(fetchIssueEvents).mockRejectedValueOnce(new Error('boom'));
    renderEvents();
    expect(await screen.findByText("Couldn't load this issue's events")).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('1 of 3')).toBeTruthy();
  });
});
