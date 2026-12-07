/**
 * Empty State Component
 * Shown when there are no envelopes. Built on the shared `DsState` (§8.3
 * "Feedback and states"), so it matches every other empty list in the admin:
 * a quiet icon, a Newsreader title, one line of copy and one action.
 *
 * The action is a default (not violet) button: the page that renders this
 * already carries the primary "New envelope" action (§8.3, one primary
 * action per view).
 */

import { FileSignature, Plus } from 'lucide-react';
import { DsButton, DsCard, DsState } from '../../../layout/page';

interface EmptyStateProps {
  /** Starts a new envelope. Without it, no action is shown. */
  onUpload?: () => void;
  title?: string;
  description?: string;
}

export function EmptyState({
  onUpload,
  title = 'No envelopes yet',
  description = 'Envelopes sent for signature will be listed here, with each signer’s progress.',
}: EmptyStateProps) {
  return (
    <DsCard>
      <DsState
        icon={<FileSignature className="h-5 w-5" />}
        title={title}
        action={
          onUpload ? (
            <DsButton onClick={onUpload} className="mt-1">
              <Plus className="h-4 w-4" aria-hidden="true" />
              New envelope
            </DsButton>
          ) : undefined
        }
      >
        {description}
      </DsState>
    </DsCard>
  );
}
