/** The table `public.advice_records`, behind an interface the routes' tests can stand in for. */
import type { SupabaseClient } from '../server/supabase-sdk.ts';
import type { SignaturePlace } from '../../../shared/advice-records/signing.ts';
import {
  namesOf,
  type AdviceRecord,
  type AdviceRecordContent,
  type AdviceRecordStatus,
  type AdviceRecordSummary,
} from '../../../shared/advice-records/record.ts';

/** A record as it is stored: with who made it, and where its document is. */
export interface StoredRecord extends AdviceRecord {
  adviserId: string;
  createdBy: string;
  previousId: string | null;
  pdfPath: string | null;
  filedAt: string | null;
  /** The e-signature envelope it was last sent in. */
  envelopeId: string | null;
  places: SignaturePlace[];
}

export interface RecordVersion {
  id: string;
  version: number;
  status: AdviceRecordStatus;
  finalisedAt: string | null;
}

export interface IssuedPdf {
  path: string;
  sha256: string;
  bytes: number;
  places: SignaturePlace[];
}

/** Another save came in between, or the record was finished meanwhile. */
export class RecordChangedError extends Error {
  constructor() {
    super('This record was changed somewhere else');
    this.name = 'RecordChangedError';
  }
}

export const PAGE_SIZE = 50;

export interface RecordStore {
  page(filter: {
    query: string;
    /** Only this colleague's records; null for everybody's. */
    userId: string | null;
    clientId: string | null;
    offset: number;
  }): Promise<{ items: AdviceRecordSummary[]; more: boolean }>;
  get(id: string): Promise<StoredRecord | null>;
  versions(number: number): Promise<RecordVersion[]>;
  create(
    content: AdviceRecordContent,
    by: string,
    after?: { number: number; version: number; id: string },
  ): Promise<StoredRecord>;
  /** Throws `RecordChangedError` when the record is not at `revision` any more. */
  save(
    id: string,
    revision: number,
    content: AdviceRecordContent,
    by: string,
  ): Promise<StoredRecord>;
  finish(
    id: string,
    revision: number,
    done: { content: AdviceRecordContent; pdf: IssuedPdf; by: string; at: string },
  ): Promise<StoredRecord>;
  filed(id: string, at: string): Promise<void>;
  /**
   * The envelope the document goes out in, in place of `before`. False when it was
   * given another one meanwhile, and then nothing is changed.
   */
  sentIn(id: string, envelopeId: string, before: string | null): Promise<boolean>;
  /** The envelope of each of these records that has one, by record id. */
  envelopesOf(ids: string[]): Promise<Map<string, string>>;
  /** False when there is no draft to delete, and then nothing is changed. */
  remove(id: string): Promise<boolean>;
}

interface Row {
  id: string;
  number: number | string;
  version: number;
  previous_id: string | null;
  status: AdviceRecordStatus;
  client_id: string;
  second_client_id: string | null;
  adviser_id: string;
  client_names: string[];
  adviser_name: string;
  topics: string[];
  content: AdviceRecordContent;
  revision: number;
  pdf_path: string | null;
  filed_at: string | null;
  envelope_id: string | null;
  signature_places: SignaturePlace[];
  created_at: string;
  created_by: string;
  updated_at: string;
  finalised_at: string | null;
}

const summaryOf = (row: Row): AdviceRecordSummary => ({
  id: row.id,
  number: Number(row.number),
  version: row.version,
  status: row.status,
  clientId: row.client_id,
  secondClientId: row.second_client_id,
  clientNames: row.client_names,
  adviserName: row.adviser_name,
  topics: row.topics,
  updatedAt: row.updated_at,
  finalisedAt: row.finalised_at,
});

const recordOf = (row: Row): StoredRecord => ({
  ...summaryOf(row),
  // The first records were kept without a list of amounts to check.
  content: { ...row.content, toCheck: row.content.toCheck ?? [] },
  revision: row.revision,
  createdAt: row.created_at,
  adviserId: row.adviser_id,
  createdBy: row.created_by,
  previousId: row.previous_id,
  pdfPath: row.pdf_path,
  filedAt: row.filed_at,
  envelopeId: row.envelope_id,
  places: row.signature_places,
});

/** What the list and its search read, copied out of the record. */
const listed = (content: AdviceRecordContent) => ({
  client_id: content.people[0].clientId,
  second_client_id: content.people[1]?.clientId ?? null,
  client_names: content.people.map(({ name }) => name),
  adviser_id: content.adviser.userId,
  adviser_name: content.adviser.name,
  topics: content.topics.map(({ contract }) => contract.title),
  content,
});

