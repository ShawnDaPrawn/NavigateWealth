import { useState } from 'react';
import { Check, ChevronsUpDown, Users, X } from 'lucide-react';
import { Button } from '../../../../ui/button';
import { Badge } from '../../../../ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '../../../../ui/popover';
import type { SelectedClient } from './eventAttendees';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '../../../../ui/command';
import { cn } from '../../../../ui/utils';
import { useClients } from '../../../../../hooks/useClients';
import { useSearchInputAutofillGuard } from '@/shared/forms/useSearchInputAutofillGuard';

export function EventClients({
  selectedClients,
  onChange,
}: {
  selectedClients: SelectedClient[];
  onChange: (clients: SelectedClient[]) => void;
}) {
  const [clientsOpen, setClientsOpen] = useState(false);
  const clientSearchInputGuard = useSearchInputAutofillGuard({
    id: 'calendar-event-client-search',
  });
  const { data: clients = [], isLoading: isLoadingClients, isError: clientsFailed } = useClients();
  const remove = (id: string) => onChange(selectedClients.filter((c) => c.id !== id));
  return (
    <>
      {' '}
      <Popover open={clientsOpen} onOpenChange={setClientsOpen} modal>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={clientsOpen}
            aria-label="Add clients"
            className="h-10 w-full justify-between border-gray-200 font-normal text-muted-foreground"
          >
            <span className="flex items-center gap-2">
              <Users className="h-4 w-4 text-gray-500" />
              {selectedClients.length === 0 ? 'Add a client' : `${selectedClients.length} selected`}
            </span>
            <ChevronsUpDown className="h-4 w-4 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-(--radix-popover-trigger-width) p-0" align="start">
          <Command>
            <CommandInput
              {...(clientSearchInputGuard as React.ComponentProps<typeof CommandInput>)}
              placeholder="Search by name or email"
            />
            <CommandList>
              <CommandEmpty>
                {isLoadingClients
                  ? 'Loading clients…'
                  : clientsFailed
                    ? "Couldn't load clients. Close and reopen the list to try again."
                    : 'No client found.'}
              </CommandEmpty>
              <CommandGroup className="max-h-56 overflow-auto">
                {clients.map((client) => {
                  const selected = selectedClients.some((c) => c.id === client.id);
                  return (
                    <CommandItem
                      key={client.id}
                      value={client.id}
                      keywords={[client.full_name, client.email]}
                      onSelect={() =>
                        selected
                          ? remove(client.id)
                          : onChange([
                              ...selectedClients,
                              {
                                id: client.id,
                                details: {
                                  name: client.full_name,
                                  email: client.email,
                                  type: 'client',
                                },
                              },
                            ])
                      }
                    >
                      <Check
                        className={cn('mr-2 h-4 w-4', selected ? 'opacity-100' : 'opacity-0')}
                      />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate">{client.full_name}</span>
                        <span className="truncate text-xs text-muted-foreground">
                          {client.email}
                        </span>
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {selectedClients.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selectedClients.map(({ id, details }) => {
            const name =
              typeof details.name === 'string' && details.name
                ? details.name
                : clients.find((client) => client.id === id)?.full_name || 'Saved client';
            return (
              <Badge
                key={id}
                variant="secondary"
                className="min-h-7 max-w-full gap-1 rounded-full pl-3 pr-1 font-normal"
              >
                <span className="truncate">{name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${name}`}
                  onClick={() => remove(id)}
                  className="rounded-full p-0.5 hover:bg-gray-300"
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            );
          })}
        </div>
      )}
    </>
  );
}
