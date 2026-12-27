/**
 * The server's own log lines: that they come out where Supabase keeps them, and
 * that they do not carry a client's details.
 *
 * Until 27 December 2026 the logger wrote to `Deno.stderr`, which Supabase does
 * not record, inside a `try` that hid the fact. Nobody could tell: the calls
 * were there, the runbooks said to look, and the logs were empty.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createModuleLogger, logger } from '../stderr-logger';
import { hidePersonalDetails } from '../shared-logger-utils';

// A made-up number with a correct check digit; it belongs to nobody.
const SA_ID = '8001015009087';

let errors: string[];
let warnings: string[];

function useLevel(level?: string) {
  vi.stubGlobal('Deno', {
    env: { get: (name: string) => (name === 'NW_LOG_LEVEL' ? level : undefined) },
  });
}

beforeEach(() => {
  errors = [];
  warnings = [];
  vi.spyOn(console, 'error').mockImplementation((line: string) => void errors.push(line));
  vi.spyOn(console, 'warn').mockImplementation((line: string) => void warnings.push(line));
  useLevel();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('where a line goes', () => {
  it('writes errors and warnings through the console, which is what Supabase keeps', () => {
    const log = createModuleLogger('policy-import');
    log.error('Import failed', new Error('the file is empty'), { runId: 'run-1' });
    log.warn('A row was skipped', { row: 7 });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('[ERROR] Import failed');
    expect(errors[0]).toContain('"module":"policy-import"');
    expect(errors[0]).toContain('"runId":"run-1"');
    expect(errors[0]).toContain('the file is empty');
    expect(warnings).toEqual(['[WARN] A row was skipped | {"row":7,"module":"policy-import"}']);
  });

  it('keeps ordinary notes back, so they cannot crowd out a failure', () => {
    logger.info('started');
    logger.success('finished');
    logger.debug('detail');
    expect([...errors, ...warnings]).toEqual([]);
  });

  it('writes them while NW_LOG_LEVEL is info, and never as errors', () => {
    useLevel('info');
    logger.info('started');
    logger.success('finished');
    logger.debug('detail');
    expect(errors).toEqual([]);
    expect(warnings).toEqual(['[INFO] started', '[SUCCESS] finished', '[DEBUG] detail']);
  });

  it('writes nothing outside the Edge runtime', () => {
    vi.stubGlobal('Deno', undefined);
    logger.error('from a test suite');
    expect(errors).toEqual([]);
  });
});

describe('a line never gets in the way', () => {
  it('survives a value that cannot be read', () => {
    const awkward = Object.defineProperty({}, 'field', {
      enumerable: true,
      get: () => {
        throw new Error('no');
      },
    });
    expect(() => logger.error('Failed', undefined, { awkward })).not.toThrow();
    expect(errors[0]).toContain('[ERROR] Failed');
  });

  it('survives a value that contains itself', () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    logger.warn('Loop', { loop });
    expect(warnings[0]).toContain('[Circular]');
  });

  it('stays under the 10,000 characters Supabase keeps', () => {
    logger.error('Refused', undefined, { body: 'x'.repeat(200_000) });
    expect(errors[0].length).toBeLessThanOrEqual(9_000);
  });

  it('prints a bare text or an error given as context whole', () => {
    // Spread into an object, a text came out one letter per key and an error empty.
    const log = createModuleLogger('auth');
    log.warn('Refused', 'the sender is unknown' as never);
    log.warn('Refused', new Error('timed out') as never);
    expect(warnings[0]).toContain('"detail":"the sender is unknown"');
    expect(warnings[1]).toContain('timed out');
  });
});

describe('personal details stay out', () => {
  it('hides addresses, phone numbers and identity numbers wherever they stand', () => {
    logger.error(
      `Could not reach jane.doe+test@example.co.za on 082 123 4567`,
      new Error(`Key (id)=(${SA_ID}) already exists for JANE@EXAMPLE.COM, +27 82 123 4567`),
      { note: 'or 27821234567' },
    );
    expect(errors[0]).not.toMatch(/example|jane|82.?123|8001015/i);
    expect(errors[0]).toContain('[email]');
    expect(errors[0]).toContain('[phone]');
    expect(errors[0]).toContain('[id number]');
  });

  it.each(['idNumber', 'id_number', 'clientIdNumber', 'surname', 'firstName', 'fileName'])(
    'hides the value of %s, whatever its spelling',
    (key) => {
      logger.warn('Saved', { profile: { [key]: 'Something private' } });
      expect(warnings[0]).not.toContain('Something private');
      expect(warnings[0]).toContain(`"${key}":"[REDACTED]"`);
    },
  );

  it('hides the name a person gave a stored file, and keeps what finds it', () => {
    const client = '1b4e28ba-2fa1-41d2-883f-0016d3cca427';
    expect(hidePersonalDetails(`${client}/1766802955000_Jane_Doe_ID-copy.pdf not found`)).toBe(
      `${client}/1766802955000_[file] not found`,
    );
  });

  it.each([
    'Jane Doe',
    'Jane Doe took out this policy in 2019',
    '{"cover": 100000, "name": Jane Doe, "since": 2019, "active": true}',
    '{"cover": 100000, "since": 2019, "name": Jane Doe',
    '{"since": 2019,\n"name":\tJane Doe}',
  ])('hides the words the JSON parser quotes from %j', (text) => {
    let unread: unknown;
    try {
      JSON.parse(text);
    } catch (error) {
      unread = error;
    }
    expect(String(unread)).toMatch(/Jane/);
    logger.error('Could not read the answer', unread);
    logger.error('Import failed', new Error('The answer is not JSON', { cause: unread }));
    expect(errors.join()).not.toMatch(/Jane|Doe/);
    expect(errors[0]).toMatch(/Unexpected token '.{1,2}', \[text] is not valid JSON/);
  });

  it("hides the token in a signer's link", () => {
    expect(hidePersonalDetails('GET /esign/sign-by-token/AbC123xyz?x=1')).toBe(
      'GET /esign/sign-by-token/[link]?x=1',
    );
  });

  it.each([
    'took 1766802955000 to 1766802957123',
    'request 082b3c4d-1234-4567-89ab-0123456789ab',
    'at npm:hono@4.6.1/dist/hono.js:12:34',
    'import of @supabase/supabase-js@2.49.1 failed',
    '2026-12-27T02:35:55.000Z R 1,250,000.00',
    'policy 0123-4567',
    '"undefined" is not valid JSON',
    'Expected double-quoted property name in JSON at position 23 (line 2 column 1)',
  ])('leaves alone what is not a person: %s', (line) => {
    expect(hidePersonalDetails(line)).toBe(line);
  });

  it('is quick on a long line that looks like nothing but an address', () => {
    const started = performance.now();
    hidePersonalDetails('a'.repeat(36_000));
    hidePersonalDetails('1'.repeat(36_000));
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
