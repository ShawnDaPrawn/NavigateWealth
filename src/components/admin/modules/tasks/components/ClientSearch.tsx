import { useState } from 'react';
import { useDebouncedValue } from '../../../../../shared/hooks/useDebouncedValue';
import { Input } from '../../../../ui/input';
import { Skeleton } from '../../../../ui/skeleton';
import { DsButton, DsMeta } from '../../../layout/page';
import { useClientOptions } from '../hooks/useTaskClient';
import { clientLabel, type ClientOption } from '../taskClientApi';

/** Find a client by name or number, and link them. */
export function ClientSearch({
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
              <span className="min-w-0 flex-1 basis-40">{clientLabel(item)}</span>
              {item.id === current ? (
                <DsMeta>Linked</DsMeta>
              ) : (
                <DsButton
                  size="sm"
                  aria-label={'Link ' + clientLabel(item)}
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
