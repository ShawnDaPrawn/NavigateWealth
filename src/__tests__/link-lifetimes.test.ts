// @vitest-environment node
/**
 * No text says how many hours an emailed sign-in link lasts.
 *
 * WHY THIS EXISTS: the welcome email of a new client and the invitation of a
 * new colleague promised 24 hours, and so did the page after signing up. The
 * page for a forgotten password said 15 minutes, and the page that link leads
 * to said 24 hours again. None of them can know: one setting of the sign-in
 * service (Supabase, "Email OTP expiration") decides it for all of these links,
 * and its default is an hour. A client who trusted the email and opened it in
 * the evening read that the link had expired.
 *
 * WHEN THIS FAILS: say that the link works for a limited time and how to get a
 * new one, without a number. A code or a link whose lifetime our own code
 * checks may name it: word it without "link", or list the file below.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

/** Links of our own, with a lifetime that our own code checks. */
const OWN_LINKS = new Set<string>([]);

const PROMISE =
  /\blinks?\b[^.\n]{0,60}\b(?:expires?|valid|lasts?)\b[^.\n]{0,30}\b\d+ (?:minutes?|hours?|days?)\b/i;

it('promises no lifetime for a link that the sign-in service sends', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\n')
    .filter((file) => /\.tsx?$/.test(file) && !file.includes('__tests__') && !OWN_LINKS.has(file));
  const promises = files.flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => !/^\s*(?:\/\/|\*|\/\*)/.test(line) && PROMISE.test(line))
      .map((line) => `${file}: ${line.trim()}`),
  );
  expect(promises).toEqual([]);
});
