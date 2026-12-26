/**
 * Which client a submission is from, and why we think so. A match that is not
 * certain links nobody: staff choose. Once it has a task, the task holds the
 * client, and it is changed there.
 */
import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Button } from '../../../../ui/button';
import { Skeleton } from '../../../../ui/skeleton';
import { DsCard, DsCardBody, DsCardHead, DsPill, type DsTone } from '../../../layout/page';
import {
  clientAddress,
  clientLabel,
  ClientSearch,
  PersonAvatar,
  type ClientOption,
} from '../../tasks/shell';
import { useSubmissionClient } from '../hooks/useSubmissionClient';
import type { SharedDetail, Submission, SubmissionClient as Found } from '../types';

const DETAIL: Record<SharedDetail, string> = {
  email: 'email address',
  phone: 'phone number',
  name: 'name',
};
const list = new Intl.ListFormat('en-ZA', { type: 'conjunction' });
const same = (shared: SharedDetail[]) => 'Same ' + list.format(shared.map((s) => DETAIL[s]));

function reason({ client, unavailable, from, shared, possible }: Found): string {
  if (unavailable) return 'It is linked to a client whose record you cannot open.';
  if (client)
    return {
      session: 'They were signed in to the client portal.',
      task: 'Linked on its task.',
      staff: 'Linked by a member of staff.',
      match: `${same(shared)} as the client record. They were not signed in, so check who you are speaking to.`,
    }[from];
  if (possible.length) return 'It may be one of these clients. Check before you link.';
  return {
    session: 'Their client record was not found.',
    task: 'Its task is not linked to a client.',
    staff: 'Not linked to a client.',
    match: 'Nobody on the client list has these details.',
  }[from];
}

function standing({ client, unavailable, from, possible }: Found): [string, DsTone?] {
  if (client) return [from === 'match' ? 'Matched' : 'Linked', 'ok'];
  if (unavailable) return ['Linked'];
  if (possible.length) return ['Check', 'warn'];
  return [from === 'match' ? 'New lead' : 'Not linked'];
}

function ClientLink({ client }: { client: ClientOption }) {
  return (
    <a
      href={clientAddress(client.id)}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-nw-violet [overflow-wrap:anywhere] hover:underline"
      title="Open client in a new tab"
    >
      {clientLabel(client)} <ExternalLink className="inline size-4" aria-hidden="true" />
    </a>
  );
}

export function SubmissionClient({ submission }: { submission: Submission }) {
  const { viewer, view, choose, canChange } = useSubmissionClient(submission);
  const [searching, setSearching] = useState(false);
  if (!viewer || !view) return null;

  const found = view.data;
  const busy = choose.isPending || view.isFetching;
  const link = (clientId: string | null) => {
    setSearching(false);
    choose.mutate(clientId);
  };
  const editable = canChange && (found?.from === 'match' || found?.from === 'staff');
  const linked = !!found && (!!found.client || found.unavailable);
  const [state, tone] = found ? standing(found) : [];
  return (
    <DsCard className="text-sm">
      <DsCardHead title="Client" actions={state && <DsPill tone={tone}>{state}</DsPill>} />
      <DsCardBody>
        {view.isError ? (
          <div role="alert">
            Could not load the client.{' '}
            <Button size="sm" variant="outline" onClick={() => void view.refetch()}>
              Try again
            </Button>
          </div>
        ) : !found ? (
          <Skeleton className="h-12" aria-label="Loading the client" />
        ) : (
          <fieldset className="grid min-w-0 gap-3" disabled={busy}>
            <div className="flex items-start gap-2.5">
              {found.client && <PersonAvatar name={found.client.name} aria-hidden="true" />}
              <div className="min-w-0">
                {found.client && <ClientLink client={found.client} />}
                <p className="text-sm text-nw-text-3">{reason(found)}</p>
                {found.adviser && (
                  <p className="text-sm text-nw-text-3">Adviser: {found.adviser}</p>
                )}
              </div>
            </div>
            {found.possible.map(({ client, shared }) => (
              <div key={client.id} className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1 basis-40">
                  <ClientLink client={client} />
                  <p className="text-sm text-nw-text-3">{same(shared)}</p>
                </div>
                {editable && (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={'Link ' + clientLabel(client)}
                    onClick={() => link(client.id)}
                  >
                    Link
                  </Button>
                )}
              </div>
            ))}
            {editable && (
              <div className="flex flex-wrap gap-2">
                {linked && (
                  <Button size="sm" variant="outline" onClick={() => link(null)}>
                    Not this client
                  </Button>
                )}
                {!!found.possible.length && (
                  <Button size="sm" variant="outline" onClick={() => link(null)}>
                    None of these
                  </Button>
                )}
                {!linked && (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-expanded={searching}
                    onClick={() => setSearching(!searching)}
                  >
                    {searching ? 'Close search' : 'Find a client'}
                  </Button>
                )}
              </div>
            )}
            {editable && searching && !linked && (
              <ClientSearch viewer={viewer} choose={(client) => link(client.id)} />
            )}
          </fieldset>
        )}
      </DsCardBody>
    </DsCard>
  );
}
