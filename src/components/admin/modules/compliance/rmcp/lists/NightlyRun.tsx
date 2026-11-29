/**
 * What the nightly job last did, read from its heartbeat. The full card sits
 * on RMCP → Automation with "Run now"; the short one sits on the Overview.
 */
import { toast } from 'sonner';
import { DsButton, DsCard, DsCardBody, DsCardHead, DsMeta, Notice } from '../../../../layout/page';
import { complianceApi, errorText } from '../../api';
import { formatDateTime } from '../../format';
import { useComplianceMutation, useScreeningHistory } from '../../hooks';
import { ConfigCard } from '../config/configParts';
import { NIGHTLY_TIME, nightlyLines } from './nightly';

const NOT_RUN = 'The nightly job has not run yet.';

/** RMCP → Automation: the last run in full, and "Run now" for an approver. */
export function NightlyRunCard({ canRun }: { canRun: boolean }) {
  const history = useScreeningHistory();
  const run = useComplianceMutation(() => complianceApi.runNightly());
  const heartbeat = history.data?.nightly ?? null;

  return (
    <ConfigCard
      title="Nightly job"
      hint={`Runs every night at ${NIGHTLY_TIME}, with nobody signed in.`}
      actions={
        canRun && (
          <DsButton
            disabled={run.isPending}
            onClick={() =>
              run.mutate(undefined, {
                onSuccess: (result) =>
                  result.errors.length
                    ? toast.error('The nightly job ran, but a step failed. See below.')
                    : toast.success('The nightly job ran'),
                onError: (error) => toast.error(errorText(error)),
              })
            }
          >
            {run.isPending ? 'Running' : 'Run now'}
          </DsButton>
        )
      }
    >
      <div className="ds-card-b grid gap-3 text-sm text-nw-text">
        <ul className="grid list-disc gap-1 pl-5">
          <li>Starts a draft review for every rating that expires within the lead time below.</li>
          <li>
            Screens every client and staff member against any list that changed since it was last
            screened. A long list is done a part at a time and carries on through the night.
          </li>
          <li>Checks that the sanctions list FICA requires is loaded and not out of date.</li>
          <li>
            Emails the people who approve in Compliance one digest, only on nights when something
            needs attention.
          </li>
        </ul>
        <p>
          Approvers are also emailed, and given a task, when a report is sent for approval, a
          concern is raised or a sanctions match is confirmed. Whoever prepared a report is emailed
          when it is approved or sent back.
        </p>
        {history.isLoading ? (
          <p role="status" className="text-nw-text-2">
            Checking when it last ran.
          </p>
        ) : history.isError ? (
          <Notice kind="error" title="The last run could not be loaded.">
            Reload the page to try again.
          </Notice>
        ) : heartbeat ? (
          <div className="grid gap-2" aria-label="Last nightly run">
            <p>
              <b className="font-semibold text-nw-ink">
                Last ran {formatDateTime(heartbeat.finishedAt)}.
              </b>{' '}
              <span className="text-nw-text-2">Started by: {heartbeat.trigger}.</span>
            </p>
            <ul className="grid list-disc gap-1 pl-5">
              {nightlyLines(heartbeat).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {heartbeat.errors.length > 0 && (
              <Notice
                kind="error"
                title={
                  heartbeat.errors.length === 1
                    ? 'One step failed. The other steps still ran.'
                    : `${heartbeat.errors.length} steps failed. The other steps still ran.`
                }
              >
                {heartbeat.errors.join(' ')}
              </Notice>
            )}
          </div>
        ) : (
          <Notice kind="attention" title={NOT_RUN}>
            The schedule only runs once the operator has applied the scheduling migration to the
            database. Until then, nothing happens overnight and no digest is sent.
            {canRun ? ' You can run it by hand with “Run now”.' : ''}
          </Notice>
        )}
      </div>
    </ConfigCard>
  );
}

/** Overview → Today: one line on the last nightly run. */
export function NightlyStatusCard({ onOpen }: { onOpen: () => void }) {
  const history = useScreeningHistory();
  // The Overview is not the place for a second error: Automation shows it.
  if (!history.data) return null;
  const heartbeat = history.data.nightly;

  return (
    <DsCard aria-label="Nightly job">
      <DsCardHead
        as="h3"
        title="Nightly job"
        actions={
          <DsButton size="sm" variant="ghost" onClick={onOpen}>
            Automation
          </DsButton>
        }
      />
      <DsCardBody>
        {heartbeat ? (
          <>
            <p className="text-sm text-nw-ink">Last ran {formatDateTime(heartbeat.finishedAt)}.</p>
            <DsMeta className="block">
              {heartbeat.errors.length
                ? 'A step failed. Open Automation to see which.'
                : nightlyLines(heartbeat).slice(0, 2).join(' ')}
            </DsMeta>
          </>
        ) : (
          <DsMeta>{NOT_RUN} Due reviews and re-screening wait for a person until it does.</DsMeta>
        )}
      </DsCardBody>
    </DsCard>
  );
}
