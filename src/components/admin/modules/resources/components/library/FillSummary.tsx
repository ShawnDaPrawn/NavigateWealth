/**
 * What filling from the chosen client did: how many of the boxes linked to the
 * client record it filled, and which details the record does not hold, so a
 * blank box on the printed form is never a surprise.
 */
import type { PickedClient, RecordBox } from './clientRecord';

const hasValue = (value: unknown) =>
  typeof value === 'number' || (typeof value === 'string' && value.trim() !== '');

/** "Identity number", "Identity number and Email address", "A, B and C". */
function listOf(labels: string[]): string {
  if (labels.length <= 1) return labels.join('');
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

export function FillSummary({
  client,
  boxes,
  data,
  hasLetter,
  several,
}: {
  client: PickedClient;
  boxes: RecordBox[];
  data: Record<string, unknown>;
  /** A letter fills the client's name and address by itself. */
  hasLetter: boolean;
  several: boolean;
}) {
  if (boxes.length === 0) {
    if (hasLetter) return null;
    return (
      <p role="status" className="ds-notice mt-3">
        {several ? 'None of these forms has' : 'This form has'} no box linked to the client record,
        so nothing is filled in. Edit the form and choose “Fill from the client record” on a
        question to fill it from here.
      </p>
    );
  }

  const name =
    String(data.profile_full_name ?? '').trim() ||
    `${client.firstName} ${client.lastName}`.trim() ||
    'the client';
  const missing = boxes.filter((box) => !hasValue(data[box.key])).map((box) => box.label);
  const filled = boxes.length - missing.length;

  return (
    // No <p> inside: the base styles set every <p> at 18px, and .ds-notice's
    // own size reaches only text that sits straight in it.
    <div role="status" className={`ds-notice mt-3 ${missing.length ? 'attn' : ''}`}>
      <span>
        Filled {filled} of {boxes.length} {boxes.length === 1 ? 'detail' : 'details'} from {name}’s
        record.
        {missing.length > 0 && (
          <>
            {' '}
            Not on the record: {listOf(missing)}. Add {missing.length === 1 ? 'it' : 'them'} to the
            client’s profile, or write {missing.length === 1 ? 'it' : 'them'} in on the printed
            form.
          </>
        )}
      </span>
    </div>
  );
}
