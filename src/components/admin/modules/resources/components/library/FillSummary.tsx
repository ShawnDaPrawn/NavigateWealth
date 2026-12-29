/**
 * What filling from the chosen client did: how many of the boxes linked to the
 * client record it filled, and which details the record does not hold, so a
 * blank box on the printed form is never a surprise.
 *
 * This is the forms built here. An uploaded PDF in the same download says its
 * own (UploadedFillNote), so each line then leads with the forms it is about.
 */
import { resolveNestedKey } from '../resolveNestedKey';
import type { PickedClient } from './clientRecord';
import { ledBy, listOf } from './formLibrary';
import type { RecordBox } from './recordBoxes';

const hasValue = (value: unknown) =>
  typeof value === 'number' || (typeof value === 'string' && value.trim() !== '');

export function FillSummary({
  client,
  boxes,
  data,
  hasLetter,
  several,
  label,
}: {
  client: PickedClient;
  boxes: RecordBox[];
  data: Record<string, unknown>;
  /** A letter among them: it has no question to link, only words that can name a detail. */
  hasLetter: boolean;
  several: boolean;
  /** The forms this is about, when uploaded PDFs are filled with them. */
  label?: string;
}) {
  if (boxes.length === 0) {
    if (hasLetter && !several) {
      return (
        <p role="status" className="ds-notice mt-3">
          {ledBy(
            label,
            'This letter names its own recipient and no detail of the client, so nothing is filled in.',
          )}
        </p>
      );
    }
    const sentence = label
      ? `No box is linked to the client record, so ${several ? 'they print' : 'it prints'} blank.`
      : `${several ? 'None of these forms has a' : 'This form has no'} box linked to the client record, so nothing is filled in.`;
    return (
      <p role="status" className="ds-notice mt-3">
        {ledBy(label, sentence)} Edit the form and choose “Fill from the client record” on a
        question to fill it from here.
      </p>
    );
  }

  const name =
    String(data.profile_full_name ?? '').trim() ||
    `${client.firstName} ${client.lastName}`.trim() ||
    'the client';
  const missing = boxes
    .filter((box) => !hasValue(resolveNestedKey(data, box.key)))
    .map((box) => box.label);
  const filled = boxes.length - missing.length;
  const them = missing.length === 1 ? 'it' : 'them';
  const sentence =
    `Filled ${filled} of ${boxes.length} ${boxes.length === 1 ? 'detail' : 'details'} from ${name}’s record.` +
    (missing.length > 0
      ? ` Not on the record: ${listOf(missing)}. Add ${them} to the client’s profile, or write ${them} in on the printed form.`
      : '');

  return (
    // No <p> inside: the base styles set every <p> at 18px, and .ds-notice's
    // own size reaches only text that sits straight in it.
    <div role="status" className={`ds-notice mt-3 ${missing.length ? 'attn' : ''}`}>
      <span>{ledBy(label, sentence)}</span>
    </div>
  );
}
