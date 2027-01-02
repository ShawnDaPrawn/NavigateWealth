/** Adds kinds of advice to an open record. */
import { useState } from 'react';
import type { AdviceContract } from '../../../../../shared/advice-records/contract';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/dialog';
import { Skeleton } from '../../../../ui/skeleton';
import { DsButton, ErrorState } from '../../../layout/page';
import { TopicPicker } from './TopicPicker';
import { useContracts } from './useContracts';

export function AddTopicDialog({
  room,
  onAdd,
  onClose,
}: {
  /** How many more the record takes. */
  room: number;
  onAdd: (contracts: AdviceContract[]) => void;
  onClose: () => void;
}) {
  const contracts = useContracts();
  const [chosen, setChosen] = useState<string[]>([]);
  const toggle = (id: string) =>
    setChosen((now) =>
      now.includes(id) ? now.filter((one) => one !== id) : [...now, id].slice(0, room),
    );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Add a topic</DialogTitle>
          <DialogDescription>
            The assistant writes it from the files and notes on this record, and writes the summary
            and the next steps again.
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 py-1">
          {contracts.data ? (
            <TopicPicker contracts={contracts.data} chosen={chosen} onToggle={toggle} />
          ) : contracts.isError ? (
            <ErrorState
              title="The topics did not load"
              details={contracts.error.message}
              onRetry={() => void contracts.refetch()}
            />
          ) : (
            <Skeleton className="h-64" aria-label="Loading the topics" />
          )}
        </div>
        <DialogFooter>
          <DsButton onClick={onClose}>Cancel</DsButton>
          <DsButton
            variant="primary"
            disabled={chosen.length === 0}
            onClick={() => onAdd((contracts.data ?? []).filter(({ id }) => chosen.includes(id)))}
          >
            {chosen.length > 1 ? `Add ${chosen.length} topics` : 'Add the topic'}
          </DsButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
