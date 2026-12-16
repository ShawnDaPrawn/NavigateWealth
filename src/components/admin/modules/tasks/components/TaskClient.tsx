import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { useDebouncedValue } from '../../../../../shared/hooks/useDebouncedValue';
import { APIError } from '../../../../../utils/api/client';
import { useAuth } from '../../../../auth/AuthContext';
import { Input } from '../../../../ui/input';
import { Skeleton } from '../../../../ui/skeleton';
import { DsButton, DsMeta, DsSection, useConfirm } from '../../../layout/page';
import { moduleSearchParams } from '../../../layout/moduleSearchParams';
import { useClientOptions, useTaskClient } from '../hooks/useTaskClient';
import type { ClientOption } from '../taskClientApi';
import type { Task } from '../types';

const display = (client: ClientOption) =>
  client.reference ? client.name + ' · ' + client.reference : client.name;

function clientAddress(id: string) {
  const params = moduleSearchParams('clients');
  params.set('client', id);
  params.set('ctab', 'notes');
  return '?' + params;
}

function ClientSearch({
  viewer,
  choose,
  current,
}: {
  viewer: string;
  choose: (client: ClientOption) => void;
  current?: string;
}) {
  const [search, setSearch] = useState('');
  const term = search.trim();
  const q = useDebouncedValue(term, 300);
  const results = useClientOptions(viewer, term === q ? q : '');
  return (
    <>
      <Input
        type="search"
        autoFocus
        autoComplete="off"
        maxLength={100}
        value={search}
        aria-label="Search clients"
        placeholder="Search by name or client number"
        onChange={(e) => setSearch(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.preventDefault();
        }}
      />
      {term.length < 2 ? (
        <DsMeta>Enter at least two characters.</DsMeta>
      ) : results.isError ? (
        <div role="alert">
          Could not search clients.{' '}
          <DsButton size="sm" onClick={() => void results.refetch()}>
            Retry search
          </DsButton>
        </div>
      ) : !results.data || q !== term ? (
        <Skeleton className="h-8" aria-label="Searching clients" />
      ) : (
        <>
          {!results.data.clients.length && <p role="status">No matching clients.</p>}
          {results.data.clients.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 flex-1 basis-40">{display(item)}</span>
              {item.id === current ? (
                <DsMeta>Linked</DsMeta>
              ) : (
                <DsButton
                  size="sm"
                  aria-label={'Link ' + display(item)}
                  onClick={() => choose(item)}
                >
                  Link
                </DsButton>
              )}
            </div>
          ))}
          {results.data.more && <DsMeta>Refine your search to see more matches.</DsMeta>}
        </>
      )}
    </>
  );
}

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
            Link this task to {display(next)} instead?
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
              {display(client)} <ExternalLink className="inline size-4" aria-hidden="true" />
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
