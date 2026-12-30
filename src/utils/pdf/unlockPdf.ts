/**
 * An unlocked copy of a PDF that asks for a password, or that opens for
 * everybody but may not be printed or changed.
 *
 * pdf-lib reads and writes PDFs but has no part that unlocks one: it refuses a
 * locked file, or reads it as if it were not locked and finds garbled words.
 * So its reader is extended here: each object is unlocked the moment it has
 * been read, before anything looks inside it, and the whole file is written
 * again without the lock. All password locks of the PDF standard are covered:
 * RC4 and AES, with keys of 40 to 256 bits.
 *
 * Load it when it is needed (`await import(...)`): pdf-lib comes with it.
 */
import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFParser,
  PDFRawStream,
  PDFRef,
  PDFStreamWriter,
  PDFString,
  type PDFContext,
  type PDFObject,
} from 'pdf-lib';
import { aesCbcUnlock, md5, rc4 } from './ciphers';
import { joined, keyFromPassword } from './passwordKey';

/** Why there is no unlocked copy. */
export type LockProblem =
  /** It opens only with a password, and none was given. */
  | 'needs-password'
  | 'wrong-password'
  | 'not-locked'
  /** Locked for the holder of a certificate, or in a way the standard does not know. */
  | 'other-lock'
  | 'unreadable';

export class LockedPdfError extends Error {
  readonly problem: LockProblem;

  constructor(problem: LockProblem, cause?: unknown) {
    super(`No unlocked copy of this PDF: ${problem}`, { cause });
    this.name = 'LockedPdfError';
    this.problem = problem;
  }
}

/** The ciphers, by the names the standard has for them. */
type Cipher = 'None' | 'V2' | 'AESV2' | 'AESV3';

/** How many objects are read or written before the page gets its turn. */
const OBJECTS_PER_TURN = 500;

const NOTHING = new Uint8Array(0);
const SALT = new TextEncoder().encode('sAlT');

const entry = (dict: PDFDict, key: string) => dict.lookup(PDFName.of(key));

const nameIn = (dict: PDFDict, key: string): string | undefined => {
  const value = entry(dict, key);
  return value instanceof PDFName ? value.decodeText() : undefined;
};

const numberIn = (dict: PDFDict, key: string): number | undefined => {
  const value = entry(dict, key);
  return value instanceof PDFNumber ? value.asNumber() : undefined;
};

const isString = (object: PDFObject | undefined): object is PDFString | PDFHexString =>
  object instanceof PDFString || object instanceof PDFHexString;

const bytesOf = (object: PDFObject | undefined): Uint8Array =>
  isString(object) ? object.asBytes() : NOTHING;

/**
 * Gets every object that stands by itself in the file as it has been read,
 * with its number, and gives the object to go on with. `lineEnd` is the line
 * end between a stream's last byte and the word "endstream".
 */
type Opener = (object: PDFObject, ref: PDFRef, lineEnd: Uint8Array) => PDFObject;

class ObjectReader extends PDFParser {
  private inside = false;
  private readonly open: Opener;

  constructor(bytes: Uint8Array, open: Opener) {
    super(bytes, OBJECTS_PER_TURN);
    this.open = open;
  }

  parseObject(): PDFObject {
    if (this.inside) return super.parseObject();
    const ref = this.numberBefore();
    this.inside = true;
    try {
      const object = super.parseObject();
      if (!ref) return object;
      const lineEnd = object instanceof PDFRawStream ? this.lineEndBefore('endstream') : NOTHING;
      return this.open(object, ref, lineEnd);
    } finally {
      this.inside = false;
    }
  }

  private lettersBefore(at: number, count: number): string {
    return String.fromCharCode(...this.bytes.slice(Math.max(0, at - count), at));
  }

  /** "12 0 obj" just before, or null: then this is a value of the trailer. */
  private numberBefore(): PDFRef | null {
    const header = /(\d+)\s+(\d+)\s+obj(?:\s|%[^\r\n]*[\r\n])*$/.exec(
      this.lettersBefore(this.bytes.offset(), 200),
    );
    return header && PDFRef.of(Number(header[1]), Number(header[2]));
  }

  private lineEndBefore(word: string): Uint8Array {
    const letters = this.lettersBefore(this.bytes.offset() - word.length, 2);
    return new TextEncoder().encode(/\r\n$|[\r\n]$/.exec(letters)?.[0] ?? '');
  }
}

