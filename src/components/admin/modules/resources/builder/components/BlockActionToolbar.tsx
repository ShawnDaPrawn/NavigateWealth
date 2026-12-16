/**
 * Move, duplicate and delete for the selected block, in the page margin. A
 * touch screen uses the inspector's Settings, which carry the same actions.
 *
 * Only the selected block has one. The toolbar is taller than a short block,
 * so a toolbar per block, shown on hover, overlapped the next block's: a
 * click on Delete could reach the next block's Move up, and moving the mouse
 * across the next block to reach a button handed the hover to that block.
 */
import { ChevronDown, ChevronUp, Copy, Trash2 } from 'lucide-react';
import { cn } from '../../../../../ui/utils';

const BUTTON =
  'w-6 h-6 flex items-center justify-center rounded bg-white border border-nw-line shadow-sm transition-colors';
const ACTIVE =
  'text-nw-text-2 hover:bg-nw-violet-tint hover:text-nw-violet hover:border-nw-violet-100';
const DISABLED = 'text-gray-300 cursor-not-allowed';

export const BlockActionToolbar = ({
  blockId,
  isFirst,
  isLast,
  onMove,
  onDuplicate,
  onDelete,
}: {
  blockId: string;
  isFirst: boolean;
  isLast: boolean;
  onMove?: (id: string, direction: 'up' | 'down') => void;
  onDuplicate?: (id: string) => void;
  onDelete?: (id: string) => void;
}) => (
  <div
    className="absolute -right-9 top-0 z-20 flex flex-col gap-0.5 [@media(hover:none)]:invisible"
    onClick={(e) => e.stopPropagation()}
  >
    <button
      onClick={(e) => {
        e.stopPropagation();
        onMove?.(blockId, 'up');
      }}
      disabled={isFirst}
      className={cn(BUTTON, isFirst ? DISABLED : ACTIVE)}
      title="Move up (Alt+↑)"
      aria-label="Move up"
    >
      <ChevronUp className="w-3.5 h-3.5" />
    </button>
    <button
      onClick={(e) => {
        e.stopPropagation();
        onMove?.(blockId, 'down');
      }}
      disabled={isLast}
      className={cn(BUTTON, isLast ? DISABLED : ACTIVE)}
      title="Move down (Alt+↓)"
      aria-label="Move down"
    >
      <ChevronDown className="w-3.5 h-3.5" />
    </button>
    <button
      onClick={(e) => {
        e.stopPropagation();
        onDuplicate?.(blockId);
      }}
      className={cn(BUTTON, ACTIVE)}
      title="Duplicate (Ctrl+D)"
      aria-label="Duplicate"
    >
      <Copy className="w-3.5 h-3.5" />
    </button>
    <button
      onClick={(e) => {
        e.stopPropagation();
        onDelete?.(blockId);
      }}
      className={cn(
        BUTTON,
        'text-nw-text-2 hover:bg-red-50 hover:text-red-500 hover:border-red-200',
      )}
      title="Delete (Del)"
      aria-label="Delete"
    >
      <Trash2 className="w-3.5 h-3.5" />
    </button>
  </div>
);
