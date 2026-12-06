/**
 * Reading one occurrence of an issue, whatever shape arrives.
 */
import { describe, expect, it } from 'vitest';
import { asIssueEvent, asIssueEventPage, asStackFrames } from '../issueEvents';

const full = {
  id: 42,
  occurredAt: '2026-12-06T10:00:00.123456+00:00',
  source: 'runtime-client',
  kind: 'window-error',
  errorName: 'TypeError',
  message: 'x is undefined',
  stack: 'TypeError: x\n at a (https://app/assets/a.js:1:2)',
  frames: [
    { function: 'save', file: 'src/a.tsx', line: 42, column: 7, inApp: true, mapped: true },
    { file: 'node_modules/react/index.js', line: 9, inApp: false, mapped: true },
  ],
  culprit: 'src/a.tsx:42 in save',
  release: '99003363aa11bb22cc33dd44ee55ff6677889900',
  route: '/admin',
  browser: 'Chrome',
  browserVersion: '126',
  os: 'Windows',
  device: 'desktop',
  signedIn: true,
  breadcrumbs: ['10:00 click Save', 7, null],
  linked: [
    {
      fingerprint: 'server:fp',
      source: 'runtime-server',
      message: 'boom',
      occurredAt: '2026-12-06T10:00:00+00:00',
      method: 'POST',
      path: '/notes',
      statusCode: 500,
    },
    { fingerprint: 'no-source' },
  ],
};

describe('asIssueEvent', () => {
  it('reads an event', () => {
    const event = asIssueEvent(full);
    expect(event).toMatchObject({
      id: '42',
      source: 'runtime-client',
      message: 'x is undefined',
      culprit: 'src/a.tsx:42 in save',
      signedIn: true,
      breadcrumbs: ['10:00 click Save'],
    });
    expect(event?.frames).toHaveLength(2);
    expect(event?.linked).toEqual([
      {
        fingerprint: 'server:fp',
        source: 'runtime-server',
        message: 'boom',
        occurredAt: '2026-12-06T10:00:00+00:00',
        method: 'POST',
        path: '/notes',
        statusCode: 500,
        culprit: undefined,
      },
    ]);
  });

  it('refuses an event with no id, time or known source', () => {
    expect(asIssueEvent({ ...full, id: undefined })).toBeNull();
    expect(asIssueEvent({ ...full, occurredAt: '' })).toBeNull();
    expect(asIssueEvent({ ...full, source: 'audit' })).toBeNull();
    expect(asIssueEvent('event')).toBeNull();
  });

  it('never carries a user id, only whether the person was signed in', () => {
    const event = asIssueEvent({ ...full, userId: 'u-1', user_id: 'u-1', signedIn: 'yes' });
    expect(event?.signedIn).toBe(false);
    expect(JSON.stringify(event)).not.toContain('u-1');
  });
});

describe('asStackFrames', () => {
  it('keeps frames with a file and a line, and nothing else', () => {
    expect(
      asStackFrames([
        { file: 'src/a.tsx', line: 3, inApp: true, mapped: true },
        { file: 'src/b.tsx' },
        { line: 4 },
        'frame',
        { file: 'src/c.tsx', line: '12', inApp: 'true' },
      ]),
    ).toEqual([
      {
        function: undefined,
        file: 'src/a.tsx',
        line: 3,
        column: undefined,
        inApp: true,
        mapped: true,
      },
      {
        function: undefined,
        file: 'src/c.tsx',
        line: 12,
        column: undefined,
        inApp: false,
        mapped: false,
      },
    ]);
    expect(asStackFrames('frames')).toEqual([]);
  });
});

describe('asIssueEventPage', () => {
  it('reads the events it can and the cursor for the next page', () => {
    const page = asIssueEventPage({
      success: true,
      events: [full, { id: 1 }, null],
      nextBefore: '2026-12-06T09:00:00+00:00',
    });
    expect(page.events.map((event) => event.id)).toEqual(['42']);
    expect(page.nextBefore).toBe('2026-12-06T09:00:00+00:00');
  });

  it('is an empty page for anything else', () => {
    expect(asIssueEventPage(null)).toEqual({ events: [] });
    expect(asIssueEventPage({ events: 'none' })).toEqual({ events: [] });
  });
});
