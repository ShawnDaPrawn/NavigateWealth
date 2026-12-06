/**
 * What the event viewer says about one occurrence: where it happened, on
 * what, and which lines of the stack to show first. Pure, so the viewer only
 * renders.
 */
import type { IssueEvent, LinkedIssueEvent } from '../../../../shared/quality/issueEvents';
import type { StackFrame } from '../../../../shared/quality/stackFrames';

/** Where the source lives. A frame links to its line at the release's commit. */
export const SOURCE_REPOSITORY_URL = 'https://github.com/ShawnDaPrawn/NavigateWealth';

const COMMIT_ID = /^[0-9a-f]{7,64}$/i;

/** The commit a release names, on GitHub. Nothing when it is not a commit id. */
export function releaseHref(release: string | undefined): string | undefined {
  return release && COMMIT_ID.test(release)
    ? `${SOURCE_REPOSITORY_URL}/commit/${release}`
    : undefined;
}

/**
 * The line a frame points at, on GitHub, as the code was in that release.
 * Only for our own code, and only when the stack was resolved to source: a
 * position in a minified bundle is not a line anyone can open.
 */
export function frameHref(frame: StackFrame, release: string | undefined): string | undefined {
  if (!frame.inApp || !frame.mapped || !release || !COMMIT_ID.test(release)) return undefined;
  const path = frame.file.split('/').map(encodeURIComponent).join('/');
  return `${SOURCE_REPOSITORY_URL}/blob/${release}/${path}#L${frame.line}`;
}

/** "Chrome 126 · Windows · desktop". Nothing for a server event. */
export function describeEventClient(event: IssueEvent): string | undefined {
  const browser = [event.browser, event.browserVersion].filter(Boolean).join(' ');
  const parts = [browser, event.os, event.device].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

/** "GET /clients/42 · 500" for a server event, the page for a browser one. */
export function describeEventPlace(
  event: Pick<IssueEvent | LinkedIssueEvent, 'method' | 'path' | 'statusCode'> & {
    route?: string;
  },
): string | undefined {
  if (event.path) {
    const request = [event.method, event.path].filter(Boolean).join(' ');
    return event.statusCode ? `${request} · ${event.statusCode}` : request;
  }
  return event.route;
}

/**
 * The frames to show. Our own code is what a reader acts on, so library
 * frames are held back until asked for. A stack with none of our code in it
 * is shown whole: hiding everything would show nothing.
 */
export function visibleFrames(
  frames: StackFrame[],
  showAll: boolean,
): { frames: StackFrame[]; hidden: number } {
  const own = frames.filter((frame) => frame.inApp);
  if (showAll || own.length === 0) return { frames, hidden: 0 };
  return { frames: own, hidden: frames.length - own.length };
}

/** True when the stack was resolved to source files, not left as bundle positions. */
export function hasReadableStack(event: IssueEvent): boolean {
  return event.frames.some((frame) => frame.mapped);
}
