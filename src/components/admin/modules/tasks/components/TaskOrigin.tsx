/** Who made a task and from what, with a way back to the submission it came from. */
import { ExternalLink } from 'lucide-react';
import { submissionAddress } from '../taskLink';
import { originLine } from '../taskOrigin';
import type { Task } from '../types';

export function TaskOrigin({ task, name }: { task: Task; name?: string | null }) {
  const { kind, ref } = task.source ?? {};
  return (
    <>
      {originLine(task, name)}
      {kind === 'submission' && ref && (
        <>
          {' · '}
          <a
            href={submissionAddress(ref)}
            target="_blank"
            rel="noopener noreferrer"
            className="text-nw-violet hover:underline"
            title="Open the submission in a new tab"
          >
            Open the submission <ExternalLink className="inline size-4" aria-hidden="true" />
          </a>
        </>
      )}
    </>
  );
}
