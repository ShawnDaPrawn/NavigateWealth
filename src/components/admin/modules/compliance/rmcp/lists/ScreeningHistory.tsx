/**
 * Screening lists → Screening history: for each list, when everyone was last
 * screened against it, against which version, and by whom.
 */
import { DsCard, DsPill } from '../../../../layout/page';
import type { StoredList } from '../../../../../../shared/compliance';
import { formatDate, formatDateTime, plural } from '../../format';
import { useScreeningHistory } from '../../hooks';
import { LoadFailed, LoadingRows } from '../../parts';
import { count } from './listHelpers';
import { NIGHTLY_TIME, listScreening, startedBy } from './nightly';

export function ScreeningHistory({ lists }: { lists: StoredList[] }) {
  const history = useScreeningHistory();

  return (
    <section aria-labelledby="screening-history-title" className="grid gap-3">
      <div>
        <h2 id="screening-history-title" className="ds-h2">
          Screening history
        </h2>
        <p className="ds-meta">
          When every client and staff member was last screened against each list. After a list
          changes, the nightly job screens everyone against it at {NIGHTLY_TIME}; a person can also
          start it with “Screen everyone”.
        </p>
      </div>
      <DsCard>
        {history.isLoading ? (
          <LoadingRows rows={3} label="Loading the screening history" />
        ) : !history.data ? (
          <LoadFailed what="The screening history" onRetry={() => void history.refetch()} />
        ) : (
          <ul className="divide-y divide-nw-line-soft">
            {lists.map((list) => (
              <HistoryRow key={list.id} list={list} runs={history.data.runs} />
            ))}
          </ul>
        )}
      </DsCard>
    </section>
  );
}

function HistoryRow({
  list,
  runs,
}: {
  list: StoredList;
  runs: NonNullable<ReturnType<typeof useScreeningHistory>['data']>['runs'];
}) {
  const { current, running, earlier } = listScreening(list, runs);
  const version = list.versionDate ? formatDate(list.versionDate) : 'no date';

  return (
    <li className="grid gap-1 px-4 py-3 sm:px-5" aria-label={`Screening history of ${list.name}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <b className="text-sm text-nw-ink">{list.name}</b>
        {list.entries === 0 ? (
          <DsPill>Nothing to screen against</DsPill>
        ) : current ? (
          <DsPill tone="ok">Everyone screened</DsPill>
        ) : running ? (
          <DsPill tone="warn">Screening in progress</DsPill>
        ) : (
          <DsPill tone="warn">Current version not screened</DsPill>
        )}
      </div>
      {list.entries === 0 ? (
        <p className="ds-meta">The list has no entries, so there is nothing to screen against.</p>
      ) : current ? (
        <p className="text-sm text-nw-text">
          Last screened {formatDateTime(current.finishedAt || current.startedAt)} against the
          version of {version}: {plural(current.screened, 'person', 'people')},{' '}
          {plural(current.alerts, 'possible match', 'possible matches')} raised.{' '}
          <span className="text-nw-text-2">By: {startedBy(current)}.</span>
        </p>
      ) : (
        <>
          <p className="text-sm text-nw-text">
            Nobody has screened everyone against the current version ({version}) yet.
            {running
              ? ` In progress: ${count(running.screened)} of ${count(running.total)} people so far. By: ${startedBy(running)}.`
              : ' The nightly job does it once it is scheduled, or use “Screen everyone”.'}
          </p>
          {earlier && (
            <p className="ds-meta">
              Last complete pass: {formatDateTime(earlier.finishedAt || earlier.startedAt)} against
              the earlier version of{' '}
              {earlier.versionDate ? formatDate(earlier.versionDate) : 'no date'},{' '}
              {plural(earlier.screened, 'person', 'people')},{' '}
              {plural(earlier.alerts, 'possible match', 'possible matches')}. By:{' '}
              {startedBy(earlier)}.
            </p>
          )}
        </>
      )}
    </li>
  );
}
