/**
 * The files a record is made from: quotes, schedules, statements. The
 * original is kept with the record, as the evidence the advice rests on, and
 * beside it the text that was read in it. The browser reads the text: a long
 * PDF takes more work than one request to this function is allowed.
 *
 * @module advice-records/source-files
 */
import type { SupabaseClient } from '../server/supabase-sdk.ts';
import type { SourceText } from './prompts.ts';

/** What a record takes, and how each ends. The storage bucket accepts the same ones. */
export const SOURCE_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};
export const SOURCE_FILE_MAX_BYTES = 15 * 1024 * 1024;
export const SOURCE_FILES_MAX = 20;
/** About a hundred pages. What is sent to a model is less (`prompts.ts`). */
export const SOURCE_TEXT_MAX = 250_000;

export interface SourceFile {
  id: string;
  recordId: string;
  name: string;
  mediaType: string;
  bytes: number;
  path: string;
  createdAt: string;
  /** Whether there was any text in it to read. */
  read: boolean;
}

export interface NewSourceFile {
  recordId: string;
  name: string;
  mediaType: string;
  bytes: number;
  path: string;
  text: string;
  by: string;
}

export interface SourceFileStore {
  /** Of every version of a record: a correction rests on the same files. */
  list(recordIds: string[]): Promise<SourceFile[]>;
  texts(recordIds: string[]): Promise<SourceText[]>;
  add(file: NewSourceFile): Promise<SourceFile>;
  remove(id: string): Promise<void>;
}

interface Row {
  id: string;
  record_id: string;
  name: string;
  media_type: string;
  bytes: number;
  path: string;
  created_at: string;
  read: unknown;
}

const COLUMNS = 'id, record_id, name, media_type, bytes, path, created_at, read:facts->read';

const fileOf = (row: Row): SourceFile => ({
  ...{ id: row.id, recordId: row.record_id, name: row.name, mediaType: row.media_type },
  ...{ bytes: row.bytes, path: row.path, createdAt: row.created_at, read: row.read === true },
});

const failed = (what: string, error: { message: string }) =>
  new Error(`advice record files ${what} failed: ${error.message}`);

export function createSupabaseSourceFiles(client: () => SupabaseClient): SourceFileStore {
  const table = () => client().from('advice_record_files');
  return {
    async list(recordIds) {
      const { data, error } = await table()
        .select(COLUMNS)
        .in('record_id', recordIds)
        .order('created_at')
        .limit(200);
      if (error) throw failed('read', error);
      return ((data ?? []) as unknown as Row[]).map(fileOf);
    },

    async texts(recordIds) {
      const { data, error } = await table()
        .select('name, text:facts->>text')
        .in('record_id', recordIds)
        .order('created_at', { ascending: false })
        .limit(SOURCE_FILES_MAX);
      if (error) throw failed('read', error);
      return ((data ?? []) as unknown as Array<{ name: string; text: string | null }>).flatMap(
        ({ name, text }) => (text ? [{ name, text }] : []),
      );
    },

    async add({ recordId, name, mediaType, bytes, path, text, by }) {
      const { data, error } = await table()
        .insert({
          ...{ record_id: recordId, name, media_type: mediaType, bytes, path, created_by: by },
          facts: { text, read: text.length > 0 },
        })
        .select(COLUMNS)
        .single();
      if (error) throw failed('write', error);
      return fileOf(data as unknown as Row);
    },

    async remove(id) {
      const { error } = await table().delete().eq('id', id);
      if (error) throw failed('delete', error);
    },
  };
}
