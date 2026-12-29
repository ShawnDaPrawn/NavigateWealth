import { applicationStatusLabel } from '../../../../../shared/client-application/words';
import { DsPill, type DsTone } from '../../../layout/page';
import { ApplicationStatus } from '../types';

interface StatusBadgeProps {
  status: ApplicationStatus;
}

const STATUS_TONES: Record<string, DsTone> = {
  draft: 'neutral',
  submitted: 'warn',
  approved: 'ok',
  declined: 'bad',
  in_progress: 'info',
  invited: 'brand',
};

/** Application status as a board pill (AP-List). */
export function StatusBadge({ status }: StatusBadgeProps) {
  const known = STATUS_TONES[status] ? status : 'in_progress';
  return <DsPill tone={STATUS_TONES[known]}>{applicationStatusLabel(known)}</DsPill>;
}
