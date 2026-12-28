/**
 * Find one of the practice's clients by name or email address, so that the
 * document is linked to them and their details are filled in.
 */
import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Info, Search, UserCheck } from 'lucide-react';
import { Badge } from '../../../../ui/badge';
import { Button } from '../../../../ui/button';
import { Input } from '../../../../ui/input';
import { Label } from '../../../../ui/label';
import { useSearchInputAutofillGuard } from '@/shared/forms/useSearchInputAutofillGuard';
import { matchesTyped } from '../../../../../shared/utils/matchesTyped';
import type { ClientChoices, SystemClient } from '../hooks/useClientChoices';
import { samePerson } from '../recipientIdentity';
import type { SignerFormData } from '../types';

interface ClientSearchProps {
  choices: ClientChoices;
  /** People who are on the document already are not offered again. */
  others: readonly SignerFormData[];
  chosen: Pick<SystemClient, 'name' | 'email'> | null;
  onChoose: (client: SystemClient) => void;
  error?: string;
}

function Initials({ name, className }: { name: string; className: string }) {
  const words = name.split(' ').filter(Boolean);
  return (
    <div
      className={`flex items-center justify-center rounded-full font-semibold shrink-0 ${className}`}
      aria-hidden="true"
    >
      {words[0]?.[0]}
      {words.length > 1 && words[words.length - 1][0]}
    </div>
  );
}

export function ClientSearch({ choices, others, chosen, onChoose, error }: ClientSearchProps) {
  const { clients, loading, failed, load } = choices;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const guard = useSearchInputAutofillGuard({
    id: 'esign-recipients-system-client-search',
    role: 'combobox',
    ariaAutocomplete: 'list',
    ariaExpanded: open,
  });

  // Once, when the search opens. A list that failed waits for "Try again".
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const closeOutside = (event: MouseEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', closeOutside);
    return () => document.removeEventListener('mousedown', closeOutside);
  }, []);

  const found = clients.filter(
    ({ id, name, email, nationalId }) =>
      matchesTyped(query, [name, email, nationalId]) &&
      !others.some((other) => samePerson(other, { clientId: id, name, email })),
  );

  return (
    <div className="space-y-3">
      <Label className="text-sm font-medium text-gray-700">Search Clients</Label>
      <div ref={boxRef} className="relative">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
          <Input
            {...guard}
            placeholder="Search by name or email..."
            className="pl-9"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={(e) => {
              guard.onFocus?.(e);
              setOpen(true);
            }}
          />
        </div>

        {open && (
          <div className="absolute z-50 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg max-h-60 overflow-y-auto">
            {loading || failed || found.length === 0 ? (
              <div className="p-4 text-center text-sm text-gray-500">
                {loading && 'Loading clients...'}
                {failed && (
                  <>
                    <p>The clients could not be loaded.</p>
                    <Button type="button" variant="link" size="sm" onClick={load}>
                      Try again
                    </Button>
                  </>
                )}
                {!loading &&
                  !failed &&
                  (query ? 'No matching clients found' : 'No eligible clients available')}
              </div>
            ) : (
              found.slice(0, 20).map((client) => (
                <button
                  key={client.id}
                  type="button"
                  className="w-full text-left px-4 py-3 hover:bg-purple-50 transition-colors border-b border-gray-50 last:border-0"
                  onClick={() => {
                    onChoose(client);
                    setQuery(client.name);
                    setOpen(false);
                  }}
                >
                  <div className="flex items-center gap-3">
                    <Initials
                      name={client.name}
                      className="w-8 h-8 bg-purple-100 text-purple-700 text-xs"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">{client.name}</p>
                      <p className="text-xs text-gray-500 truncate">{client.email}</p>
                    </div>
                    <Badge variant="outline" className="text-xs shrink-0 capitalize">
                      {client.status}
                    </Badge>
                  </div>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {chosen && (
        <div className="flex items-center gap-3 p-3 bg-green-50 border border-green-200 rounded-lg">
          <Initials name={chosen.name} className="w-10 h-10 bg-green-100 text-green-700 text-sm" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-green-900">{chosen.name}</p>
            <p className="text-xs text-green-700">{chosen.email}</p>
          </div>
          <UserCheck className="h-5 w-5 text-green-600 shrink-0" />
        </div>
      )}

      {error && (
        <p className="text-xs text-red-500 flex items-center gap-1">
          <AlertCircle className="h-3.5 w-3.5" />
          {error}
        </p>
      )}

      <div className="flex items-start gap-2 p-3 bg-blue-50 border border-blue-200 rounded-lg">
        <Info className="h-4 w-4 text-blue-600 mt-0.5 shrink-0" />
        <p className="text-xs text-blue-800">
          When a system client is selected, this envelope will automatically appear on their client
          profile page for tracking and management.
        </p>
      </div>
    </div>
  );
}
