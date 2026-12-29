import { cn } from '../../../../ui/utils';
import type { PersonnelStatus } from '../types';

const STATUS: Record<PersonnelStatus, { tone: string; label: string }> = {
  active: { tone: 'ok', label: 'Active' },
  suspended: { tone: 'bad', label: 'Suspended' },
  pending: { tone: 'warn', label: 'Pending' },
};

/** A colleague's status, the same in the list and on their page. */
export function StatusPill({ status }: { status: string }) {
  const { tone, label } = STATUS[status as PersonnelStatus] ?? STATUS.pending;
  return <span className={cn('ds-pill', tone)}>{label}</span>;
}
