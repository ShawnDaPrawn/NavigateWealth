/**
 * The library's passage vectors, kept for the life of this worker.
 *
 * One answer searches the library before the model starts and again on every
 * lookup the model makes. Each search used to read every vector again, about
 * 22 MB of JSON, and a few searches used up the two seconds of CPU a worker
 * has: the reply stopped half-way through (issue #598). Read once, they are a
 * few MB of numbers. A source is read again as soon as it is indexed again.
 */

/** Rows read per request, and requests in flight at once: about 2.5 MB held at a time. */
const ROWS_PER_READ = 100;
const READS_AT_ONCE = 5;

export interface VectorSource {
  /** The id segment the source's rows are stored under. */
  key: string;
  chunkCount: number;
  /** Changes whenever the passages are embedded again. Empty: read every time. */
  version: string;
}

type Vectors = Array<Float32Array | null>;
type Read = (ids: string[]) => Promise<Array<{ embedding?: number[] } | null | undefined>>;

const kept = new Map<string, { version: string; vectors: Vectors }>();

export function inBatches<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Every source's vectors, in passage order. `null` where a row is missing. */
export async function passageVectors(
  sources: readonly VectorSource[],
  read: Read,
): Promise<Map<string, Vectors>> {
  const found = new Map<string, Vectors>();
  const toRead: Array<{ key: string; chunkIndex: number }> = [];
  for (const { key, chunkCount, version } of sources) {
    const known = kept.get(key);
    if (version && known?.version === version) {
      found.set(key, known.vectors);
      continue;
    }
    found.set(key, new Array<null>(chunkCount).fill(null));
    for (let chunkIndex = 0; chunkIndex < chunkCount; chunkIndex++) {
      toRead.push({ key, chunkIndex });
    }
  }
  // A few full requests at a time, each parsed and shrunk before the next.
  for (const group of inBatches(inBatches(toRead, ROWS_PER_READ), READS_AT_ONCE)) {
    await Promise.all(
      group.map(async (passages) => {
        const rows = await read(passages.map((p) => `${p.key}:${p.chunkIndex}`));
        passages.forEach((p, i) => {
          const embedding = rows[i]?.embedding;
          if (embedding) found.get(p.key)![p.chunkIndex] = Float32Array.from(embedding);
        });
      }),
    );
  }
  for (const { key, version } of sources) {
    const vectors = found.get(key)!;
    // A source caught half-written is read again next time.
    if (version && vectors.every(Boolean)) kept.set(key, { version, vectors });
  }
  return found;
}
