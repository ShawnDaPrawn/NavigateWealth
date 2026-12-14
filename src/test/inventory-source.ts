import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

function git(...args: string[]) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
}

function paths(...args: string[]) {
  return git(...args)
    .split('\0')
    .filter(Boolean);
}

// On a PR this is the first parent of the tested merge, even after a rebase.
// A missing parent is an error, not a reason to compare HEAD with itself.
export function comparisonBase(
  event = process.env.GITHUB_EVENT_NAME,
  sha = process.env.QUALITY_BASE,
) {
  if (event === 'pull_request' || event === 'push' || event === 'workflow_dispatch') {
    return 'HEAD^1';
  }
  if (!sha) return 'HEAD';
  if (!/^[a-f0-9]{7,40}$/i.test(sha)) throw new Error('QUALITY_BASE must be a commit SHA');
  return git('merge-base', 'HEAD', sha).trim();
}

export function parseChanges(fields: string[]) {
  const touched = new Set<string>();
  const renamed = new Map<string, string>();
  for (let i = 0; i < fields.length;) {
    const status = fields[i++];
    const original = fields[i++];
    touched.add(original);
    if (status.startsWith('R') || status.startsWith('C')) {
      const current = fields[i++];
      touched.add(current);
      // Copies do not inherit an allowance. Only one destination can use it.
      if (status.startsWith('R')) renamed.set(current, original);
    }
  }
  return { touched, renamed };
}

export interface Snapshot {
  files: string[];
  read: (path: string) => string;
}

export function snapshots() {
  const base = git('rev-parse', '--verify', comparisonBase() + '^{commit}').trim();
  const head = git('rev-parse', 'HEAD').trim();
  const { touched, renamed } = parseChanges(
    paths(
      'diff',
      '--name-status',
      '--find-renames=50%',
      '-z',
      base,
      '--',
      'src',
      'quality/baselines',
    ),
  );
  const files = paths('ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', 'src');
  const current: Snapshot = {
    files: [...new Set(files)].filter((path) => existsSync(path)).sort(),
    read: (path) => readFileSync(path, 'utf8'),
  };
  const previous: Snapshot = {
    files: paths('ls-tree', '-r', '--name-only', '-z', base, '--', 'src').sort(),
    // Read changed blobs as data. Never import or execute code from an older tree.
    read: (path) => (touched.has(path) ? git('show', base + ':' + path) : current.read(path)),
  };
  return { base, head, previous, current, renamed };
}
