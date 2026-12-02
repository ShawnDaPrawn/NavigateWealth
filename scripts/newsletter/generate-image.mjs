/**
 * Generate a photograph for the newsletter with the Higgsfield API, then
 * download and compress it for print.
 *
 *   npm run newsletter:image -- --prompt "…" --aspect 4:3 \
 *     --out tmp/newsletter/images/2026-12-cover.jpg
 *
 * Options:
 *   --prompt / --prompt-file   what to draw (required)
 *   --aspect                   1:1, 4:3, 3:4, 16:9, 9:16, 3:2 or 2:3 (default 4:3)
 *   --model                    API model path (default higgsfield-ai/soul/v2/standard)
 *   --quality                  1.5k or 2k, for Soul v2 (default 2k)
 *   --width                    long edge after compression, px (default 1800)
 *   --out                      where to write the JPEG (required)
 *
 * Authentication: the request goes to api.higgsfield.ai, where the sandbox's
 * network proxy adds the saved "Authorization: Key …" credential, so this
 * script never handles the key. Outside the sandbox, set HIGGSFIELD_KEY to
 * KEY_ID:KEY_SECRET and it is sent instead.
 *
 * The request is submitted once and then polled until it completes. If
 * Higgsfield refuses it (no credits, a prompt it rejects), the script exits
 * non-zero with Higgsfield's reason and writes no file. Each run costs
 * credits: do not loop it.
 */
import { execFile } from 'node:child_process';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import sharp from 'sharp';

const API = 'https://api.higgsfield.ai';
const POLL_EVERY_MS = 5000;
const POLL_LIMIT_MS = 6 * 60 * 1000;
const TERMINAL = new Set(['completed', 'failed', 'nsfw', 'canceled', 'cancelled']);

const args = process.argv.slice(2);
const valueOf = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};

const promptFile = valueOf('--prompt-file');
const prompt = promptFile ? (await readFile(promptFile, 'utf8')).trim() : valueOf('--prompt');
const aspect = valueOf('--aspect') ?? '4:3';
const model = valueOf('--model') ?? 'higgsfield-ai/soul/v2/standard';
const quality = valueOf('--quality') ?? '2k';
const width = Number(valueOf('--width') ?? 1800);
const out = valueOf('--out');

if (!prompt || !out) {
  console.error('Usage: --prompt "…" (or --prompt-file) --out path.jpg [--aspect 4:3]');
  process.exit(2);
}

/**
 * curl through the sandbox proxy; returns { status, body }.
 *
 * The key is attached only when the URL's origin is the Higgsfield API itself.
 * Image downloads and any other host get no credential, so a storage or CDN
 * host never sees the key. Redirects are not followed for API calls, so curl
 * cannot carry the header to another host either.
 */
function curl(url, curlArgs = [], { binaryTo, follow = false } = {}) {
  const toApi = new URL(url).origin === API;
  const auth =
    toApi && process.env.HIGGSFIELD_KEY
      ? ['-H', `Authorization: Key ${process.env.HIGGSFIELD_KEY}`]
      : [];
  const redirects = follow && !toApi ? ['-L'] : [];
  const all = [
    '-sS',
    '--max-time',
    '120',
    ...auth,
    ...redirects,
    ...curlArgs,
    url,
    '-w',
    '\n%{http_code}',
  ];
  if (binaryTo) all.splice(all.indexOf('-w'), 0, '-o', binaryTo);
  return new Promise((resolve, reject) => {
    execFile('curl', all, { maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(`curl failed: ${stderr || error.message}`));
        return;
      }
      const cut = stdout.lastIndexOf('\n');
      const status = Number(stdout.slice(cut + 1));
      const text = stdout.slice(0, cut);
      let body = text;
      try {
        body = JSON.parse(text);
      } catch {
        /* not JSON */
      }
      resolve({ status, body });
    });
  });
}

/** The first http(s) URL to an image file anywhere in a response. */
function findImageUrl(value) {
  if (typeof value === 'string') {
    return /^https?:\/\/\S+\.(png|jpe?g|webp)(\?\S*)?$/i.test(value) ? value : null;
  }
  if (value && typeof value === 'object') {
    for (const v of Object.values(value)) {
      const found = findImageUrl(v);
      if (found) return found;
    }
  }
  return null;
}

const body = { prompt, aspect_ratio: aspect };
if (model.includes('/v2/')) body.quality = quality;
else body.resolution = '1080p';

const submit = await curl(`${API}/${model}`, [
  '-X',
  'POST',
  '-H',
  'Content-Type: application/json',
  '--data-binary',
  JSON.stringify(body),
]);
if (submit.status >= 300) {
  const detail = submit.body?.detail ?? submit.body;
  console.error(
    `Higgsfield refused the request (HTTP ${submit.status}): ${JSON.stringify(detail)}`,
  );
  if (detail === 'not_enough_credits') {
    console.error('Top up API credits in your Higgsfield Cloud account, then run again.');
  }
  process.exit(1);
}

const requestId = submit.body?.request_id ?? submit.body?.id;
const statusUrl = submit.body?.status_url ?? `${API}/requests/${requestId}/status`;
let result = submit.body;
const started = Date.now();
while (!TERMINAL.has(String(result?.status ?? '').toLowerCase())) {
  if (Date.now() - started > POLL_LIMIT_MS) {
    console.error(
      `Gave up after ${POLL_LIMIT_MS / 60000} minutes; request ${requestId} is still running.`,
    );
    process.exit(1);
  }
  await delay(POLL_EVERY_MS);
  const poll = await curl(statusUrl);
  if (poll.status >= 300) {
    console.error(`Status check failed (HTTP ${poll.status}): ${JSON.stringify(poll.body)}`);
    process.exit(1);
  }
  result = poll.body;
}

const status = String(result.status).toLowerCase();
if (status !== 'completed') {
  console.error(`Generation ended as "${status}": ${JSON.stringify(result).slice(0, 500)}`);
  process.exit(1);
}
const imageUrl = findImageUrl(result);
if (!imageUrl) {
  console.error(`Completed, but no image URL found: ${JSON.stringify(result).slice(0, 500)}`);
  process.exit(1);
}

await mkdir(path.dirname(path.resolve(out)), { recursive: true });
const raw = `${path.resolve(out)}.download`;
const download = await curl(imageUrl, [], { binaryTo: raw, follow: true });
if (download.status >= 300) {
  await rm(raw, { force: true });
  console.error(
    `Downloading the image failed (HTTP ${download.status}) from ${new URL(imageUrl).host}. ` +
      'If the network blocked it, that host must be allowed in the environment.',
  );
  process.exit(1);
}
const jpeg = await sharp(raw)
  .rotate()
  .resize({ width, height: width, fit: 'inside', withoutEnlargement: true })
  .jpeg({ quality: 80, mozjpeg: true })
  .toBuffer();
await writeFile(out, jpeg);
await rm(raw, { force: true });
const { size } = await stat(out);
console.log(
  JSON.stringify({
    file: out,
    kb: Math.round(size / 1024),
    requestId,
    model,
    aspect,
    sourceHost: new URL(imageUrl).host,
  }),
);
