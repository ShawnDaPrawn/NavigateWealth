/**
 * A letter's settings as the letter to one client shows them: to whom it goes
 * when it names nobody, and its lines with their details filled in. The page,
 * its PDF and the Word file are all made from these.
 */
import { fillDetails } from '@/shared/forms/blockDetails';
import { resolveNestedKey } from '../components/resolveNestedKey';
import { resolveRecipients, type LetterMeta, type Recipient } from './LetterheadPdfLayout';

/** The chosen client as a letter's address names them (`prefillData`). */
export const ADDRESSEE = 'client.addressee';
export const ADDRESS_LINES = 'client.addressLines';

/** The recipients a letter names. A recipient's card nobody filled in names none. */
export const namedRecipients = (meta: LetterMeta): Recipient[] =>
  resolveRecipients(meta).filter((recipient) =>
    [recipient.name, recipient.title, recipient.company, recipient.address].some((line) =>
      line?.trim(),
    ),
  );

export function letterFor(meta: LetterMeta, data: Record<string, unknown>): LetterMeta {
  const known = (key: string) => resolveNestedKey(data, key);
  const filled = (line: string | undefined) => line && fillDetails(line, known);
  const named = namedRecipients(meta);
  const client = known(ADDRESSEE);
  const recipients =
    named.length === 0 && typeof client === 'string' && client
      ? [{ name: client, address: String(known(ADDRESS_LINES) ?? '') }]
      : named;
  return {
    ...meta,
    subject: filled(meta.subject),
    reference: filled(meta.reference),
    recipients: recipients.map((recipient) => ({
      ...recipient,
      name: filled(recipient.name),
      title: filled(recipient.title),
      company: filled(recipient.company),
      address: filled(recipient.address),
    })),
  };
}
