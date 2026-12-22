/**
 * Files on a To-Do card, in their private storage bucket. The card's list of
 * them is `repositories/task-files.ts`. Staff add files on the task page
 * (`todo-routes.ts`); an agent adds and reads them through the Agent Hub
 * (`vault-task-files.ts`).
 */
import { createClient } from 'jsr:@supabase/supabase-js@2.49.8';

const BUCKET = 'make-91ed8379-todo-attachments';

const storage = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!).storage;

/** One file, as the card's list keeps it. */
export interface TaskFile {
  id: string;
  name: string;
  size: number;
  type: string;
  path: string;
  uploadedAt: string;
  /** Who added it. The database names an agent itself. */
  uploadedBy?: string;
}

/** Puts the file in storage. It is on the card only once it is on the card's list. */
export async function storeTaskFile(
  taskId: string,
  { name, type, body }: { name: string; type: string; body: File | Uint8Array },
): Promise<TaskFile> {
  const store = storage();
  const { data: buckets } = await store.listBuckets();
  if (!buckets?.some((b) => b.name === BUCKET)) {
    await store.createBucket(BUCKET, {
      public: false,
      fileSizeLimit: 10485760, // 10MB
    });
  }
  const path = `${taskId}/${Date.now()}-${name.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
  const { error } = await store.from(BUCKET).upload(path, body, {
    contentType: type,
    upsert: false,
  });
  if (error) throw new Error('Could not store the file: ' + error.message);
  return {
    id: crypto.randomUUID(),
    name,
    size: body instanceof Uint8Array ? body.byteLength : body.size,
    type,
    path,
    uploadedAt: new Date().toISOString(),
  };
}

export async function loadTaskFile(path: string): Promise<Uint8Array> {
  const { data, error } = await storage().from(BUCKET).download(path);
  if (error || !data) throw new Error('Could not read the file');
  return new Uint8Array(await data.arrayBuffer());
}

export async function deleteStoredFile(path: string): Promise<void> {
  const { error } = await storage().from(BUCKET).remove([path]);
  if (error) throw new Error('Could not delete the file: ' + error.message);
}

/** A link that opens the file in a browser for a day. For staff only, never for an agent. */
export async function taskFileUrl(path: string): Promise<string | undefined> {
  const { data } = await storage()
    .from(BUCKET)
    .createSignedUrl(path, 60 * 60 * 24);
  return data?.signedUrl;
}
