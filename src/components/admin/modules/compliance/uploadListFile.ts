/**
 * Replace a screening list without sending the whole file in one request.
 *
 * The edge worker that receives the upload has about 2 seconds of CPU. A
 * single request that parses tens of thousands of rows is stopped before it
 * can save anything. This reads the file in the browser, with the same parser
 * the server uses, and stores it a few hundred entries at a time. The list
 * itself changes only when every part has been stored.
 */
import { api } from '../../../../utils/api/client';
import { fileText } from '../../../../shared/formatting/fileText';
import {
  openListFile,
  type ParsedList,
  type ScreeningEntry,
  type StoredList,
} from '../../../../shared/compliance';

export interface UploadedList {
  list: StoredList;
  format: string;
  skipped: number;
  added: number;
  removed: number;
}

const records = '/compliance/records';
const opts = { retryTransientFailures: false, cache: 'no-store' } as const;

const count = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

interface UploadProgress {
  pending: true;
  phase: 'preparing' | 'comparing' | 'finishing';
  done: number;
  total: number;
}

const phaseText: Record<UploadProgress['phase'], string> = {
  preparing: 'Preparing the comparison',
  comparing: 'Comparing with the current list',
  finishing: 'Finishing the list',
};

function isProgress(value: UploadedList | UploadProgress): value is UploadProgress {
  return 'pending' in value && value.pending;
}

export async function uploadListInParts(
  id: string,
  file: File,
  versionDate: string,
  onProgress?: (message: string) => void,
): Promise<UploadedList> {
  onProgress?.('Reading the file');
  const reader = openListFile(await fileText(file), file.name || 'list');
  const first = reader.next();
  if (!first || !reader.format) {
    throw new Error(
      'No names were found. Use the UN consolidated XML, or a CSV with a “Name” column.',
    );
  }
  const format = reader.format as ParsedList['format'];
  onProgress?.('Saving the list');
  const started = await api.post<{ uploadId: string }>(
    `${records}/lists/${id}/uploads`,
    { fileName: file.name || 'list', versionDate, format },
    opts,
  );
  const root = `${records}/lists/${id}/uploads/${started.uploadId}`;
  try {
    let batch: ScreeningEntry[] | null = first;
    let index = 0;
    let saved = 0;
    while (batch) {
      await api.post(`${root}/parts`, { index, entries: batch }, opts);
      saved += batch.length;
      index += 1;
      if (index > 2_000) {
        throw new Error('This file has more rows than one list can hold.');
      }
      onProgress?.(`Saving entries (${count(saved)} so far)`);
      batch = reader.next();
    }
    if (reader.entries !== saved) {
      throw new Error('The file could not be read all the way through. Upload it again.');
    }
    for (let step = 0; step < 10_000; step++) {
      const outcome = await api.post<UploadedList | UploadProgress>(
        `${root}/commit`,
        { entries: reader.entries, skipped: reader.skipped },
        opts,
      );
      if (isProgress(outcome)) {
        onProgress?.(phaseText[outcome.phase] ?? 'Finishing the list');
        continue;
      } else {
        return outcome;
      }
    }
    throw new Error('The upload did not finish. Upload the file again.');
  } catch (error) {
    await api.delete(root, opts).catch(() => undefined);
    throw error;
  }
}
