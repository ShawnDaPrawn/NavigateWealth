/**
 * The events of an issue, one at a time: when and where it happened, on what
 * browser and release, the stack as source files and lines, what led up to
 * it, and the error on the other side of the same server request.
 *
 * Newest first. "Older" walks back through the events and fetches the next
 * page when it reaches the end of what is loaded.
 */
import { useState, type ReactNode } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { Button } from '../../../../ui/button';
import { Skeleton } from '../../../../ui/skeleton';
import type { IssueEvent, LinkedIssueEvent } from '../../../../../shared/quality/issueEvents';
import type { StackFrame } from '../../../../../shared/quality/stackFrames';
import { DsCard, DsCardBody, DsCardHead, ErrorState } from '../../../layout/page';
import { useIssueEvents } from '../hooks';
import { shortRelease } from '../issueActivity';
import {
  describeEventClient,
  describeEventPlace,
  frameHref,
  hasReadableStack,
  releaseHref,
  visibleFrames,
} from '../issueEvents';
import { formatDate, pluralize, sourceLabels } from '../issuePresentation';
import type { QualityIssue } from '../types';
import { SectionHeading } from './IssueBadges';

const linkClass =
  'inline-flex items-center gap-0.5 text-purple-700 hover:text-purple-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60 rounded-sm';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-nw-text-3">{label}</dt>
      <dd className="text-sm wrap-anywhere text-nw-ink">{children}</dd>
    </div>
  );
}

function EventFacts({ event }: { event: IssueEvent }) {
  const client = describeEventClient(event);
  const place = describeEventPlace(event);
  const commit = releaseHref(event.release);
  return (
    <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
      <Fact label="When">{formatDate(event.occurredAt)}</Fact>
      {place ? (
        <Fact label={event.source === 'runtime-server' ? 'Request' : 'Page'}>
          <code className="text-xs">{place}</code>
        </Fact>
      ) : null}
      {client ? <Fact label="Browser">{client}</Fact> : null}
      {event.release ? (
        <Fact label="Release">
          {commit ? (
            <a href={commit} target="_blank" rel="noreferrer" className={linkClass}>
              <code className="text-xs">{shortRelease(event.release)}</code>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          ) : (
            <code className="text-xs">{event.release}</code>
          )}
        </Fact>
      ) : null}
      {event.source === 'runtime-client' ? (
        <Fact label="Person">{event.signedIn ? 'Signed in' : 'Not signed in'}</Fact>
      ) : null}
    </dl>
  );
}

function Frame({ frame, release }: { frame: StackFrame; release?: string }) {
  const href = frameHref(frame, release);
  const where = `${frame.file}:${frame.line}`;
  return (
    <li
      className={`flex flex-col gap-0.5 px-3 py-2 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4 ${
        frame.inApp ? 'text-nw-ink' : 'text-nw-text-3'
      }`}
    >
      <code className={`text-xs wrap-anywhere ${frame.inApp ? 'font-semibold' : ''}`}>
        {frame.function ?? '(anonymous)'}
      </code>
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className={`${linkClass} shrink-0`}
          aria-label={`Open ${where} on GitHub`}
        >
          <code className="text-xs wrap-anywhere">{where}</code>
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </a>
      ) : (
        <code className="text-xs wrap-anywhere">{where}</code>
      )}
    </li>
  );
}

