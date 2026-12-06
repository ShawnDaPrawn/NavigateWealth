/** "Screen everyone against this list now": the button, the progress and the outcome. */
import { DsButton, Notice } from '../../../../layout/page';
import { errorText } from '../../api';
import { plural } from '../../format';
import { useScreeningPopulation } from '../../entities';
import { count } from './listHelpers';
import { useRescreen } from './useRescreen';

export function RescreenPanel({ listId, listName }: { listId: string; listName: string }) {
  const {
    population: people,
    clientsAndStaff,
    isLoading,
    entitiesFailed,
  } = useScreeningPopulation();
  const others = people.length - clientsAndStaff;
  const screen = useRescreen();
  const { progress, result } = screen;

  if (screen.isRunning && progress) {
    const percent = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
    return (
      <div className="grid gap-2" role="status">
        <p className="text-sm text-nw-ink">
          Screening {count(progress.done)} of {count(progress.total)} people
        </p>
        <div
          className="ds-meter"
          role="progressbar"
          aria-label="Screening progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <i style={{ width: `${percent}%` }} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="ds-meta">
            {plural(progress.alerts, 'possible match', 'possible matches')} so far. Keep this window
            open.
          </span>
          <DsButton size="sm" onClick={screen.cancel}>
            Stop
          </DsButton>
        </div>
      </div>
    );
  }

  const again = (label: string) => (
    <DsButton
      size="sm"
      disabled={isLoading || people.length === 0 || entitiesFailed}
      onClick={() => screen.start(listId, people)}
    >
      {label}
    </DsButton>
  );

  if (screen.error) {
    return (
      <Notice
        kind="error"
        title={`Screening stopped after ${count(progress?.done ?? 0)} of ${count(progress?.total ?? 0)} people.`}
        action={again('Run again')}
      >
        {errorText(screen.error)} It is safe to run again: a match is never raised twice.
      </Notice>
    );
  }

  if (result) {
    return (
      <Notice
        kind={result.alerts ? 'attention' : 'neutral'}
        title={
          result.cancelled
            ? `Stopped. ${count(result.done)} of ${count(result.total)} people were screened.`
            : `${plural(result.done, 'person', 'people')} screened against ${listName}.`
        }
        action={result.cancelled ? again('Carry on') : undefined}
      >
        {result.alerts
          ? `${plural(result.alerts, 'possible match', 'possible matches')} raised. Decide each one under “Possible matches” on the Screening lists page.`
          : 'No new possible matches.'}
      </Notice>
    );
  }

  return (
    <div className="grid gap-2">
      <div>
        <DsButton
          variant="primary"
          disabled={isLoading || people.length === 0 || entitiesFailed}
          onClick={() => screen.start(listId, people)}
        >
          Screen everyone against this list now
        </DsButton>
      </div>
      <p className="ds-meta">
        {isLoading
          ? 'Loading clients, staff, companies and trusts.'
          : entitiesFailed
            ? 'The company and trust records could not be loaded, so screening now would leave them out. Reload the page to try again.'
            : people.length === 0
              ? 'There is nobody to screen yet.'
              : `Checks all ${plural(clientsAndStaff, 'client and staff member', 'clients and staff members')}${others ? `, and ${plural(others, 'company, trust or person behind one', 'companies, trusts and people behind them')},` : ''} against this list and raises a possible match for a person to decide. It runs in this window. The nightly job does the same after a list changes, so use this when you do not want to wait.`}
      </p>
    </div>
  );
}
