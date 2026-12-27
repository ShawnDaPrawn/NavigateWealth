// @vitest-environment node
/**
 * What is sent to OpenAI is not kept there.
 *
 * WHY THIS EXISTS. GUIDELINES §24.2 says that the model provider does not store
 * our conversations. OpenAI keeps a request unless it says `store: false`. In
 * December 2026 that was missing from six kinds of request, client documents
 * among them: the shared helper left it to each caller, and most callers had
 * not thought of it. Nothing looks wrong when it is missing, so this test does.
 *
 * It reads every server file that names one of the two addresses with that
 * switch. Listening to a recording, drawing a picture and making an embedding
 * have no such switch.
 *
 * WHEN THIS FAILS, send the request through `callResponses` in
 * `ai-model-config.ts`, which says it for you, or put `store: false` in the
 * request. An earlier answer cannot be pointed at (`previous_response_id`),
 * because it is not there: send the conversation again.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repoRoot = resolve(__dirname, '../..');

const ADDRESS = /api\.openai\.com\/v1\/(?:responses|chat\/completions)\b/g;
const NOT_KEPT = /\bstore\s*[:=]\s*false\b/g;
/** Words after which the provider has to remember something of ours. */
const LEANS_ON_KEPT = /\bprevious_response_id\b|\bstore\s*[:=]\s*true\b/;

/** The code without its comments, which may name what the code must not do. */
const codeOf = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

function problemOf(text: string): string | null {
  const code = codeOf(text);
  const requests = code.match(ADDRESS)?.length ?? 0;
  if (requests === 0) return null;
  if (LEANS_ON_KEPT.test(code)) return 'asks the provider to remember an earlier request';
  const notKept = code.match(NOT_KEPT)?.length ?? 0;
  return notKept < requests ? `names ${requests} address(es), says store: false ${notKept}x` : null;
}

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src/supabase'], {
  cwd: repoRoot,
  encoding: 'utf8',
})
  .split('\n')
  .filter((file) => /\.tsx?$/.test(file) && !file.includes('/__tests__/'))
  .filter((file) => existsSync(join(repoRoot, file)));

describe('requests to OpenAI', () => {
  it('say that they are not to be kept', () => {
    const read = files.map((file) => ({ file, text: readFileSync(join(repoRoot, file), 'utf8') }));
    // Guards the search itself: it found nothing at all if the addresses moved.
    expect(read.filter(({ text }) => codeOf(text).match(ADDRESS)).length).toBeGreaterThan(3);

    const problems = read.flatMap(({ file, text }) => {
      const problem = problemOf(text);
      return problem ? [`${file}: ${problem}`] : [];
    });
    expect(problems).toEqual([]);
  });

  it.each([
    ['no word about it', "fetch('https://api.openai.com/v1/responses', { body })"],
    ['only a comment', "// store: false\nfetch('https://api.openai.com/v1/responses')"],
    [
      'one of two requests',
      "const a = { store: false }; f('https://api.openai.com/v1/responses'); f('https://api.openai.com/v1/chat/completions');",
    ],
    [
      'an earlier answer pointed at',
      "f('https://api.openai.com/v1/responses', { store: false, previous_response_id: id })",
    ],
  ])('are found out: %s', (_, text) => {
    expect(problemOf(text)).not.toBeNull();
  });

  it('are left alone when they say so, or have no such switch', () => {
    expect(problemOf("f('https://api.openai.com/v1/responses', { store: false })")).toBeNull();
    expect(problemOf("f('https://api.openai.com/v1/audio/transcriptions', form)")).toBeNull();
  });
});
