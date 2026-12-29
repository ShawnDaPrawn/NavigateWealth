import { MoreHorizontal } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import { Button } from '../../../../ui/button';
import type { EventMark, EventStatus } from '../types';

/** What can be done with an event besides changing it. Draws nothing when that is nothing. */
export function EventMenu({
  status,
  onMark,
  onDelete,
}: {
  status: EventStatus;
  onMark?: (mark: EventMark) => void;
  onDelete?: () => void;
}) {
  if (!onMark && !onDelete) return null;
  // One that was marked by mistake can be put back.
  const marks: EventMark[] =
    status === 'completed' || status === 'cancelled' ? ['scheduled'] : ['completed', 'cancelled'];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label="More event actions">
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {onMark &&
          marks.map((mark) => (
            <DropdownMenuItem key={mark} onSelect={() => onMark(mark)}>
              Mark as {mark}
            </DropdownMenuItem>
          ))}
        {onDelete && (
          <DropdownMenuItem
            onSelect={onDelete}
            className="text-red-600 focus:bg-red-50 focus:text-red-700"
          >
            Delete
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