function EventStack({ event }: { event: IssueEvent }) {
  const readable = hasReadableStack(event);
  const [showAll, setShowAll] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  if (!event.stack && event.frames.length === 0) return null;

  const { frames, hidden } = visibleFrames(event.frames, showAll);
  const raw = showRaw || !readable;

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeading>Stack</SectionHeading>
        {readable && event.stack ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => setShowRaw((on) => !on)}>
            {showRaw ? 'Show source lines' : 'Show as the browser sent it'}
          </Button>
        ) : null}
      </div>
      {raw ? (
        <>
          <pre className="max-h-80 overflow-auto rounded-lg border border-nw-line bg-nw-bg px-3 py-2 text-xs whitespace-pre-wrap wrap-anywhere text-nw-ink">
            {event.stack}
          </pre>
          {!readable ? (
            <p className="text-xs text-nw-text-3">
              These are positions in the built bundle. The source map for this build could not be
              read when the event arrived, so they were not turned into source lines.
            </p>
          ) : null}
        </>
      ) : (
        <>
          <ol className="divide-y divide-nw-line-2 rounded-lg border border-nw-line">
            {frames.map((frame, index) => (
              <Frame
                key={`${frame.file}:${frame.line}:${index}`}
                frame={frame}
                release={event.release}
              />
            ))}
          </ol>
          {hidden > 0 || showAll ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowAll((on) => !on)}>
              {showAll
                ? 'Show only our code'
                : `Show ${pluralize(hidden, 'library frame')} as well`}
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}

/**
 * What this event itself said. An issue's message has the ids and numbers
 * taken out so that occurrences group together; the event keeps them.
 */
function eventMessage(event: IssueEvent): string {
  const message = event.message.trim();
  if (!message) return '';
  return event.errorName && !message.startsWith(event.errorName)
    ? `${event.errorName}: ${message}`
    : message;
}

function LinkedEvents({
  linked,
  onOpenIssue,
}: {
  linked: LinkedIssueEvent[];
  onOpenIssue: (fingerprint: string) => void;
}) {
  if (linked.length === 0) return null;
  return (
    <section className="space-y-2">
      <SectionHeading>Same server request</SectionHeading>
      <ul className="divide-y divide-nw-line-2 rounded-lg border border-nw-line">
        {linked.map((other) => {
          const place = describeEventPlace(other);
          return (
            <li key={other.fingerprint}>
              <button
                type="button"
                onClick={() => onOpenIssue(other.fingerprint)}
                className="flex w-full flex-col gap-0.5 px-3 py-2 text-left hover:bg-nw-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
              >
                <span className="text-sm font-medium wrap-anywhere text-nw-ink">
                  {other.message || 'Error with no message'}
                </span>
                <span className="text-xs wrap-anywhere text-nw-text-3">
                  {[sourceLabels[other.source], place, other.culprit].filter(Boolean).join(' · ')}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function EventBody({
  event,
  onOpenIssue,
}: {
  event: IssueEvent;
  onOpenIssue: (fingerprint: string) => void;
}) {
  const message = eventMessage(event);
  return (
    <div className="space-y-6">
      {message ? (
        <section className="space-y-2">
          <SectionHeading>Message</SectionHeading>
          <p className="rounded-lg border border-nw-line bg-nw-bg px-3 py-2">
            <code className="text-xs whitespace-pre-wrap wrap-anywhere text-nw-ink">{message}</code>
          </p>
        </section>
      ) : null}
      <EventFacts event={event} />
      <EventStack key={event.id} event={event} />
      <LinkedEvents linked={event.linked} onOpenIssue={onOpenIssue} />
      {event.breadcrumbs.length > 0 ? (
        <section className="space-y-2">
          <SectionHeading>What led up to it</SectionHeading>
          <ol className="space-y-1 rounded-lg border border-nw-line bg-nw-bg px-3 py-2">
            {event.breadcrumbs.map((crumb, index) => (
              <li key={index}>
                <code className="text-xs wrap-anywhere text-nw-ink">{crumb}</code>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      {event.componentStack ? (
        <details className="space-y-2">
          <summary className="cursor-pointer text-sm font-semibold text-gray-900">
            Component stack
          </summary>
          <pre className="max-h-64 overflow-auto rounded-lg border border-nw-line bg-nw-bg px-3 py-2 text-xs whitespace-pre-wrap wrap-anywhere text-nw-ink">
            {event.componentStack}
          </pre>
        </details>
      ) : null}
    </div>
  );
}

/** The event viewer on an issue's page. Renders nothing when there are no events. */
export function IssueEvents({
  issue,
  onOpenIssue,
}: {
  issue: QualityIssue;
  onOpenIssue: (fingerprint: string) => void;
}) {
  const { data, isLoading, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } =
    useIssueEvents(issue.fingerprint);
  const [index, setIndex] = useState(0);
  const events = data?.pages.flatMap((page) => page.events) ?? [];

  if (isLoading) {
    return <Skeleton className="h-64 w-full rounded-lg" aria-label="Loading events" />;
  }
  if (error && events.length === 0) {
    return (
      <ErrorState
        title="Couldn't load this issue's events"
        details={error instanceof Error ? error.message : undefined}
        onRetry={() => void refetch()}
      />
    );
  }
  if (events.length === 0) return null;

  const position = Math.min(index, events.length - 1);
  const event = events[position];
  const atLoadedEnd = position === events.length - 1;

  async function showOlder() {
    if (atLoadedEnd) {
      if (!hasNextPage) return;
      const result = await fetchNextPage();
      const loaded = result.data?.pages.flatMap((page) => page.events).length ?? events.length;
      if (loaded <= events.length) return;
    }
    setIndex(position + 1);
  }

  return (
    <DsCard>
      <DsCardHead
        title="Events"
        actions={
          <>
            <span className="mr-1 text-xs text-nw-text-3 tabular-nums" aria-live="polite">
              {position + 1} of {events.length}
              {hasNextPage ? '+' : ''}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIndex(Math.max(0, position - 1))}
              disabled={position === 0}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              Newer
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void showOlder()}
              disabled={(atLoadedEnd && !hasNextPage) || isFetchingNextPage}
            >
              Older
              {isFetchingNextPage ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              )}
            </Button>
          </>
        }
      />
      <DsCardBody>
        <EventBody event={event} onOpenIssue={onOpenIssue} />
      </DsCardBody>
    </DsCard>
  );
}
