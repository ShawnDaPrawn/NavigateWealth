/**
 * Run after a full Vitest coverage job. Global percentages can go up even
 * when a module loses all coverage or disappears from the report entirely.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { relative, sep } from 'node:path';

const [layer, summary] = process.argv.slice(2);
if (!['frontend', 'backend'].includes(layer) || !summary) {
  throw new Error('Expected frontend or backend followed by a Vitest JSON summary');
}
const report = JSON.parse(readFileSync(summary, 'utf8'));

// Mirror the two coverage source sets independently of the reported paths.
// A transform error can silently omit a file from a V8 report.
function inScope(path) {
  if (!/\.tsx?$/.test(path) || /\.(test|spec|d)\.tsx?$/.test(path)) return false;
  if (path.startsWith('src/supabase/functions/')) {
    return layer === 'backend' && !path.includes('/__tests__/');
  }
  return (
    layer === 'frontend' && !/^src\/(test|assets)\//.test(path) && !/\.stories\.tsx?$/.test(path)
  );
}

const missing = new Set(
  readdirSync('src', { recursive: true })
    .map((path) => 'src/' + path.split(sep).join('/'))
    .filter(inScope),
);
const uncovered = [];
let measured = 0;
for (const [file, metrics] of Object.entries(report)) {
  if (file === 'total') continue;
  const path = relative(process.cwd(), file).split(sep).join('/');
  if (!missing.delete(path)) continue;
  const { total, covered } = metrics.lines;
  if (!Number.isInteger(total) || !Number.isInteger(covered) || covered < 0 || covered > total) {
    throw new Error(`Invalid line coverage for ${path}`);
  }
  // Interfaces and other erased types have no executable lines.
  if (!total) continue;
  measured++;
  if (!covered) uncovered.push(path);
}

for (const path of [...missing].sort()) console.error('Missing from coverage:', path);
for (const path of uncovered.sort()) console.error('No lines covered:', path);
console.log(
  `${layer}: ${measured} executable files, ${uncovered.length} uncovered, ${missing.size} missing`,
);
if (!measured || missing.size || uncovered.length) process.exitCode = 1;
