/**
 * The "Portal agent" card on a provider's page (design PM-Provider): whether
 * the agent can sign in to the provider's portal, which products it reads and
 * how its runs start, and how the last run went.
 *
 * Changing the sign-in and starting a run still happen on the provider's
 * integration page (Provider setup, Portal automation), which the two buttons
 * open, because a run can stop to ask for the one-time PIN and only that page
 * takes it.
 */
import { cn } from '../../../../ui/utils';
import { DsButton } from '../../../layout/page';
import { usePortalAgent } from '../hooks/usePortalAgent';
import type { ProviderProductRow } from '../providerPage';

export function ProviderPortalCard({
  providerId,
  rows,
  onOpen,
}: {
  providerId: string;
  rows: ProviderProductRow[];
  onOpen: (section: 'setup' | 'portal', categoryId?: string) => void;
}) {
  const { view, loading, connectionsFailed, runsFailed } = usePortalAgent(providerId, rows);

  return (
    <section className="ds-card overflow-hidden" aria-labelledby="provider-portal">
      <div className="flex flex-wrap items-center gap-2 border-b border-nw-line px-4 py-3">
        <h2 id="provider-portal" className="text-sm font-semibold text-nw-ink">
          Portal agent
        </h2>
        {view && <span className={cn('ds-pill', view.status.tone)}>{view.status.label}</span>}
        {runsFailed && (
          <p className="ds-meta w-full text-amber-800">
            The last run of some products could not be loaded.
          </p>
        )}
      </div>
      {loading ? (
        <p className="px-4 py-6 text-sm text-nw-text-3">Loading the portal agent…</p>
      ) : connectionsFailed ? (
        <p className="px-4 py-6 text-sm text-amber-800">
          The portal sign-in could not be loaded. Reload the page to try again.
        </p>
      ) : !view ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
          <p className="text-sm text-nw-text-2">
            No portal sign-in is set up for this provider, so its data comes from statements,
            spreadsheets or an outside agent.
          </p>
          <DsButton onClick={() => onOpen('setup')}>Set up sign-in</DsButton>
        </div>
      ) : (
        <>
          <dl className="grid gap-x-6 gap-y-3 px-4 py-4 text-[14px] sm:grid-cols-[140px_1fr]">
            <dt className="ds-lbl sm:pt-0.5">Portal sign-in</dt>
            <dd className="text-nw-ink">{view.signIn}</dd>
            <dt className="ds-lbl sm:pt-0.5">Runs</dt>
            <dd className="text-nw-ink">{view.runs}</dd>
            <dt className="ds-lbl sm:pt-0.5">Last run</dt>
            <dd className="text-nw-ink">
              {view.lastRun ? (
                <>
                  <span className="tabular-nums">{view.lastRun.when}</span>
                  <span
                    className={cn('ml-2', view.lastRun.failed ? 'text-red-700' : 'text-nw-text-2')}
                  >
                    {view.lastRun.detail}
                  </span>
                </>
              ) : (
                <span className="text-nw-text-3">No run yet</span>
              )}
            </dd>
          </dl>
          <div className="flex flex-wrap gap-2 border-t border-nw-line-soft px-4 py-3">
            <DsButton onClick={() => onOpen('setup')}>{view.signInAction}</DsButton>
            <DsButton
              onClick={() => onOpen('portal', view.runCategoryId)}
              disabled={!view.running && !view.canRun}
              title={
                view.running || view.canRun ? undefined : 'A run can start once the sign-in works.'
              }
            >
              {view.running ? 'Follow the run' : 'Start a run'}
            </DsButton>
          </div>
        </>
      )}
    </section>
  );
}
