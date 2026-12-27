/**
 * Which client a document belongs to: the name on its certificate, and the
 * file in which the practice finds it.
 *
 * The link used to be made with the draft, from the first recipient who is a
 * client, and nothing moved it afterwards. When the wrong person was picked
 * and then replaced, the certificate still named the first.
 */
import type { EsignEnvelope } from './esign-types.ts';

/** Stands where a client would, on a document that is for nobody on the books. */
export const NO_CLIENT = 'standalone';

/**
 * The client in whose file it was started while they are a recipient, else the
 * client it has while they are one, else the first recipient who is a client.
 * With no client among the recipients it stays in the file it was started in.
 */
export function clientOfDraft(
  draft: Pick<EsignEnvelope, 'client_id' | 'file_client_id'>,
  recipients: readonly Record<string, unknown>[],
): string {
  const clients = recipients.flatMap(({ clientId }) =>
    typeof clientId === 'string' && clientId ? [clientId] : [],
  );
  const { client_id: linked, file_client_id: file = linked } = draft;
  return [file, linked].find((id) => clients.includes(id)) ?? clients[0] ?? file;
}
