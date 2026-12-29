/**
 * The signature and initials somebody adopted, offered again on the next
 * document they are asked to sign.
 *
 * They belong to one person, not to one address: of two people who share a
 * mailbox, the second was offered the signature of the first.
 */
import * as kv from '../kv_store.tsx';
import type { EsignSigner } from '../esign-types.ts';

export interface SavedSignature {
  signature: string | null;
  initials: string | null;
}
type Person = Partial<Pick<EsignSigner, 'name' | 'email'>>;

const plain = (text: string | null | undefined) =>
  (text ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
const mailbox = (person: Person) => `esign:signer-profile:${plain(person.email)}`;
const key = (person: Person) => `${mailbox(person)}:${plain(person.name)}`;
const image = (value: unknown) => (typeof value === 'string' ? value : null);

export const savedSignatures = {
  async of(person: Person): Promise<SavedSignature> {
    const saved = (await kv.get(key(person))) as Partial<SavedSignature> | null;
    return { signature: image(saved?.signature), initials: image(saved?.initials) };
  },

  /** Stores what was drawn now and leaves the other of the two as it was. */
  async keep(person: Person, drawn: SavedSignature): Promise<void> {
    const saved = await savedSignatures.of(person);
    await kv.set(key(person), {
      signature: drawn.signature ?? saved.signature,
      initials: drawn.initials ?? saved.initials,
      updated_at: new Date().toISOString(),
    });
    // One kept before the name counted. Nobody can tell whose it is.
    await kv.del(mailbox(person));
  },
};
