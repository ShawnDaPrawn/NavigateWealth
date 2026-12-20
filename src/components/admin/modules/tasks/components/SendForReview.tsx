import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../../../ui/dialog';
import { Textarea } from '../../../../ui/textarea';
import { DsButton, DsMeta } from '../../../layout/page';
import { useTaskPeople, useUpdateTask } from '../hooks';
import { reviewerFor } from '../taskReview';
import type { Task } from '../types';

interface Props {
  /** The task to send, or null when the dialog is closed. */
  task: Task | null;
  onClose: () => void;
}

/** To do → Review: say what was done; the reviewer is chosen by the rule. */
export function SendForReview({ task, onClose }: Props) {
  return (
    <Dialog open={!!task} onOpenChange={(open) => !open && onClose()}>
      {task && <SendForm key={task.id + task.updated_at} task={task} onClose={onClose} />}
    </Dialog>
  );
}

function SendForm({ task, onClose }: { task: Task; onClose: () => void }) {
  const [note, setNote] = useState('');
  const update = useUpdateTask();
  const directory = useTaskPeople();
  const people = directory.data?.people ?? [];
  const selfId = directory.data?.selfId;
  const reviewer = selfId ? reviewerFor(task, selfId, people) : undefined;
  const name =
    reviewer === selfId
      ? 'You. You approve it yourself.'
      : (people.find((person) => person.id === reviewer)?.name ?? 'The person who assigned it');

  const send = () => {
    update.mutate(
      {
        id: task.id,
        status: 'awaiting_approval',
        waiting_reason: note.trim() || null,
        expected_updated_at: task.updated_at,
      },
      { onSuccess: onClose },
    );
  };

  return (
    <DialogContent className="max-w-[520px]">
      <DialogTitle className="text-lg font-semibold text-nw-ink">Send for review</DialogTitle>
      <DialogDescription className="break-words text-sm text-nw-text-2">
        {task.title}
      </DialogDescription>
      <label className="grid gap-1.5 text-sm font-medium text-nw-ink">
        What was done
        <Textarea
          aria-label="What was done"
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          className="min-h-[110px]"
        />
      </label>
      <DsMeta>Reviewer · {directory.isSuccess ? name : 'Loading staff'}</DsMeta>
      <div className="flex flex-wrap justify-end gap-2">
        <DsButton onClick={onClose}>Cancel</DsButton>
        <DsButton
          variant="primary"
          disabled={update.isPending || !directory.isSuccess}
          onClick={send}
        >
          {update.isPending ? 'Sending' : 'Send for review'}
        </DsButton>
      </div>
    </DialogContent>
  );
}
