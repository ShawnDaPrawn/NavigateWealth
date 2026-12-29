/**
 * From a password to the key a PDF was locked with (ISO 32000-2, 7.6.4).
 *
 * A PDF can have two passwords: one to open it, and the owner's, which also
 * lifts the restrictions on printing and changing it. Either leads to the key.
 * A file that opens for everybody has an empty password to open it.
 */
import { aesCbcUnlock, md5, rc4 } from './ciphers';

/** What a locked PDF writes down about its passwords. */
export interface PasswordRecord {
  /** Which way the key was made (the standard's "revision"), 2 to 6. */
  revision: number;
  /** The length of the key in bytes. */
  keyLength: number;
  permissions: number;
  /** The first half of the file's own id. */
  fileId: Uint8Array;
  metadataLocked: boolean;
  user: Uint8Array;
  owner: Uint8Array;
  /** The key itself, locked with each password (revisions 5 and 6). */
  userKey: Uint8Array;
  ownerKey: Uint8Array;
}

/** What fills up a password of fewer than 32 characters. */
const FILLING = Uint8Array.from([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);

const NOTHING = new Uint8Array(0);

export function joined(...parts: Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

const same = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);

/** RC4 once for each round, with every byte of the key changed by its number. */
const inRounds = (rounds: number[], key: Uint8Array, data: Uint8Array) =>
  rounds.reduce(
    (done, round) =>
      rc4(
        Uint8Array.from(key, (byte) => byte ^ round),
        done,
      ),
    data,
  );

const ROUNDS_UP = Array.from({ length: 20 }, (_, round) => round);
const ROUNDS_DOWN = [...ROUNDS_UP].reverse();

/** Revisions 2 to 4, made with MD5 and RC4. */
function olderKey(password: string, record: PasswordRecord): Uint8Array | null {
  const { revision, keyLength, fileId } = record;
  const owner = record.owner.subarray(0, 32);
  const letters = Uint8Array.from(password, (letter) => letter.charCodeAt(0));
  const filled = joined(letters, FILLING).slice(0, 32);
  const again = (digest: Uint8Array, length: number) => {
    let done = digest;
    for (let i = 0; i < 50; i++) done = md5(done.subarray(0, length));
    return done;
  };

  const keyWhenItOpens = (userPassword: Uint8Array): Uint8Array | null => {
    const permissions = new DataView(new ArrayBuffer(4));
    permissions.setInt32(0, record.permissions, true);
    const digest = md5(
      joined(
        userPassword,
        owner,
        new Uint8Array(permissions.buffer),
        fileId,
        revision >= 4 && !record.metadataLocked ? new Uint8Array(4).fill(255) : NOTHING,
      ),
    );
    const key = (revision === 2 ? digest : again(digest, keyLength)).slice(0, keyLength);
    const opens =
      revision === 2
        ? same(rc4(key, FILLING), record.user.subarray(0, 32))
        : same(inRounds(ROUNDS_UP, key, md5(joined(FILLING, fileId))), record.user.subarray(0, 16));
    return opens ? key : null;
  };

  // The owner's password unlocks the other one, which then leads to the key.
  const digest = md5(filled);
  const ownerCipher = (revision === 2 ? digest : again(digest, 16)).slice(0, keyLength);
  const userPassword =
    revision === 2 ? rc4(ownerCipher, owner) : inRounds(ROUNDS_DOWN, ownerCipher, owner);
  return keyWhenItOpens(filled) ?? keyWhenItOpens(userPassword);
}

async function sha(bits: 256 | 384 | 512, data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest(`SHA-${bits}`, data as BufferSource));
}

async function aesCbcLock(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const cipher = await crypto.subtle.importKey('raw', key as BufferSource, 'AES-CBC', false, [
    'encrypt',
  ]);
  const locked = await crypto.subtle.encrypt(
    { name: 'AES-CBC', iv: iv as BufferSource },
    cipher,
    data as BufferSource,
  );
  // WebCrypto adds a block of padding, which the standard has no place for.
  return new Uint8Array(locked, 0, data.length);
}

/** The digest of revisions 5 and 6: SHA-256 alone, or hardened (Algorithm 2.B). */
async function newerDigest(
  revision: number,
  password: Uint8Array,
  salt: Uint8Array,
  user: Uint8Array,
): Promise<Uint8Array> {
  let digest = await sha(256, joined(password, salt, user));
  if (revision === 5) return digest;
  for (let round = 0, lastByte = 0; round < 64 || lastByte > round - 32; round++) {
    const once = joined(password, digest, user);
    const locked = await aesCbcLock(
      digest.subarray(0, 16),
      digest.subarray(16, 32),
      joined(...Array.from({ length: 64 }, () => once)),
    );
    const rest = locked.subarray(0, 16).reduce((sum, byte) => sum + byte, 0) % 3;
    digest = await sha(([256, 384, 512] as const)[rest], locked);
    lastByte = locked[locked.length - 1];
  }
  return digest.slice(0, 32);
}

/** Revisions 5 and 6, made with SHA-2: the key is in the file, locked with each password. */
async function newerKey(password: string, record: PasswordRecord): Promise<Uint8Array | null> {
  const letters = new TextEncoder().encode(password.normalize('NFKC')).slice(0, 127);
  const user = record.user.subarray(0, 48);
  const tries = [
    { check: user, locked: record.userKey, with: NOTHING },
    { check: record.owner, locked: record.ownerKey, with: user },
  ];
  for (const { check, locked, with: more } of tries) {
    const digest = (salt: Uint8Array) => newerDigest(record.revision, letters, salt, more);
    if (same(await digest(check.subarray(32, 40)), check.subarray(0, 32))) {
      return aesCbcUnlock(await digest(check.subarray(40, 48)), new Uint8Array(16), locked);
    }
  }
  return null;
}

/** The key, or null when this is neither of the file's passwords. */
export async function keyFromPassword(
  password: string,
  record: PasswordRecord,
): Promise<Uint8Array | null> {
  return record.revision >= 5 ? newerKey(password, record) : olderKey(password, record);
}
