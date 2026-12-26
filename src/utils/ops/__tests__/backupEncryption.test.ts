/**
 * The weekly backup never publishes client data.
 *
 * This repository is public, so an artifact and a run's log are too. These pin
 * the three ways the job could still give a client away: storing a file nobody
 * encrypted, encrypting to a key that is missing or wrong, and printing a name
 * in the log.
 *
 * `age` itself is a stand-in here, because CI's runner does not have it. The
 * job installs the real one on every run.
 */
import { afterAll, describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const ops = (name: string) => resolve(repoRoot, 'scripts/ops', name);
const workflow = readFileSync(resolve(repoRoot, '.github/workflows/weekly-backup.yml'), 'utf8');

const work = mkdtempSync(join(tmpdir(), 'nw-backup-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));

const PUBLIC_KEY = `age1pq1${'q'.repeat(1952)}`;
const CLIENT = 'Thandi Canary';

/** One step of the workflow, from its name to the next step. */
function step(name: string): string {
  const at = workflow.indexOf(`- name: ${name}\n`);
  expect(at, `step "${name}" is missing`).toBeGreaterThan(-1);
  const next = workflow.indexOf('\n      - name: ', at);
  return workflow.slice(at, next === -1 ? undefined : next);
}

function run(
  command: string,
  args: string[],
  env: Record<string, string> = {},
): { status: number | null; output: string } {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    cwd: work,
    timeout: 30_000,
    env: { PATH: process.env.PATH ?? '', HOME: work, ...env },
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

/** Runs the encryption script with a stand-in `age` that does `body`. */
function encrypt(name: string, body: string) {
  const dir = join(work, name);
  mkdirSync(join(dir, 'bin'), { recursive: true });
  writeFileSync(
    join(dir, 'bin/age'),
    `#!/usr/bin/env bash\n# --recipients-file K --output OUT IN\nout="$4"; in="$5"\n${body}\n`,
  );
  chmodSync(join(dir, 'bin/age'), 0o755);
  writeFileSync(join(dir, 'clients.dump'), CLIENT.repeat(20));
  const result = run(
    'bash',
    [ops('encrypt-backup.sh'), join(dir, 'encrypted'), join(dir, 'clients.dump')],
    {
      PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
      NW_BACKUP_PUBLIC_KEY: PUBLIC_KEY,
    },
  );
  const stored = existsSync(join(dir, 'encrypted')) ? readdirSync(join(dir, 'encrypted')) : [];
  return { ...result, stored };
}

const WRITE_ENCRYPTED = `{ echo 'age-encryption.org/v1'; tr 'A-Za-z' 'N-ZA-Mn-za-m' < "$in"; } > "$out"`;

describe('what the backup job stores', () => {
  it('stores the encrypted files, and names no other file in a step that stores one', () => {
    expect(step('Upload')).toMatch(/\n {10}path: encrypted\/\*\.age\n/);
    expect(step('Copy the backups off-site into locked object storage')).toContain(
      'files=(encrypted/*.age)',
    );
    for (const name of ['Upload', 'Copy the backups off-site into locked object storage']) {
      expect(step(name)).not.toMatch(/BACKUP_FILE|STORAGE_FILE|\.dump|\.tar/);
    }
    // No third step that stores something.
    expect(workflow.match(/uses: actions\/(upload-artifact|cache)/g)).toHaveLength(1);
    expect(workflow.match(/bash scripts\/ops\/upload-offsite\.sh/g)).toHaveLength(1);
  });

  it('tries the key before it reads any data, and reads none without one', () => {
    const tried = workflow.indexOf('- name: Try the key\n');
    for (const reads of ['Snapshot the source shape before the dump', 'Dump']) {
      expect(workflow.indexOf(`- name: ${reads}\n`)).toBeGreaterThan(tried);
    }
    expect(step('Check which backup legs are configured')).toMatch(
      /encrypt-backup\.sh --check-key \|\| \{\s+key=false\s+configured=false\s+storage=false/,
    );
    expect(step('Back up Supabase Storage objects')).toContain(
      "steps.key.outcome == 'success' }}\n",
    );
  });
});

describe('the encryption script', () => {
  it('stores a file once it is encrypted', () => {
    const result = encrypt('good', WRITE_ENCRYPTED);
    expect(result.output).not.toContain('::error::');
    expect(result.status).toBe(0);
    expect(result.stored).toEqual(['clients.dump.age']);
  });

  it.each([
    ['the tool fails half way', `${WRITE_ENCRYPTED}; exit 1`],
    ['the tool writes the file unencrypted', '{ cat "$in"; echo more; } > "$out"'],
    ['the encrypted file is cut short', `echo 'age-encryption.org/v1' > "$out"`],
  ])('stores nothing and fails when %s', (name, body) => {
    const result = encrypt(name.replaceAll(' ', '-'), body);
    expect(result.status).toBe(1);
    expect(result.output).toContain('::error::');
    expect(result.stored).toEqual([]);
  });

  it.each([
    ['missing', '', 'is not set'],
    ['a private key', `AGE-SECRET-KEY-PQ-1${'Q'.repeat(58)}`, 'holds a PRIVATE key'],
    ['the whole key file', `# public key: ${PUBLIC_KEY}\nAGE-SECRET-KEY-PQ-1QQQQ`, 'PRIVATE key'],
    ['an older kind of key', `age1${'q'.repeat(58)}`, 'not a whole age public key'],
    ['cut short', PUBLIC_KEY.slice(0, 1200), 'not a whole age public key'],
  ])('refuses a key that is %s, without printing it', (_name, key, reason) => {
    const { status, output } = run('bash', [ops('encrypt-backup.sh'), '--check-key'], {
      NW_BACKUP_PUBLIC_KEY: key,
    });
    expect(status).toBe(1);
    expect(output).toContain(reason);
    expect(output).not.toContain('QQQQ');
    expect(output).not.toContain('qqqq');
  });

  it('accepts a key with the line breaks a terminal adds', () => {
    const wrapped = (PUBLIC_KEY.match(/.{1,80}/g) ?? []).join('\r\n');
    const { status, output } = run('bash', [ops('encrypt-backup.sh'), '--check-key'], {
      NW_BACKUP_PUBLIC_KEY: `${wrapped}\n`,
    });
    expect(output).toBe('');
    expect(status).toBe(0);
  });
});

describe('the off-site upload', () => {
  it('refuses a file that is not encrypted before it calls the bucket', () => {
    const plain = join(work, 'plain.dump');
    writeFileSync(plain, CLIENT);
    const { status, output } = run('bash', [ops('upload-offsite.sh'), plain], {
      NW_BACKUP_S3_BUCKET: 'bucket',
    });
    expect(status).toBe(1);
    expect(output).toContain('is not encrypted');
    expect(output).not.toContain('Off-site target');
  });
});

describe('what the public log says', () => {
  /** Runs the Storage backup against a stub whose one object answers with `answer`. */
  function storageBackup(objectName: string, answer: string, outDir: string) {
    const { output } = run(process.execPath, [
      '--input-type=module',
      '-e',
      `
      import { createServer } from 'node:http';
      import * as backup from ${JSON.stringify(pathToFileURL(ops('backup-storage.mjs')).href)};
      const name = ${JSON.stringify(objectName)};
      const server = createServer((req, res) => {
        if (req.url === '/storage/v1/bucket') return res.end(JSON.stringify([{ id: 'docs' }]));
        if (req.method === 'POST')
          return res.end(JSON.stringify([{ name, id: '1', metadata: { size: 5 } }]));
        ${answer}
      });
      await new Promise((r) => server.listen(0, '127.0.0.1', r));
      try {
        await backup.backupStorage({
          baseUrl: 'http://127.0.0.1:' + server.address().port,
          serviceKey: 'stub',
          outDir: ${JSON.stringify(outDir)},
        });
        console.log('PASSED');
      } catch (error) {
        console.log(backup.printable(error));
      }
      server.close();
      `,
    ]);
    return output;
  }

  const file = `${CLIENT} ID.pdf`;

  it.each([
    [
      'the API refuses',
      file,
      `res.statusCode = 404; return res.end('no object ' + name);`,
      'answered 404',
    ],
    ['the download is cut short', file, `return res.end('he');`, 'downloaded 2 bytes'],
    ['the name would leave the folder', `../${file}`, `return res.end('hello');`, 'Refusing'],
    // Past the 255 bytes a file name may have, so the disk refuses it by name.
    [
      'the disk refuses the name',
      `${CLIENT}${'x'.repeat(300)}`,
      `return res.end('hello');`,
      'ENAMETOOLONG',
    ],
  ])('says which object failed, but not its name, when %s', (label, name, answer, reason) => {
    const output = storageBackup(name, answer, join(work, `storage-${label.replaceAll(' ', '-')}`));
    expect(output).toContain('docs: object 1 of 1');
    expect(output).toContain(reason);
    expect(output).not.toContain('Canary');
  });

  it('gives a share of the rows when a table came back short, not how many there are', () => {
    const csv = (rows: number) => {
      const path = join(work, `shape-${rows}.csv`);
      writeFileSync(path, `public.clients,${rows},2,3,t\n`);
      return path;
    };
    const { status, output } = run('python3', [
      ops('compare-restore.py'),
      csv(4000),
      csv(4000),
      csv(1000),
    ]);
    expect(status).toBe(1);
    expect(output).toContain('public.clients: fewer rows restored than the source held (25.00%)');
    expect(output).not.toMatch(/\b[14]000\b/);
  });

  it('prints none of the files that list tables or buckets', () => {
    expect(workflow).not.toMatch(/\bcat (source-before|source-after|restored)\.csv/);
    expect(workflow).not.toMatch(/\bcat storage-backup\/(buckets|manifest)\.csv/);
  });

  it('turns the scratch server log off before the first row is restored into it', () => {
    // GitHub prints a service container's log at the end of the job, and
    // Postgres writes the whole row there when one will not load.
    const restore = step('Restore into a scratch database and compare it to the source');
    const off = restore.indexOf("alter role postgres set log_min_messages = 'panic'");
    expect(off).toBeGreaterThan(-1);
    expect(restore.indexOf('pg_restore --no-owner')).toBeGreaterThan(off);
  });

  it('can reach the scratch database, which has no TLS', () => {
    // PGSSLMODE is set to `require` for the source and applies to both.
    const restore = step('Restore into a scratch database and compare it to the source');
    expect(restore).toContain('PGSSLMODE: require');
    expect(restore).toMatch(/SCRATCH: postgresql:\S+\?sslmode=disable\n/);
  });
});
