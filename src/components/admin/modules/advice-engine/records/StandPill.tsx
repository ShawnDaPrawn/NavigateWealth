/** Where a record stands, in one word or two: in the list and above the record. */
import type { AdviceRecordStatus } from '../../../../../shared/advice-records/record';
import type { SigningState } from '../../../../../shared/advice-records/signing';
import { DsPill } from '../../../layout/page';

const SIGNING = {
  waiting: { tone: 'warn', words: 'Out for signature' },
  signed: { tone: 'ok', words: 'Signed' },
  stopped: { tone: 'bad', words: 'Not signed' },
} as const;

export function StandPill({
  status,
  signing,
}: {
  status: AdviceRecordStatus;
  signing?: SigningState | null;
}) {
  if (status === 'draft') return <DsPill tone="info">Draft</DsPill>;
  if (!signing) return <DsPill tone="ok">Finished</DsPill>;
  return <DsPill tone={SIGNING[signing].tone}>{SIGNING[signing].words}</DsPill>;
}
