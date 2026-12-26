import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { APIError } from '../../../../../utils/api/client';
import { useAuth } from '../../../../auth/AuthContext';
import { Skeleton } from '../../../../ui/skeleton';
import { DsButton, DsMeta, DsSection, useConfirm } from '../../../layout/page';
import { useTaskClient } from '../hooks/useTaskClient';
import { clientLabel, type ClientOption } from '../taskClientApi';
import { clientAddress } from '../taskLink';
import type { Task } from '../types';
import { ClientSearch } from './ClientSearch';

type Props = { task: Task; editable: boolean };

export function TaskClient(props: Props) {
  const viewer = useAuth().user?.id;
  if (!viewer || props.task.is_template) return null;
  return <ClientLink key={viewer} viewer={viewer} {...props} />;
}

function ClientLink({ task, viewer, editable: canEdit }: Props & { viewer: string }) {
  const { view, change, edit } = useTaskClient(task, viewer);
  const editable =
    canEdit &&
    edit &&
    !!task.created_at &&
    ['new', 'in_progress', 'waiting_client', 'waiting_provider', 'blocked'].includes(task.status);
  const [choosing, setChoosing] = useState(false);
  const { confirm, confirmDialog } = useConfirm();
  if (!view) return null;
  if (view.isError)
    return (
      <div role="alert">
        Could not load the client link.{' '}
        <DsButton size="sm" onClick={() => void view.refetch()}>
          Retry client
        </DsButton>
      </div>
    );
  if (!view.data) return <Skeleton className="h-12" aria-label="Loading client link" />;
  const { client, unavailable, revision } = view.data;
  const linked = !!client || unavailable;
  const busy = change.isPending || view.isFetching;
  async function save(next: ClientOption | null) {
    if (!editable || busy) return;
    if (
      linked &&
      !(await confirm({
        title: next ? 'Replace linked client?' : 'Unlink client?',
        description: next ? (
          <span className="[overflow-wrap:anywhere]">
            Link this task to {clientLabel(next)} instead?
          </span>
        ) : (
          'The task and client record will both be kept.'
        ),
        confirmLabel: next ? 'Replace client' : 'Unlink',
        destructive: !next,
      }))
    )
      return;
    setChoosing(false);
    change.mutate({
      clientId: next?.id ?? null,
      expectedRevision: revision,
      expectedCreatedAt: task.created_at,
    });
  }
  return (
    <DsSection title="Client" className="min-w-0 text-sm [overflow-wrap:anywhere]">
      {editable && confirmDialog}
      <fieldset className="grid min-w-0 gap-2" disabled={busy}>
        <div className="flex flex-wrap items-center gap-2">
          {client ? (
            <a
              href={clientAddress(client.id)}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 font-medium text-nw-violet hover:underline"
              title="Open client in a new tab"
            >
              {clientLabel(client)} <ExternalLink className="inline size-4" aria-hidden="true" />
            </a>
          ) : (
            <DsMeta>{unavailable ? 'Linked client unavailable.' : 'No linked client.'}</DsMeta>
          )}
          {editable && (
            <>
              <DsButton
                size="sm"
                aria-expanded={choosing}
                onClick={() => {
                  change.reset();
                  setChoosing(!choosing);
                }}
              >
                {choosing ? 'Close search' : linked ? 'Change client' : 'Link client'}
              </DsButton>
              {linked && !choosing && (
                <DsButton variant="ghost" size="sm" onClick={() => void save(null)}>
                  Unlink client
                </DsButton>
              )}
            </>
          )}
        </div>
        {change.isPending && <p role="status">Updating client link</p>}
        {change.isError && (
          <p role="alert">
            {change.error instanceof APIError && change.error.statusCode === 409
              ? 'The task or client link changed. Review the current link before trying again.'
              : 'Could not confirm the change. Check the current link and try again.'}
          </p>
        )}
        {editable && choosing && (
          <ClientSearch viewer={viewer} current={client?.id} choose={save} />
        )}
      </fieldset>
    </DsSection>
  );
}
