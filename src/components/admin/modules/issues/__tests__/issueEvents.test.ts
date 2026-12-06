/**
 * What the event viewer says about one occurrence.
 */
import { describe, expect, it } from 'vitest';
import type { IssueEvent } from '@/shared/quality/issueEvents';
import type { StackFrame } from '@/shared/quality/stackFrames';
import {
  describeEventClient,
  describeEventPlace,
  frameHref,
  hasReadableStack,
  releaseHref,
  visibleFrames,
} from '../issueEvents';

const SHA = '99003363aa11bb22cc33dd44ee55ff6677889900';
const own: StackFrame = {
  function: 'save',
  file: 'src/a b.tsx',
  line: 42,
  inApp: true,
  mapped: true,
};
const library: StackFrame = {
  file: 'node_modules/react/index.js',
  line: 9,
  inApp: false,
  mapped: true,
};
const bundle: StackFrame = {
  file: 'https://app/assets/a.js',
  line: 1,
  inApp: false,
  mapped: false,
};

const event = (overrides: Partial<IssueEvent> = {}): IssueEvent => ({
  id: '1',
  occurredAt: '2026-12-06T10:00:00Z',
  source: 'runtime-client',
  kind: 'window-error',
  message: 'boom',
  frames: [],
  signedIn: false,
  breadcrumbs: [],
  linked: [],
  ...overrides,
});

describe('frameHref', () => {
  it('links our own resolved line at the commit of the release', () => {
    expect(frameHref(own, SHA)).toBe(
      `https://github.com/ShawnDaPrawn/NavigateWealth/blob/${SHA}/src/a%20b.tsx#L42`,
    );
  });

  it('links nothing else', () => {
    expect(frameHref(library, SHA)).toBeUndefined();
    expect(frameHref(bundle, SHA)).toBeUndefined();
    expect(frameHref({ ...own, mapped: false }, SHA)).toBeUndefined();
    expect(frameHref(own, undefined)).toBeUndefined();
    expect(frameHref(own, 'v1.2.3')).toBeUndefined();
  });
});

describe('releaseHref', () => {
  it('links a commit id and nothing else', () => {
    expect(releaseHref(SHA)).toBe(`https://github.com/ShawnDaPrawn/NavigateWealth/commit/${SHA}`);
    expect(releaseHref('../../evil')).toBeUndefined();
    expect(releaseHref(undefined)).toBeUndefined();
  });
});

describe('describing an event', () => {
  it('names the browser, system and device it has', () => {
    expect(
      describeEventClient(
        event({ browser: 'Chrome', browserVersion: '126', os: 'Windows', device: 'desktop' }),
      ),
    ).toBe('Chrome 126 · Windows · desktop');
    expect(describeEventClient(event({ os: 'iOS' }))).toBe('iOS');
    expect(describeEventClient(event())).toBeUndefined();
  });

  it('shows the request for a server event and the page for a browser one', () => {
    expect(describeEventPlace({ method: 'POST', path: '/notes', statusCode: 500 })).toBe(
      'POST /notes · 500',
    );
    expect(describeEventPlace({ path: '/notes' })).toBe('/notes');
    expect(describeEventPlace({ route: '/admin?module=notes' })).toBe('/admin?module=notes');
    expect(describeEventPlace({})).toBeUndefined();
  });
});

describe('visibleFrames', () => {
  it('shows our own code first and counts what it holds back', () => {
    expect(visibleFrames([library, own, library], false)).toEqual({ frames: [own], hidden: 2 });
    expect(visibleFrames([library, own], true)).toEqual({ frames: [library, own], hidden: 0 });
  });

  it('shows a stack with none of our code in it whole', () => {
    expect(visibleFrames([library, bundle], false)).toEqual({
      frames: [library, bundle],
      hidden: 0,
    });
  });
});

describe('hasReadableStack', () => {
  it('is true only when a frame was resolved to source', () => {
    expect(hasReadableStack(event({ frames: [bundle, own] }))).toBe(true);
    expect(hasReadableStack(event({ frames: [bundle] }))).toBe(false);
    expect(hasReadableStack(event())).toBe(false);
  });
});
