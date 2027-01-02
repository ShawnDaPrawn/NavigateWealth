/** Amounts the assistant wrote that are not in the files, the notes or the answers. */
import { openChecks } from '../../../../../shared/advice-records/figures';
import type { AdviceRecordContent } from '../../../../../shared/advice-records/record';
import { DsButton, DsCard, DsCardBody, DsCardHead, DsPill } from '../../../layout/page';
import { checked } from './contentChanges';
import type { ContentChange } from './useRecordDraft';

export function FiguresToCheck({
  content,
  onChange,
}: {
  content: AdviceRecordContent;
  onChange: (change: ContentChange) => void;
}) {
  const open = openChecks(content);
  if (open.length === 0) return null;
  const where = (topicId: string | null) =>
    content.topics.find(({ id }) => id === topicId)?.contract.title ?? 'The summary';
  return (
    <DsCard aria-label="Amounts to check">
      <DsCardHead
        title="Amounts to check"
        actions={<DsPill tone="warn">{`${open.length} to check`}</DsPill>}
      />
      <DsCardBody className="grid gap-3">
        <p className="m-0 text-sm text-nw-text-2">
          The assistant wrote these, and they are not in your files or notes. They may be sums it
          made.
        </p>
        <ul className="m-0 grid list-none gap-2 p-0">
          {open.map((one) => (
            <li
              key={`${one.topicId ?? ''}/${one.figure}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-1.5"
            >
              <span className="text-sm font-semibold tabular-nums text-nw-ink">{one.figure}</span>
              <span className="min-w-0 flex-1 basis-40 text-[13px] text-nw-text-3">
                {where(one.topicId)}
              </span>
              <DsButton
                size="sm"
                aria-label={`${one.figure} is right`}
                onClick={() => onChange(checked(one))}
              >
                It is right
              </DsButton>
            </li>
          ))}
        </ul>
      </DsCardBody>
    </DsCard>
  );
}
