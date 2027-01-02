/**
 * Attachment upload to storage — the one capability both a direct message and a campaign need.
 *
 * Split out of `communication-service.ts` (1,387 lines), a stateless class whose
 * `this.` only ever called a sibling method. The class remains as a facade with
 * field assignments; the logger keeps its channel name.
 */
import { Buffer } from 'node:buffer';
import { createModuleLogger } from './stderr-logger.ts';
import { ValidationError } from './error.middleware.ts';
import { createClient } from './supabase-sdk.ts';
import type { StoredAttachment } from './communication-service-helpers.ts';

const log = createModuleLogger('communication-service');

const BUCKET_NAME = 'make-91ed8379-communication';

export async function uploadFile(file: File): Promise<StoredAttachment> {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  // Ensure bucket exists
  try {
    const { data: buckets } = await supabase.storage.listBuckets();
    const bucketExists = buckets?.some((b) => b.name === BUCKET_NAME);
    if (!bucketExists) {
      await supabase.storage.createBucket(BUCKET_NAME, {
        public: true,
        fileSizeLimit: 10485760, // 10MB
      });
    }
  } catch (e) {
    log.warn('Bucket check failed', { error: String(e) });
  }

  // Whoever has the address can open the file, because the bucket is public. The
  // random folder is what keeps anybody else from guessing it.
  const sanitizedName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_');
  const path = `${crypto.randomUUID()}/${sanitizedName}`;

  const fileBuffer = await file.arrayBuffer();

  const { data: _data, error } = await supabase.storage.from(BUCKET_NAME).upload(path, fileBuffer, {
    contentType: file.type,
    upsert: false,
  });

  if (error) {
    throw new Error(`Upload failed: ${error.message}`);
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from(BUCKET_NAME).getPublicUrl(path);

  return {
    id: crypto.randomUUID(),
    name: file.name,
    path: path,
    bucket: BUCKET_NAME,
    type: file.type,
    size: file.size,
    url: publicUrl,
  };
}

/**
 * The files of a campaign, ready to email (`content`) and to file in the
 * portal (`url`).
 *
 * Throws rather than leaving one out: a campaign must not reach clients
 * without a document its text refers to. Only the communication bucket is
 * read, since the reference comes from the browser and this client can read
 * every bucket.
 */
export async function loadAttachments(
  refs: { id: string; name: string; path: string; bucket: string; type: string; size: number }[],
): Promise<StoredAttachment[]> {
  if (refs.length === 0) return [];
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );
  const bucket = supabase.storage.from(BUCKET_NAME);

  return await Promise.all(
    refs.map(async (ref) => {
      if (ref.bucket !== BUCKET_NAME) {
        throw new ValidationError(`"${ref.name}" is not a communication attachment`);
      }
      const { data, error } = await bucket.download(ref.path);
      if (error || !data) {
        log.error('Attachment could not be read', error, { path: ref.path });
        throw new ValidationError(
          `The attachment "${ref.name}" could not be read, so nothing was sent. Attach it again.`,
        );
      }
      return {
        ...ref,
        url: bucket.getPublicUrl(ref.path).data.publicUrl,
        content: Buffer.from(await data.arrayBuffer()).toString('base64'),
      };
    }),
  );
}
