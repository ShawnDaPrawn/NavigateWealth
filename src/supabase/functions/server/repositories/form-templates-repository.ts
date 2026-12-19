/**
 * Uploaded forms (a provider's PDF, such as an Allan Gray application): the
 * only code that touches the `form_template:*` keys.
 *
 * - `form_template:<id>` is the record: name, the PDF's boxes and what each
 *   is linked to on the client record.
 * - `form_template:list` is the ids in upload order. The forms page lists from
 *   it, so a record that is not on the list is not shown.
 * - `form_template:<id>:file` is where an older upload kept its PDF, before the
 *   PDF moved to storage (`form-template-document.ts`). Read as a fallback,
 *   and removed with the form.
 */

import { createKvRepository } from './kv-repository.ts';
import type { FormTemplateRecord } from '../../../../shared/form-prefill/types.ts';

const NAMESPACE = 'form_template:';
const LIST_ID = 'list';

const templates = createKvRepository<FormTemplateRecord>(NAMESPACE);
const lists = createKvRepository<string[]>(NAMESPACE);
const legacyFiles = createKvRepository<{ base64Content?: string }>(NAMESPACE);

const legacyFileId = (id: string) => `${id}:file`;

export function getTemplate(id: string): Promise<FormTemplateRecord | null> {
  return templates.get(id);
}

export function saveTemplate(record: FormTemplateRecord): Promise<void> {
  return templates.put(record.id, record);
}

/** Every uploaded form on the list, in upload order. */
export async function listTemplates(): Promise<FormTemplateRecord[]> {
  const ids = (await lists.get(LIST_ID)) ?? [];
  const records = await Promise.all(ids.map((id) => templates.get(id)));
  return records.filter((record): record is FormTemplateRecord => record !== null);
}

/** Save a new upload and put it on the list. */
export async function addTemplate(record: FormTemplateRecord): Promise<void> {
  await templates.put(record.id, record);
  const ids = (await lists.get(LIST_ID)) ?? [];
  if (!ids.includes(record.id)) {
    await lists.put(LIST_ID, [...ids, record.id]);
  }
}

/** Take a form off the list and remove its record and any older KV copy of its PDF. */
export async function removeTemplate(id: string): Promise<void> {
  const ids = (await lists.get(LIST_ID)) ?? [];
  if (ids.includes(id)) {
    await lists.put(
      LIST_ID,
      ids.filter((entry) => entry !== id),
    );
  }
  await templates.remove(id);
  await legacyFiles.remove(legacyFileId(id));
}

/** The PDF an older upload kept in the KV store, base64; null when there is none. */
export async function getLegacyTemplateFile(id: string): Promise<string | null> {
  const file = await legacyFiles.get(legacyFileId(id));
  return file?.base64Content ?? null;
}