const TRAILER = ['Root', 'Encrypt', 'Info', 'ID'] as const;

async function read(bytes: Uint8Array, open: Opener): Promise<PDFContext> {
  // A file made to be shown while it loads has two trailers, of which only the
  // first is complete. pdf-lib keeps the last one, and with it no lock.
  const trailer: PDFContext['trailerInfo'] = {};
  const reader = new ObjectReader(bytes, (object, ref, lineEnd) => {
    if (!(object instanceof PDFRawStream) || nameIn(object.dict, 'Type') !== 'XRef') {
      return open(object, ref, lineEnd);
    }
    for (const key of TRAILER) trailer[key] = object.dict.get(PDFName.of(key)) ?? trailer[key];
    return object;
  });
  try {
    const context = await reader.parseDocument();
    for (const key of TRAILER) context.trailerInfo[key] ??= trailer[key];
    return context;
  } catch (error) {
    throw new LockedPdfError('unreadable', error);
  }
}

/** The cipher a lock means by the name of one of its "crypt filters". */
function cipherCalled(filter: string | undefined, lock: PDFDict): Cipher {
  if (!filter || filter === 'Identity') return 'None';
  const filters = entry(lock, 'CF');
  const found = filters instanceof PDFDict ? entry(filters, filter) : undefined;
  const method = found instanceof PDFDict ? nameIn(found, 'CFM') : undefined;
  if (method === 'None' || method === 'V2' || method === 'AESV2' || method === 'AESV3') {
    return method;
  }
  throw new LockedPdfError('other-lock');
}

/** What the lock says of itself. A lock that is not a password's is refused. */
function readLock(lock: PDFDict) {
  const version = numberIn(lock, 'V') ?? 0;
  if (nameIn(lock, 'Filter') !== 'Standard' || ![1, 2, 4, 5].includes(version)) {
    throw new LockedPdfError('other-lock');
  }
  const bits = version === 1 ? 40 : version === 2 ? (numberIn(lock, 'Length') ?? 40) : 128;
  return {
    streams: version >= 4 ? cipherCalled(nameIn(lock, 'StmF'), lock) : ('V2' as const),
    strings: version >= 4 ? cipherCalled(nameIn(lock, 'StrF'), lock) : ('V2' as const),
    revision: numberIn(lock, 'R') ?? 0,
    keyLength: Math.min(16, Math.max(5, bits >> 3)),
    metadataLocked: entry(lock, 'EncryptMetadata') !== PDFBool.False,
  };
}

function unlocked(data: Uint8Array, cipher: Cipher, key: Uint8Array, ref: PDFRef): Uint8Array {
  if (cipher === 'None') return data;
  const { objectNumber: number, generationNumber: generation } = ref;
  /** Every object has a key of its own, except in the newest kind. */
  const own = () => {
    const place = Uint8Array.of(number, number >> 8, number >> 16, generation, generation >> 8);
    const digest = md5(joined(key, place, cipher === 'AESV2' ? SALT : NOTHING));
    return digest.subarray(0, Math.min(key.length + 5, 16));
  };
  if (cipher === 'V2') return rc4(own(), data);

  // The first block only starts the cipher, and the last byte says how many
  // bytes were added to fill the last block.
  if (data.length < 32) return NOTHING;
  const plain = aesCbcUnlock(
    cipher === 'AESV3' ? key : own(),
    data.subarray(0, 16),
    data.subarray(16),
  );
  const added = plain[plain.length - 1];
  return added >= 1 && added <= 16 ? plain.subarray(0, plain.length - added) : plain;
}

/** Takes "Crypt" off a stream's filters, and gives the name of the cipher it stands for. */
function takeCryptFilter(dict: PDFDict): string | undefined {
  const settings = entry(dict, 'DecodeParms');
  const own = settings instanceof PDFArray ? settings.lookup(0) : settings;
  for (const key of ['Filter', 'DecodeParms']) {
    const list = entry(dict, key);
    if (list instanceof PDFArray && list.size() > 1) list.remove(0);
    else dict.delete(PDFName.of(key));
  }
  return own instanceof PDFDict ? nameIn(own, 'Name') : undefined;
}