const failed = (what: string, error: { message: string }) =>
  new Error(`advice records ${what} failed: ${error.message}`);

export function createSupabaseRecordStore(client: () => SupabaseClient): RecordStore {
  const table = () => client().from('advice_records');

  /** A change to a draft that is still at this revision. */
  async function change(id: string, revision: number, values: Record<string, unknown>) {
    const { data, error } = await table()
      .update({ ...values, revision: revision + 1 })
      .eq('id', id)
      .eq('revision', revision)
      .eq('status', 'draft')
      .select('*')
      .maybeSingle();
    if (error) throw failed('write', error);
    if (!data) throw new RecordChangedError();
    return recordOf(data as Row);
  }

  return {
    async page({ query, userId, clientId, offset }) {
      const { data, error } = await client().rpc('advice_records_page', {
        p_query: query,
        p_user: userId,
        p_client: clientId,
        p_offset: offset,
        p_limit: PAGE_SIZE + 1,
      });
      if (error) throw failed('list', error);
      const found = (data ?? []) as Row[];
      return { items: found.slice(0, PAGE_SIZE).map(summaryOf), more: found.length > PAGE_SIZE };
    },

    async get(id) {
      const { data, error } = await table().select('*').eq('id', id).maybeSingle();
      if (error) throw failed('read', error);
      return data ? recordOf(data as Row) : null;
    },

    async versions(number) {
      const { data, error } = await table()
        .select('id, version, status, finalised_at')
        .eq('number', number)
        .order('version', { ascending: false })
        .limit(100);
      if (error) throw failed('read', error);
      return ((data ?? []) as Row[]).map((row) => ({
        id: row.id,
        version: row.version,
        status: row.status,
        finalisedAt: row.finalised_at,
      }));
    },

    async create(content, by, after) {
      const { data, error } = await table()
        .insert({
          ...listed(content),
          ...(after ? { number: after.number, version: after.version, previous_id: after.id } : {}),
          created_by: by,
          updated_by: by,
        })
        .select('*')
        .single();
      // 23505: somebody else started the same correction a moment ago.
      if (error?.code === '23505') throw new RecordChangedError();
      if (error) throw failed('write', error);
      return recordOf(data as Row);
    },

    save: (id, revision, content, by) =>
      change(id, revision, {
        ...listed(content),
        updated_by: by,
        updated_at: new Date().toISOString(),
      }),

    finish: (id, revision, { content, pdf, by, at }) =>
      change(id, revision, {
        ...listed(content),
        status: 'final',
        pdf_path: pdf.path,
        pdf_sha256: pdf.sha256,
        pdf_bytes: pdf.bytes,
        signature_places: pdf.places,
        finalised_at: at,
        finalised_by: by,
        updated_at: at,
        updated_by: by,
      }),

    async filed(id, at) {
      const { error } = await table().update({ filed_at: at }).eq('id', id);
      if (error) throw failed('write', error);
    },

    async sentIn(id, envelopeId, before) {
      const change = table().update({ envelope_id: envelopeId }).eq('id', id);
      const { data, error } = await (
        before === null ? change.is('envelope_id', null) : change.eq('envelope_id', before)
      ).select('id');
      if (error) throw failed('write', error);
      return (data ?? []).length > 0;
    },

    async envelopesOf(ids) {
      if (ids.length === 0) return new Map();
      const { data, error } = await table()
        .select('id, envelope_id')
        .in('id', ids)
        .not('envelope_id', 'is', null);
      if (error) throw failed('read', error);
      return new Map(
        ((data ?? []) as Array<{ id: string; envelope_id: string }>).map((row) => [
          row.id,
          row.envelope_id,
        ]),
      );
    },

    async remove(id) {
      const gone = table().delete().eq('id', id).eq('status', 'draft');
      const { data, error } = await gone.select('id');
      if (error) throw failed('delete', error);
      return (data ?? []).length > 0;
    },
  };
}

/** "Record_of_Advice_RoA-0012_v2_Cedar_Example.pdf" */
export function recordFileName(reference: string, version: number, content: AdviceRecordContent) {
  const name = namesOf(content)
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  return `Record_of_Advice_${reference}${version > 1 ? `_v${version}` : ''}_${name.slice(0, 80) || 'Client'}.pdf`;
}
