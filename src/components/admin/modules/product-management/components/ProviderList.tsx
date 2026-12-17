import { Building2, MoreHorizontal, Plus } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import { DsButton } from '../../../layout/page';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../../../ui/table';
import { Button } from '../../../../ui/button';
import { ImageWithFallback } from '../../../../shared/ImageWithFallback';
import {
  Provider,
  getPortalAutomationCategoryOptions,
  getProductCategoryLabel,
  type PortalConnectionState,
} from '../types';
import {
  describeConnection,
  type ConnectionTone,
} from '../integrations/connections/connectionPresentation';

/** The badge class for each sign-in tone (`.ds-pill` in admin-ds.css). */
const PILL: Record<ConnectionTone, string> = {
  good: 'ds-pill ok',
  bad: 'ds-pill bad',
  warn: 'ds-pill warn',
  busy: 'ds-pill info',
  neutral: 'ds-pill',
};

interface ProviderListProps {
  providers: Provider[];
  isLoading: boolean;
  onEdit: (provider: Provider) => void;
  /** Open the provider's page (design PM-Provider). */
  onOpen?: (provider: Provider) => void;
  /** Delete from the row's ⋯ menu (PM-Providers). */
  onDelete?: (provider: Provider) => void;
  /** True when the list is empty because of a search, not because nothing exists. */
  isFiltered?: boolean;
  /** "Add provider" in the empty state. */
  onAdd?: () => void;
  /** The portal sign-in state by provider id; null while it loads or when it failed. */
  signIn?: Record<string, PortalConnectionState> | null;
  /** Inbox arrivals waiting for a decision, by provider id; null while unknown. */
  waiting?: Record<string, number> | null;
}

export function ProviderList({
  providers,
  isLoading,
  onEdit,
  onOpen,
  onDelete,
  isFiltered,
  onAdd,
  signIn,
  waiting,
}: ProviderListProps) {
  if (!isLoading && providers.length === 0 && !isFiltered) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-nw-line bg-white px-6 py-14 text-center">
        <Building2 className="h-8 w-8 text-nw-text-3" aria-hidden="true" />
        <h2 className="text-base font-semibold text-nw-ink">No providers configured</h2>
        <p className="max-w-md text-sm text-nw-text-3">
          Add the product providers you work with. They are used in policies, FNAs and
          integrations.
        </p>
        {onAdd && (
          <Button onClick={onAdd}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add provider
          </Button>
        )}
      </div>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-[64px]">Logo</TableHead>
          <TableHead>Provider</TableHead>
          <TableHead>Categories</TableHead>
          <TableHead className="w-[90px]">Products</TableHead>
          <TableHead className="hidden md:table-cell">Portal sign-in</TableHead>
          <TableHead className="hidden w-[90px] sm:table-cell">Inbox</TableHead>
          <TableHead className="w-[110px]">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {isLoading ? (
          <TableRow>
            <TableCell colSpan={7} className="h-24 text-center text-nw-text-3">
              Loading providers…
            </TableCell>
          </TableRow>
        ) : providers.length === 0 ? (
          <TableRow>
            <TableCell colSpan={7} className="h-24 text-center text-nw-text-3">
              No providers match your search.
            </TableCell>
          </TableRow>
        ) : (
          providers.map((provider, providerIndex) => {
            const categories = [
              ...new Set(getPortalAutomationCategoryOptions(provider.categoryIds)),
            ];
            return (
              <TableRow key={`${provider.id}-${providerIndex}`}>
                <TableCell>
                  {/* PM-Providers: a small rounded logo tile, initials when there is no logo */}
                  <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg bg-nw-violet-50 text-[11.5px] font-semibold text-nw-violet">
                    {provider.logo ? (
                      <ImageWithFallback
                        src={provider.logo}
                        alt={provider.name}
                        className="h-full w-full bg-white object-contain p-0.5"
                      />
                    ) : (
                      provider.name.slice(0, 2).toUpperCase()
                    )}
                  </span>
                </TableCell>
                <TableCell className="font-medium">
                  {onOpen ? (
                    <button
                      type="button"
                      onClick={() => onOpen(provider)}
                      className="rounded text-left font-medium text-nw-ink hover:text-nw-violet hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
                    >
                      {provider.name}
                    </button>
                  ) : (
                    provider.name
                  )}
                </TableCell>
                <TableCell>
                  <span className="ds-meta">
                    {categories.length > 0
                      ? categories.map(getProductCategoryLabel).join(' · ')
                      : 'No products configured'}
                  </span>
                </TableCell>
                <TableCell className="tabular-nums">{categories.length}</TableCell>
                <TableCell className="hidden md:table-cell">
                  {signIn?.[provider.id] ? (
                    <span className={PILL[describeConnection(signIn[provider.id]).tone]}>
                      {describeConnection(signIn[provider.id]).label}
                    </span>
                  ) : (
                    <span className="text-nw-text-3">–</span>
                  )}
                </TableCell>
                <TableCell className="hidden tabular-nums sm:table-cell">
                  {waiting?.[provider.id] ? (
                    <span className="text-nw-ink">{waiting[provider.id]} waiting</span>
                  ) : (
                    <span className="text-nw-text-3">–</span>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-1">
                    <DsButton
                      size="sm"
                      onClick={() => onEdit(provider)}
                      aria-label={`Edit ${provider.name}`}
                    >
                      Edit
                    </DsButton>
                    {onDelete && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <DsButton
                            size="sm"
                            variant="ghost"
                            aria-label={`More actions for ${provider.name}`}
                          >
                            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                          </DsButton>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            className="text-red-700 focus:text-red-700"
                            onSelect={() => onDelete(provider)}
                          >
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            );
          })
        )}
      </TableBody>
    </Table>
  );
}
