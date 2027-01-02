/** One of the people the advice is for: found by name or email, and shown once chosen. */
import { Loader2 } from 'lucide-react';
import { Input } from '../../../../ui/input';
import { DsButton } from '../../../layout/page';
import { useClientSearch } from '../hooks/useClientSearch';

export interface ChosenClient {
  id: string;
  name: string;
  email: string;
}

export function ClientChoice({
  label,
  chosen,
  onChoose,
  leaveOut,
  autoFocus,
}: {
  /** What the search field is called: "First client". */
  label: string;
  chosen: ChosenClient | null;
  onChoose: (client: ChosenClient | null) => void;
  /** Somebody who is on the record already. */
  leaveOut?: string;
  autoFocus?: boolean;
}) {
  const { searchTerm, setSearchTerm, results, isSearching, searchFailed, retrySearch } =
    useClientSearch();

  if (chosen) {
    return (
      <div className="flex min-h-12 items-center gap-3 rounded-[6px] border border-nw-violet bg-nw-violet-tint px-3 py-2">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold [overflow-wrap:anywhere] text-nw-ink">
            {chosen.name}
          </span>
          <span className="block text-[13px] [overflow-wrap:anywhere] text-nw-text-3">
            {chosen.email}
          </span>
        </span>
        <DsButton size="sm" aria-label={`Change ${chosen.name}`} onClick={() => onChoose(null)}>
          Change
        </DsButton>
      </div>
    );
  }

  const found = results.filter(({ user_id }) => user_id !== leaveOut);
  return (
    <div className="grid gap-1.5">
      <Input
        type="search"
        autoComplete="off"
        autoFocus={autoFocus}
        aria-label={label}
        placeholder="Search by name or email"
        value={searchTerm}
        onChange={(event) => setSearchTerm(event.target.value)}
      />
      {searchTerm.trim().length >= 2 && (
        <div aria-live="polite" className="text-sm text-nw-text-2">
          {searchFailed ? (
            <span className="flex flex-wrap items-center gap-2">
              The search did not work.
              <DsButton size="sm" onClick={retrySearch}>
                Try again
              </DsButton>
            </span>
          ) : isSearching ? (
            <span className="flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Searching
            </span>
          ) : found.length === 0 ? (
            'No client matches.'
          ) : (
            <ul className="m-0 grid list-none gap-1 p-0">
              {found.map(({ user_id, first_name, last_name, email }) => {
                const name = [first_name, last_name].filter(Boolean).join(' ') || email;
                return (
                  <li key={user_id}>
                    <button
                      type="button"
                      onClick={() => {
                        onChoose({ id: user_id, name, email });
                        setSearchTerm('');
                      }}
                      className="w-full rounded-[6px] border border-nw-line bg-white px-3 py-2 text-left transition-colors hover:border-nw-violet hover:bg-nw-violet-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nw-violet"
                    >
                      <span className="block text-sm font-semibold text-nw-ink">{name}</span>
                      <span className="block text-[13px] [overflow-wrap:anywhere] text-nw-text-3">
                        {email}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
