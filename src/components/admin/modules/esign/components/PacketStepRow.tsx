import { ArrowUpDown, Trash2 } from 'lucide-react';
import { Badge } from '../../../../ui/badge';
import { Button } from '../../../../ui/button';

/** One step of the chain that is being put together. */
export function PacketStepRow({
  number,
  name,
  version,
  isLast,
  onMove,
  onRemove,
}: {
  number: number;
  name?: string;
  version?: number;
  isLast: boolean;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex items-center gap-2 border rounded-md p-2 text-xs">
      <Badge variant="outline">Step {number}</Badge>
      <span className="flex-1 truncate font-medium">
        {name}
        <span className="text-muted-foreground ml-1">v{version}</span>
      </span>
      <Button
        aria-label={`Move step ${number} up`}
        size="icon"
        variant="ghost"
        onClick={() => onMove(-1)}
        disabled={number === 1}
      >
        <ArrowUpDown className="h-3.5 w-3.5 rotate-180" />
      </Button>
      <Button
        aria-label={`Move step ${number} down`}
        size="icon"
        variant="ghost"
        onClick={() => onMove(1)}
        disabled={isLast}
      >
        <ArrowUpDown className="h-3.5 w-3.5" />
      </Button>
      <Button aria-label={`Remove step ${number}`} size="icon" variant="ghost" onClick={onRemove}>
        <Trash2 className="h-3.5 w-3.5 text-red-500" />
      </Button>
    </div>
  );
}
