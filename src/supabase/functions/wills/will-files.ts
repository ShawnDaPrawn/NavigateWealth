/**
 * Where an issued will's PDF is kept: the private `wills` bucket.
 *
 * The file is stored once, when the will is issued, and is never made again
 * from the answers: the stored file is what the client was given
 * (docs/GUIDELINES.md §25.4). The bucket has no Storage policy, so only this
 * function, holding the service role, reads or writes it.
 *
 * `WillFiles` is an interface so that the routes run in a test against files
 * held in memory.
 */
import { serviceClient } from './service-client.ts';

export const WILLS_BUCKET = 'wills';

export interface WillFiles {
  /** Stores a new file. Throws if it cannot, or if a file is already there. */
  put(path: string, bytes: Uint8Array): Promise<void>;
  /** The stored file. Throws if it cannot be read. */
  get(path: string): Promise<Uint8Array>;
  remove(path: string): Promise<void>;
}

/** `<owner>/<will>/<code>.pdf`: a person's wills sit under their own id. */
export const willFilePath = (userId: string, willId: string, code: string): string =>
  `${userId}/${willId}/${code}.pdf`;

/** The files the deployed function uses. */
export function createSupabaseWillFiles(): WillFiles {
  const bucket = () => serviceClient().storage.from(WILLS_BUCKET);
  return {
    async put(path, bytes) {
      const { error } = await bucket().upload(path, bytes, {
        contentType: 'application/pdf',
        upsert: false,
      });
      if (error) throw new Error(`Could not store the will's file: ${error.message}`);
    },

    async get(path) {
      const { data, error } = await bucket().download(path);
      if (error || !data) throw new Error(`Could not read the will's file: ${error?.message}`);
      return new Uint8Array(await data.arrayBuffer());
    },

    async remove(path) {
      const { error } = await bucket().remove([path]);
      if (error) throw new Error(`Could not remove the will's file: ${error.message}`);
    },
  };
}
