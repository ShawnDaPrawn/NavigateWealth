/**
 * Market artwork: every two weeks the server finds what moved the markets and
 * draws pictures about it. They wait here until a person saves them to Assets,
 * which is where posts are made and published from.
 */
import { useState } from 'react';
import { Label } from '../../../../ui/label';
import { Skeleton } from '../../../../ui/skeleton';
import { Switch } from '../../../../ui/switch';
import { cn } from '../../../../ui/utils';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsPill,
  DsState,
  ErrorState,
  Notice,
  type DsTone,
} from '../../../layout/page';
import { ArtworkEventPanel } from './ArtworkEventPanel';
import { eventsOf, isDraft, type EventState } from './marketArtworkModel';
import {
  useDrawWaiting,
  useMarketArtwork,
  useRedrawArtwork,
  useRunMarketArtwork,
  useSwitchMarketArtwork,
} from './useMarketArtwork';

const STATE: Record<EventState, { label: string; tone: DsTone }> = {
  drawing: { label: 'Being drawn', tone: 'info' },
  waiting: { label: 'To approve', tone: 'warn' },
  saved: { label: 'Saved', tone: 'ok' },
  discarded: { label: 'Discarded', tone: 'neutral' },
};

const day = (date: string) =>
  new Date(date).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' });

export function MarketArtworkView() {
  const query = useMarketArtwork();
  const toggle = useSwitchMarketArtwork();
  const run = useRunMarketArtwork();
  const redraw = useRedrawArtwork();
  const [chosenKey, setChosenKey] = useState<string | null>(null);

  const runs = query.data?.runs ?? [];
  const events = eventsOf(runs);
  const draw = useDrawWaiting(
    events.some((event) => event.artworks.some((a) => isDraft(a) && a.image_status === 'pending')),
  );

  if (query.isError && !query.data) {
    return (
      <ErrorState title="Unable to load market artwork" onRetry={() => void query.refetch()} />
    );
  }
  if (!query.data) {
    return (
      <div aria-busy="true" aria-label="Loading market artwork" className="space-y-4">
        <Skeleton className="h-20 w-full rounded-lg" />
        <Skeleton className="h-96 w-full rounded-lg" />
      </div>
    );
  }

  const { schedule } = query.data;
  const researching = run.isPending || runs.some((entry) => entry.status === 'researching');
  const lastFailed = !researching && runs[0]?.status === 'failed' ? runs[0] : null;
  const shown =
    events.find((event) => event.key === chosenKey) ??
    events.find((event) => event.state === 'waiting') ??
    events[0];

  return (
    <div className="space-y-5">
      <DsCard>
        <DsCardBody className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="flex items-center gap-3">
            <Switch
              id="market-artwork-on"
              checked={schedule.enabled}
              disabled={toggle.isPending}
              onCheckedChange={(enabled) => toggle.mutate(enabled)}
            />
            <div>
              <Label htmlFor="market-artwork-on" className="cursor-pointer">
                Make artwork every two weeks
              </Label>
              <p className="ds-meta">
                {schedule.nextRunAt
                  ? new Date(schedule.nextRunAt).getTime() <= Date.now() + 3_600_000
                    ? 'Next: within the hour'
                    : `Next: ${day(schedule.nextRunAt)}`
                  : 'Switched off'}
              </p>
            </div>
          </div>
          <DsButton disabled={researching} onClick={() => run.mutate()}>
            {researching ? 'Looking for events' : 'Look for events now'}
          </DsButton>
        </DsCardBody>
      </DsCard>

      {researching && (
        <Notice title="Looking up the last two weeks.">
          It takes about a minute. The pictures follow one by one.
        </Notice>
      )}
      {lastFailed && (
        <Notice kind="attention" title="The last run did not finish.">
          {lastFailed.error}
        </Notice>
      )}

      {shown ? (
        <div className="grid items-start gap-5 xl:grid-cols-[280px_minmax(0,1fr)]">
          <nav
            aria-label="Events"
            className="flex flex-col gap-1.5 xl:sticky xl:top-4 xl:max-h-[calc(100dvh-2rem)] xl:overflow-y-auto"
          >
            {events.map((event) => (
              <button
                key={event.key}
                type="button"
                aria-current={event.key === shown.key}
                onClick={() => setChosenKey(event.key)}
                className={cn(
                  'flex flex-col items-start gap-1.5 rounded-[4px] border bg-white px-3.5 py-3 text-left transition-colors hover:border-nw-ink',
                  event.key === shown.key ? 'border-nw-ink ring-1 ring-nw-ink' : 'border-nw-line',
                )}
              >
                <span className="text-sm font-medium leading-snug">{event.title}</span>
                <span className="flex w-full flex-wrap items-center justify-between gap-2">
                  <DsPill tone={STATE[event.state].tone}>{STATE[event.state].label}</DsPill>
                  <span className="ds-meta">{day(event.periodTo)}</span>
                </span>
              </button>
            ))}
          </nav>
          <ArtworkEventPanel
            key={shown.key}
            event={shown}
            onRedraw={(id) => redraw.mutate(id, { onSuccess: draw })}
          />
        </div>
      ) : (
        !researching && (
          <DsCard>
            <DsState title="No artwork yet">
              Pictures about recent market events wait here until you save them to Assets.
            </DsState>
          </DsCard>
        )
      )}
    </div>
  );
}
