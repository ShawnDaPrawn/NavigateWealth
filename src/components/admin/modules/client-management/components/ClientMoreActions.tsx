/** What can be done for the client whose page is open, beside the page's own buttons. */
import { FileText, Fingerprint, KeyRound, MoreHorizontal } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Button } from '../../../../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import { useCurrentUserPermissions } from '../../personnel/shell';
import type { Client } from '../types';

export function ClientMoreActions({
  client: { id, firstName, lastName, email },
  onOpenKeys,
  onCopyId,
}: {
  client: Client;
  onOpenKeys: () => void;
  onCopyId: () => void;
}) {
  const navigate = useNavigate();
  const { can } = useCurrentUserPermissions();
  const startRecord = () =>
    // The client's name travels beside the address, not in it.
    navigate('/admin?module=advice-engine&tab=records&record=new', {
      state: { adviceFor: { id, name: `${firstName} ${lastName}`.trim(), email } },
    });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label="More actions">
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {can('advice-engine') && (
          <DropdownMenuItem onClick={startRecord}>
            <FileText className="mr-2 h-4 w-4" aria-hidden="true" />
            New Record of Advice
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={onOpenKeys}>
          <KeyRound className="mr-2 h-4 w-4" aria-hidden="true" />
          Key inspector
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onCopyId}>
          <Fingerprint className="mr-2 h-4 w-4" aria-hidden="true" />
          Copy internal ID
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
