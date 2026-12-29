/**
 * The ciphers a locked PDF is read with: MD5, RC4, and AES in CBC mode.
 *
 * The browser's WebCrypto has neither of the first two, and its AES answers
 * only later, while a PDF is read in one go. These are here to open what
 * another program locked. Never use them to protect anything.
 */

const TURNS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const SINES = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32));

/** RFC 1321. */
export function md5(data: Uint8Array): Uint8Array {
  const padded = new Uint8Array((((data.length + 8) >>> 6) + 1) * 64);
  padded.set(data);
  padded[data.length] = 0x80;
  const words = new DataView(padded.buffer);
  words.setUint32(padded.length - 8, data.length << 3, true);
  words.setUint32(padded.length - 4, data.length >>> 29, true);

  let [a, b, c, d] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let block = 0; block < padded.length; block += 64) {
    const before = [a, b, c, d];
    for (let i = 0; i < 64; i++) {
      const round = i >> 4;
      let mixed: number;
      let word: number;
      if (round === 0) [mixed, word] = [(b & c) | (~b & d), i];
      else if (round === 1) [mixed, word] = [(d & b) | (~d & c), 5 * i + 1];
      else if (round === 2) [mixed, word] = [b ^ c ^ d, 3 * i + 5];
      else [mixed, word] = [c ^ (b | ~d), 7 * i];
      const sum = (a + mixed + SINES[i] + words.getUint32(block + (word & 15) * 4, true)) | 0;
      const turn = TURNS[round * 4 + (i & 3)];
      [a, b, c, d] = [d, (b + ((sum << turn) | (sum >>> (32 - turn)))) | 0, b, c];
    }
    a = (a + before[0]) | 0;
    b = (b + before[1]) | 0;
    c = (c + before[2]) | 0;
    d = (d + before[3]) | 0;
  }

  const digest = new DataView(new ArrayBuffer(16));
  [a, b, c, d].forEach((word, i) => digest.setInt32(i * 4, word, true));
  return new Uint8Array(digest.buffer);
}

/** RC4: the same call locks and unlocks. */
export function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const state = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + state[i] + key[i % key.length]) & 255;
    [state[i], state[j]] = [state[j], state[i]];
  }
  const out = new Uint8Array(data.length);
  for (let n = 0, i = 0, j = 0; n < data.length; n++) {
    i = (i + 1) & 255;
    const x = state[i];
    j = (j + x) & 255;
    const y = state[j];
    state[i] = y;
    state[j] = x;
    out[n] = data[n] ^ state[(x + y) & 255];
  }
  return out;
}

// AES (FIPS 197). A column of the state is one 32-bit word, first row on top.
const SBOX = new Uint8Array(256);
const SBOX_BACK = new Uint8Array(256);
/** For a byte of each row: the S-box back, then the column mixing back. */
const MIX_BACK = [0, 1, 2, 3].map(() => new Uint32Array(256));

(function workOutTables() {
  const power = new Uint8Array(255);
  const log = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) {
    power[i] = x;
    log[x] = i;
    x ^= (x << 1) ^ (x & 0x80 ? 0x11b : 0);
  }
  const times = (x: number, y: number) => (x === 0 ? 0 : power[(log[x] + log[y]) % 255]);
  for (let x = 0; x < 256; x++) {
    const inverse = x === 0 ? 0 : power[(255 - log[x]) % 255];
    const spread = inverse ^ (inverse << 1) ^ (inverse << 2) ^ (inverse << 3) ^ (inverse << 4);
    const s = (spread & 255) ^ (spread >>> 8) ^ 0x63;
    SBOX[x] = s;
    SBOX_BACK[s] = x;
  }
  for (let s = 0; s < 256; s++) {
    const x = SBOX_BACK[s];
    const word = (times(x, 14) << 24) | (times(x, 9) << 16) | (times(x, 13) << 8) | times(x, 11);
    MIX_BACK.forEach((table, row) => {
      table[s] = row === 0 ? word : (word >>> (8 * row)) | (word << (32 - 8 * row));
    });
  }
})();

