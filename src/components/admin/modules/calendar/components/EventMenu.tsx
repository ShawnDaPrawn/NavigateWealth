import { MoreHorizontal } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import { Button } from '../../../../ui/button';

/** What can be done with an event besides changing it. Draws nothing when that is nothing. */
export function EventMenu({
  eventId,
  onUpdateStatus,
  onDelete,
}: {
  eventId: string;
  /** Left out when the event can no longer be marked completed or cancelled. */
  onUpdateStatus?: (id: string, status: 'completed' | 'cancelled') => void;
  onDelete?: (id: string) => void;
}) {
  if (!onUpdateStatus && !onDelete) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label="More event actions">
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {onUpdateStatus && (
          <>
            <DropdownMenuItem onSelect={() => onUpdateStatus(eventId, 'completed')}>
              Mark as completed
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onUpdateStatus(eventId, 'cancelled')}>
              Mark as cancelled
            </DropdownMenuItem>
          </>
        )}
        {onDelete && (
          <DropdownMenuItem
            onSelect={() => onDelete(eventId)}
            className="text-red-600 focus:bg-red-50 focus:text-red-700"
          >
            Delete
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
