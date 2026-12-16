/**
 * The form builder's keyboard shortcuts, in a dialog opened from the top bar
 * or with "?". Replaces the strip of hints that sat above the page.
 */
import { Dialog, DialogContent, DialogTitle } from '../../../../../ui/dialog';

const SHORTCUTS: { keys: string[]; what: string }[] = [
  { keys: ['Ctrl', 'S'], what: 'Save' },
  { keys: ['Ctrl', 'Z'], what: 'Undo' },
  { keys: ['Ctrl', 'Shift', 'Z'], what: 'Redo' },
  { keys: ['Ctrl', 'Y'], what: 'Redo' },
  { keys: ['Alt', '↑'], what: 'Move the block up' },
  { keys: ['Alt', '↓'], what: 'Move the block down' },
  { keys: ['Ctrl', 'D'], what: 'Duplicate the block' },
  { keys: ['Delete'], what: 'Delete the block' },
  { keys: ['Esc'], what: 'Clear the selection' },
  { keys: ['?'], what: 'Show these shortcuts' },
];

export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[420px]">
        <DialogTitle>Keyboard shortcuts</DialogTitle>
        <dl className="divide-y divide-nw-line text-sm">
          {SHORTCUTS.map(({ keys, what }) => (
            <div
              key={`${keys.join('+')}-${what}`}
              className="flex items-center justify-between gap-4 py-2"
            >
              <dt className="text-nw-text">{what}</dt>
              <dd className="flex shrink-0 items-center gap-1">
                {keys.map((key) => (
                  <kbd
                    key={key}
                    className="min-w-[24px] rounded border border-nw-line-strong bg-nw-paper px-1.5 py-0.5 text-center font-mono text-[11px] text-nw-ink"
                  >
                    {key}
                  </kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
