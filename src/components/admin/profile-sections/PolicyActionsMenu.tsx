/**
 * The ⋯ menu on a policy's heading strip: refresh from the provider, archive
 * or reinstate, and delete. Split out of `PolicyTable` to keep that file to
 * the layout.
 */
import { Archive, MoreHorizontal, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';

import { Button } from '../../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu';
import type { PolicyRecord } from './PolicyTable';

interface PolicyActionsMenuProps {
  policy: PolicyRecord;
  onArchive: (policy: PolicyRecord) => void;
  onReinstate?: (policy: PolicyRecord) => void;
  onDelete: (policy: PolicyRecord) => void;
  onRefreshFromProvider?: (policy: PolicyRecord) => void;
  canRefreshPolicy?: (policy: PolicyRecord) => boolean;
  refreshingPolicyId?: string | null;
}

export function PolicyActionsMenu({
  policy,
  onArchive,
  onReinstate,
  onDelete,
  onRefreshFromProvider,
  canRefreshPolicy,
  refreshingPolicyId,
}: PolicyActionsMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="More policy actions">
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {!policy.archived &&
          onRefreshFromProvider &&
          (!canRefreshPolicy || canRefreshPolicy(policy)) && (
            <DropdownMenuItem
              onClick={() => {
                if (refreshingPolicyId !== policy.id) onRefreshFromProvider(policy);
              }}
              disabled={refreshingPolicyId === policy.id}
            >
              <RefreshCw
                className={`mr-2 h-4 w-4 ${refreshingPolicyId === policy.id ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh from provider
            </DropdownMenuItem>
          )}
        {!policy.archived && (
          <DropdownMenuItem onClick={() => onArchive(policy)}>
            <Archive className="mr-2 h-4 w-4" aria-hidden="true" />
            Archive
          </DropdownMenuItem>
        )}
        {policy.archived && onReinstate && (
          <DropdownMenuItem onClick={() => onReinstate(policy)}>
            <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />
            Reinstate
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-red-700 focus:text-red-700"
          onClick={() => onDelete(policy)}
        >
          <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
          Delete permanently
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