/** Unlocks the objects of the file `locked`, whose lock is `lock`, with `key`. */
function openerOf(locked: PDFContext, lock: PDFDict, key: Uint8Array): Opener {
  const { streams, strings, metadataLocked } = readLock(lock);

  const open = (object: PDFObject, ref: PDFRef): PDFObject => {
    if (isString(object)) {
      const plain = unlocked(object.asBytes(), strings, key, ref);
      return PDFHexString.of(
        Array.from(plain, (byte) => byte.toString(16).padStart(2, '0')).join(''),
      );
    }
    if (object instanceof PDFArray) {
      for (let i = 0; i < object.size(); i++) object.set(i, open(object.get(i), ref));
    } else if (object instanceof PDFDict) {
      // The signature itself stands outside the lock.
      const signed = object.has(PDFName.of('ByteRange'));
      for (const [field, value] of object.entries()) {
        if (!signed || field !== PDFName.of('Contents')) object.set(field, open(value, ref));
      }
    }
    return object;
  };

  const cipherOf = (dict: PDFDict): Cipher => {
    const filters = entry(dict, 'Filter');
    const first = filters instanceof PDFArray ? filters.lookup(0) : filters;
    if (first === PDFName.of('Crypt')) return cipherCalled(takeCryptFilter(dict), lock);
    return nameIn(dict, 'Type') === 'Metadata' && !metadataLocked ? 'None' : streams;
  };

  /**
   * The bytes of a stream. When its length stands elsewhere in the file,
   * pdf-lib stops before a line end in front of "endstream", which can be the
   * last byte of the locked data.
   */
  const contentsOf = ({ dict, contents }: PDFRawStream, cipher: Cipher, lineEnd: Uint8Array) => {
    const length = dict.get(PDFName.of('Length'));
    const real = locked.lookup(length);
    const whole = joined(contents, lineEnd);
    if (real instanceof PDFNumber) {
      const count = real.asNumber();
      if (count >= contents.length && count <= whole.length) return whole.subarray(0, count);
    }
    return cipher === 'V2' ? contents : whole;
  };

  return (object, ref, lineEnd) => {
    if (!(object instanceof PDFRawStream)) return open(object, ref);
    open(object.dict, ref);
    const cipher = cipherOf(object.dict);
    const contents = contentsOf(object, cipher, lineEnd);
    return PDFRawStream.of(object.dict, unlocked(contents, cipher, key, ref));
  };
}

/**
 * The same document without its lock. `password` may be either of the file's
 * two, and is not needed for a file that opens for everybody.
 *
 * @throws LockedPdfError saying why there is no copy
 */
export async function unlockPdf(bytes: Uint8Array, password = ''): Promise<Uint8Array> {
  // First only what is needed to find the key: what is packed inside locked
  // streams cannot be read yet.
  const locked = await read(bytes, (object) =>
    object instanceof PDFRawStream && nameIn(object.dict, 'Type') === 'ObjStm' ? PDFNull : object,
  );
  const { Encrypt, ID } = locked.trailerInfo;
  if (!Encrypt) throw new LockedPdfError('not-locked');
  const lock = locked.lookup(Encrypt);
  if (!(lock instanceof PDFDict)) throw new LockedPdfError('unreadable');

  const ids = locked.lookup(ID);
  const { revision, keyLength, metadataLocked } = readLock(lock);
  const record = {
    revision,
    keyLength,
    metadataLocked,
    permissions: numberIn(lock, 'P') ?? 0,
    fileId: ids instanceof PDFArray ? bytesOf(ids.lookup(0)) : NOTHING,
    user: bytesOf(entry(lock, 'U')),
    owner: bytesOf(entry(lock, 'O')),
    userKey: bytesOf(entry(lock, 'UE')),
    ownerKey: bytesOf(entry(lock, 'OE')),
  };
  const key =
    (await keyFromPassword(password, record)) ??
    (password ? await keyFromPassword('', record) : null);
  if (!key) throw new LockedPdfError(password ? 'wrong-password' : 'needs-password');

  const open = await read(bytes, openerOf(locked, lock, key));
  if (!(open.lookup(open.trailerInfo.Root) instanceof PDFDict)) {
    throw new LockedPdfError('unreadable');
  }
  open.trailerInfo.Encrypt = undefined;
  if (Encrypt instanceof PDFRef) open.delete(Encrypt);
  return PDFStreamWriter.forContext(open, OBJECTS_PER_TURN).serializeToBuffer();
}
