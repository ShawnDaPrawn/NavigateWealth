/**
 * How far the signatures of a finished record are, read from the e-signature
 * module's own records. Nothing about a signature is copied into the record.
 *
 * @module advice-records/signing
 */
import type { Signing, SigningPerson } from '../../../shared/advice-records/signing.ts';
import { EsignKeys } from '../server/esign-keys.ts';
import type { EsignEnvelope, EsignField, EsignSigner } from '../server/esign-types.ts';
import * as kv from '../server/kv_store.tsx';

export interface EnvelopeRead {
  envelope: EsignEnvelope;
  signing: Signing;
}

export interface Envelopes {
  /** How far each one is, by its id. One that is not there any more is left out. */
  states(ids: string[]): Promise<Map<string, Signing['state']>>;
  get(id: string): Promise<EnvelopeRead | null>;
}

const STATES: Record<EsignEnvelope['status'], Signing['state']> = {
  draft: null,
  sent: 'waiting',
  viewed: 'waiting',
  in_progress: 'waiting',
  partially_signed: 'waiting',
  // Everybody signed, and the signed copy is still being made.
  completing: 'waiting',
  completed: 'signed',
  declined: 'stopped',
  expired: 'stopped',
  voided: 'stopped',
};

const personOf = ({ name, status, signed_at, declined_at }: EsignSigner): SigningPerson => {
  if (status === 'signed') return { name, state: 'signed', at: signed_at ?? null };
  if (status === 'declined') return { name, state: 'declined', at: declined_at ?? null };
  return { name, state: 'waiting', at: null };
};

const present = <T>(rows: Array<T | null | undefined>): T[] =>
  rows.filter((row): row is T => Boolean(row));

export const envelopes: Envelopes = {
  async states(ids) {
    const found = ids.length > 0 ? await kv.mget(ids.map(EsignKeys.envelope)) : [];
    return new Map(
      present(found as Array<EsignEnvelope | null>)
        .filter(({ deleted_at }) => !deleted_at)
        .map(({ id, status }) => [id, STATES[status] ?? null]),
    );
  },

  async get(id) {
    const envelope = (await kv.get(EsignKeys.envelope(id))) as EsignEnvelope | null;
    if (!envelope || envelope.deleted_at) return null;
    const [signerIds, fieldIds] = (await Promise.all([
      kv.get(EsignKeys.envelopeSigners(id)),
      kv.get(EsignKeys.envelopeFields(id)),
    ])) as Array<string[] | null>;
    const [signers, fields] = await Promise.all([
      signerIds?.length ? kv.mget(signerIds.map((one) => EsignKeys.PREFIX_SIGNER + one)) : [],
      fieldIds?.length ? kv.mget(fieldIds.map(EsignKeys.field)) : [],
    ]);
    const chosen = present(fields as Array<EsignField | null>).find(
      ({ type, value }) => type === 'radio' && value,
    );
    return {
      envelope,
      signing: {
        envelopeId: id,
        state: STATES[envelope.status] ?? null,
        people: present(signers as Array<EsignSigner | null>)
          .sort((one, other) => (one.order ?? 0) - (other.order ?? 0))
          .map(personOf),
        decision: chosen?.value ?? '',
      },
    };
  },
};
