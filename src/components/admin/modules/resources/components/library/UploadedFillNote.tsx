/**
 * What filling an uploaded PDF from the chosen client did: how many of its
 * boxes linked to the client record were filled, and which details the record
 * does not hold. Led by the form's name when it is one of several.
 */
import type { FormDefinition } from '../../types';
import type { PickedClient } from './clientRecord';
import { ledBy, listOf } from './formLibrary';
import { useUploadedPdf } from './uploadedPdf';

interface UploadedFillNoteProps {
  client: PickedClient;
  /** The PDF's boxes linked to the client record. */
  linkedCount: number;
  /** How many of them the record filled; undefined until it is filled. */
  filledCount?: number;
  missing: string[];
  /** On the record, but the box did not take it. */
  refused?: string[];
  /** The form's name, when several forms are filled together. */
  label?: string;
}

export function UploadedFillNote({
  client,
  linkedCount,
  filledCount,
  missing,
  refused = [],
  label,
}: UploadedFillNoteProps) {
  if (linkedCount === 0) {
    return (
      <div role="status" className="ds-notice mt-3">
        {label
          ? ledBy(
              label,
              'No box on this PDF is linked to the client record yet, so it prints blank.',
            )
          : 'No box on this PDF is linked to the client record yet, so nothing is filled in. Link the boxes first, then fill it from here.'}
      </div>
    );
  }
  if (filledCount === undefined) return null;

  const name = `${client.firstName} ${client.lastName}`.trim() || 'the client';
  const them = missing.length === 1 ? 'it' : 'them';
  const sentence =
    `Filled ${filledCount} of ${linkedCount} linked ${linkedCount === 1 ? 'box' : 'boxes'} from ${name}’s record.` +
    (missing.length > 0
      ? ` Not on the record: ${listOf(missing)}. Add ${them} to the client’s profile, or write ${them} in on the printed form.`
      : '') +
    (refused.length > 0
      ? ` Could not be filled in: ${listOf(refused)}. Write ${refused.length === 1 ? 'it' : 'them'} in on the printed form.`
      : '');

  return (
    <div
      role="status"
      className={`ds-notice mt-3 ${missing.length || refused.length ? 'attn' : ''}`}
    >
      <span>{ledBy(label, sentence)}</span>
    </div>
  );
}

/** The note for one uploaded form among several, from its own fill. */
export function UploadedFormFillNote({
  form,
  client,
}: {
  form: FormDefinition;
  client: PickedClient;
}) {
  const { linked, filledCount, missing, refused } = useUploadedPdf(form, client);
  return (
    <UploadedFillNote
      client={client}
      linkedCount={linked.length}
      filledCount={filledCount}
      missing={missing}
      refused={refused}
      label={form.name}
    />
  );
}