/** The round keys in the order unlocking needs them, last round first. */
function keysBack(key: Uint8Array): Uint32Array[] {
  const size = key.length / 4;
  const rounds = size + 6;
  const given = new DataView(key.buffer, key.byteOffset, key.length);
  const words = new Uint32Array(4 * (rounds + 1));
  const replaced = (word: number) =>
    (SBOX[word >>> 24] << 24) |
    (SBOX[(word >>> 16) & 255] << 16) |
    (SBOX[(word >>> 8) & 255] << 8) |
    SBOX[word & 255];
  for (let i = 0, turn = 1; i < words.length; i++) {
    if (i < size) {
      words[i] = given.getUint32(i * 4);
      continue;
    }
    let word = words[i - 1];
    if (i % size === 0) {
      word = replaced((word << 8) | (word >>> 24)) ^ (turn << 24);
      turn = (turn << 1) ^ (turn & 0x80 ? 0x11b : 0);
    } else if (size > 6 && i % size === 4) {
      word = replaced(word);
    }
    words[i] = words[i - size] ^ word;
  }

  const mixedBack = (word: number) =>
    MIX_BACK[0][SBOX[word >>> 24]] ^
    MIX_BACK[1][SBOX[(word >>> 16) & 255]] ^
    MIX_BACK[2][SBOX[(word >>> 8) & 255]] ^
    MIX_BACK[3][SBOX[word & 255]];
  return Array.from({ length: rounds + 1 }, (_, i) => {
    const round = words.slice((rounds - i) * 4, (rounds - i + 1) * 4);
    return i === 0 || i === rounds ? round : round.map(mixedBack);
  });
}

/**
 * AES in CBC mode, unlocked: `key` of 16, 24 or 32 bytes, `iv` of 16. The
 * padding is left on, and bytes after the last whole block are left out.
 */
export function aesCbcUnlock(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  const keys = keysBack(key);
  const last = keys.length - 1;
  const blocks = Math.floor(data.length / 16);
  const out = new Uint8Array(blocks * 16);
  const from = new DataView(data.buffer, data.byteOffset, blocks * 16);
  const to = new DataView(out.buffer);
  const start = new DataView(iv.buffer, iv.byteOffset, 16);
  const [m0, m1, m2, m3] = MIX_BACK;

  let before = [start.getUint32(0), start.getUint32(4), start.getUint32(8), start.getUint32(12)];
  for (let at = 0; at < out.length; at += 16) {
    const locked = [
      from.getUint32(at),
      from.getUint32(at + 4),
      from.getUint32(at + 8),
      from.getUint32(at + 12),
    ];
    let a = locked[0] ^ keys[0][0];
    let b = locked[1] ^ keys[0][1];
    let c = locked[2] ^ keys[0][2];
    let d = locked[3] ^ keys[0][3];
    for (let i = 1; i < last; i++) {
      const k = keys[i];
      const a2 = m0[a >>> 24] ^ m1[(d >>> 16) & 255] ^ m2[(c >>> 8) & 255] ^ m3[b & 255] ^ k[0];
      const b2 = m0[b >>> 24] ^ m1[(a >>> 16) & 255] ^ m2[(d >>> 8) & 255] ^ m3[c & 255] ^ k[1];
      const c2 = m0[c >>> 24] ^ m1[(b >>> 16) & 255] ^ m2[(a >>> 8) & 255] ^ m3[d & 255] ^ k[2];
      d = m0[d >>> 24] ^ m1[(c >>> 16) & 255] ^ m2[(b >>> 8) & 255] ^ m3[a & 255] ^ k[3];
      a = a2;
      b = b2;
      c = c2;
    }
    const k = keys[last];
    const row = [a, b, c, d];
    for (let i = 0; i < 4; i++) {
      const word =
        (SBOX_BACK[row[i] >>> 24] << 24) |
        (SBOX_BACK[(row[(i + 3) & 3] >>> 16) & 255] << 16) |
        (SBOX_BACK[(row[(i + 2) & 3] >>> 8) & 255] << 8) |
        SBOX_BACK[row[(i + 1) & 3] & 255];
      to.setInt32(at + i * 4, word ^ k[i] ^ before[i]);
    }
    before = locked;
  }
  return out;
}
