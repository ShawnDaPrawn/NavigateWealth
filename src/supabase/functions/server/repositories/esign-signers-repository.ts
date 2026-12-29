/** What a signer's own record goes through. The keys are the ones it has always had. */
import * as kv from '../kv_store.tsx';
import { EsignKeys } from '../esign-keys.ts';
import type { EsignSigner } from '../esign-types.ts';

const key = (id: string) => EsignKeys.PREFIX_SIGNER + id;
const NOT_DONE: EsignSigner['status'][] = ['pending', 'sent', 'viewed', 'otp_verified'];

/**
 * Change a signer who has neither signed nor declined, and answer how the
 * record was. Null, with nothing changed, when they are done or `change` has
 * nothing to say.
 *
 * The check and the write are one step, so a signature that is stored at the
 * same moment stays.
 */
async function changeOpen(
  id: string,
  change: (signer: EsignSigner) => Partial<EsignSigner> | null,
): Promise<EsignSigner | null> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const was: EsignSigner | null = await kv.get(key(id));
    const fields = was && NOT_DONE.includes(was.status) ? change(was) : null;
    if (!was || !fields) return null;
    if (await kv.setIfFieldEquals(key(id), { ...was, ...fields }, 'status', was.status)) return was;
  }
  throw new Error('The signer is being changed by someone else');
}

export const signerRecords = {
  /** The document is in front of them. Null when that is no news. */
  opened(id: string, at: string): Promise<EsignSigner | null> {
    return changeOpen(id, (signer) =>
      signer.viewed_at ? null : { status: 'viewed', viewed_at: at },
    );
  },
  /** Their invitation went out. Who has opened the document already stays "viewed". */
  invited(id: string, at: string): Promise<EsignSigner | null> {
    return changeOpen(id, (signer) => ({
      status: signer.status === 'pending' ? 'sent' : signer.status,
      invite_sent_at: at,
    }));
  },
  /** A reminder reached them. Null for somebody who had been invited before: that day stays. */
  reminded(id: string, at: string): Promise<EsignSigner | null> {
    return changeOpen(id, (signer) =>
      signer.status === 'pending' ? { status: 'sent', invite_sent_at: at } : null,
    );
  },
};
