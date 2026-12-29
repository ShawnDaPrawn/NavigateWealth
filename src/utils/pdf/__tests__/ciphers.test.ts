/**
 * The ciphers a locked PDF is read with, against the published examples of
 * each: RFC 1321 (MD5), RFC 6229 (RC4) and NIST SP 800-38A (AES in CBC mode).
 */
import { describe, expect, it } from 'vitest';
import { aesCbcUnlock, md5, rc4 } from '../ciphers';

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const bytes = (text: string) =>
  Uint8Array.from(text.replace(/\s/g, '').match(/../g) ?? [], (pair) => parseInt(pair, 16));
const ascii = (text: string) => new TextEncoder().encode(text);

describe('md5', () => {
  it.each([
    ['', 'd41d8cd98f00b204e9800998ecf8427e'],
    ['a', '0cc175b9c0f1b6a831c399e269772661'],
    ['message digest', 'f96b697d7cb7938d525a2f31aaf161d0'],
    [
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
      'd174ab98d277d9f5a5611c2c9f419d9f',
    ],
    [
      '12345678901234567890123456789012345678901234567890123456789012345678901234567890',
      '57edf4a22be3c955ac49da2e2107b67a',
    ],
  ])('of %j', (text, digest) => {
    expect(hex(md5(ascii(text)))).toBe(digest);
  });

  it.each([55, 56, 57, 63, 64, 65])('pads %i bytes as the standard says', (length) => {
    // The lengths around the end of a block, where the padding needs one more.
    const known: Record<number, string> = {
      55: 'ef1772b6dff9a122358552954ad0df65',
      56: '3b0c8ac703f828b04c6c197006d17218',
      57: '652b906d60af96844ebd21b674f35e93',
      63: 'b06521f39153d618550606be297466d5',
      64: '014842d480b571495a4a0363793f7367',
      65: 'c743a45e0d2e6a95cb859adae0248435',
    };
    expect(hex(md5(ascii('a'.repeat(length))))).toBe(known[length]);
  });
});

it('unlocks RC4 with keys of 40 and 128 bits', () => {
  const zeros = new Uint8Array(16);
  expect(hex(rc4(bytes('0102030405'), zeros))).toBe('b2396305f03dc027ccc3524a0a1118a8');
  expect(hex(rc4(bytes('0102030405060708090a0b0c0d0e0f10'), zeros))).toBe(
    '9ac7cc9a609d1ef7b2932899cde41b97',
  );
  const key = ascii('Key');
  expect(new TextDecoder().decode(rc4(key, rc4(key, ascii('Plaintext'))))).toBe('Plaintext');
});

describe('AES in CBC mode', () => {
  const iv = bytes('000102030405060708090a0b0c0d0e0f');
  const plain =
    '6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e51' +
    '30c81c46a35ce411e5fbc1191a0a52eff69f2445df4f9b17ad2b417be66c3710';

  it.each([
    [
      '128',
      '2b7e151628aed2a6abf7158809cf4f3c',
      `7649abac8119b246cee98e9b12e9197d5086cb9b507219ee95db113a917678b2
       73bed6b8e3c1743b7116e69e222295163ff1caa1681fac09120eca307586e1a7`,
    ],
    [
      '192',
      '8e73b0f7da0e6452c810f32b809079e562f8ead2522c6b7b',
      `4f021db243bc633d7178183a9fa071e8b4d9ada9ad7dedf4e5e738763f69145a
       571b242012fb7ae07fa9baac3df102e008b0e27988598881d920a9e64f5615cd`,
    ],
    [
      '256',
      '603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4',
      `f58c4c04d6e5f1ba779eabfb5f7bfbd69cfc4e967edb808d679f777bc6702c7d
       39f23369a9d9bacfa530e26304231461b2eb05e2c39be9fcda6c19078c6a9d1b`,
    ],
  ])('unlocks with a key of %s bits', (_bits, key, locked) => {
    expect(hex(aesCbcUnlock(bytes(key), iv, bytes(locked)))).toBe(plain);
  });

  it('leaves out bytes after the last whole block, and reads a part of a larger buffer', () => {
    const key = bytes('2b7e151628aed2a6abf7158809cf4f3c');
    const larger = bytes(`ffffff 7649abac8119b246cee98e9b12e9197d 0a0b`);
    expect(hex(aesCbcUnlock(key, iv, larger.subarray(3)))).toBe(plain.slice(0, 32));
    expect(aesCbcUnlock(key, iv, new Uint8Array(5))).toHaveLength(0);
  });
});
