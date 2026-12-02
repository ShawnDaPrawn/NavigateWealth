/**
 * Generate a photograph for the newsletter, then compress it for print.
 *
 *   npm run newsletter:image -- --prompt "…" --aspect 4:3 \
 *     --out tmp/newsletter/images/2026-12-cover.jpg
 *
 * Two providers:
 *   higgsfield  Higgsfield's API (Soul v2 by default). Submit, poll, download.
 *   openai      OpenAI's Images API (gpt-image-2 by default). Returns the image
 *               directly, so no separate download host is involved.
 *   auto        (default) Higgsfield first; if it refuses or fails for any
 *               reason (for example not_enough_credits), OpenAI.
 *
 * Options:
 *   --prompt / --prompt-file   what to draw (required)
 *   --aspect                   1:1, 4:3, 3:4, 16:9, 9:16, 3:2 or 2:3 (default 4:3)
 *   --provider                 higgsfield, openai or auto (default auto)
 *   --higgsfield-model         Higgsfield API model path (default higgsfield-ai/soul/v2/standard)
 *   --openai-model             OpenAI image model (default gpt-image-2)
 *   --width                    long edge after compression, px (default 1800)
 *   --out                      where to write the JPEG (required)
 *
 * Authentication. In the cloud sandbox both keys are network secrets: the
 * proxy adds "Authorization: Key …" to api.higgsfield.ai and "Authorization:
 * Bearer …" to api.openai.com, so this script never handles a key. Outside the
 * sandbox, HIGGSFIELD_KEY (KEY_ID:KEY_SECRET) and OPENAI_API_KEY are used
 * instead, each sent only to its own API origin, never to a download host.
 *
 * Each generation costs credits or money. The script makes one attempt per
 * provider and exits non-zero, writing no file, if every provider fails.
 */
import { execFile } from 'node:child_process';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import sharp from 'sharp';

const HIGGSFIELD_API = 'https://api.higgsfield.ai';
const OPENAI_API = 'https://api.openai.com';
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
const provider = valueOf('--provider') ?? 'auto';
const higgsfieldModel = valueOf('--higgsfield-model') ?? 'higgsfield-ai/soul/v2/standard';
const openaiModel = valueOf('--openai-model') ?? 'gpt-image-2';
const width = Number(valueOf('--width') ?? 1800);
const out = valueOf('--out');

if (!prompt || !out || !['higgsfield', 'openai', 'auto'].includes(provider)) {
  console.error(
    'Usage: --prompt "…" (or --prompt-file) --out path.jpg [--aspect 4:3] [--provider auto|higgsfield|openai]',
  );
  process.exit(2);
}

/** Each key, and the only origin it may be sent to. */
const ENV_KEYS = {
  [HIGGSFIELD_API]: process.env.HIGGSFIELD_KEY ? `Key ${process.env.HIGGSFIELD_KEY}` : null,
  [OPENAI_API]: process.env.OPENAI_API_KEY ? `Bearer ${process.env.OPENAI_API_KEY}` : null,
};

/**
 * curl through the sandbox proxy; returns { status, body }.
 *
 * A key from the environment is attached only when the URL's origin is the
 * API it belongs to. Downloads and any other host get no credential, and
 * redirects are followed only for downloads, so curl cannot carry a key to
 * another host.
 */
function curl(url, curlArgs = [], { binaryTo, follow = false } = {}) {
  const origin = new URL(url).origin;
  const key = ENV_KEYS[origin];
  const auth = key ? ['-H', `Authorization: ${key}`] : [];
  const redirects = follow && !(origin in ENV_KEYS) ? ['-L'] : [];
  const all = ['-sS', '--max-time', '180', ...auth, ...redirects, ...curlArgs, url];
  if (binaryTo) all.push('-o', binaryTo);
  all.push('-w', '\n%{http_code}');
  return new Promise((resolve, reject) => {
    execFile('curl', all, { maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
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

const postJson = (url, payload) =>
  curl(url, [
    '-X',
    'POST',
    '-H',
    'Content-Type: application/json',
    '--data-binary',
    JSON.stringify(payload),
  ]);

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

async function download(url) {
  const raw = `${path.resolve(out)}.download`;
  await mkdir(path.dirname(raw), { recursive: true });
  const result = await curl(url, [], { binaryTo: raw, follow: true });
  if (result.status >= 300) {
    await rm(raw, { force: true });
    throw new Error(
      `downloading the image failed (HTTP ${result.status}) from ${new URL(url).host}; ` +
        'if the network blocked it, that host must be allowed in the environment',
    );
  }
  const bytes = await readFile(raw);
  await rm(raw, { force: true });
  return bytes;
}

/** Higgsfield: submit, poll until completed, download. Returns image bytes. */
async function viaHiggsfield() {
  const body = { prompt, aspect_ratio: aspect };
  if (higgsfieldModel.includes('/v2/')) body.quality = '2k';
  else body.resolution = '1080p';

  const submit = await postJson(`${HIGGSFIELD_API}/${higgsfieldModel}`, body);
  if (submit.status >= 300) {
    const detail = submit.body?.detail ?? submit.body;
    const hint = detail === 'not_enough_credits' ? ' (top up API credits in Higgsfield Cloud)' : '';
    throw new Error(`refused (HTTP ${submit.status}): ${JSON.stringify(detail)}${hint}`);
  }
  const requestId = submit.body?.request_id ?? submit.body?.id;
  const statusUrl = submit.body?.status_url ?? `${HIGGSFIELD_API}/requests/${requestId}/status`;
  let result = submit.body;
  const started = Date.now();
  while (!TERMINAL.has(String(result?.status ?? '').toLowerCase())) {
    if (Date.now() - started > POLL_LIMIT_MS) {
      throw new Error(`request ${requestId} still running after ${POLL_LIMIT_MS / 60000} minutes`);
    }
    await delay(POLL_EVERY_MS);
    const poll = await curl(statusUrl);
    if (poll.status >= 300) {
      throw new Error(`status check failed (HTTP ${poll.status}): ${JSON.stringify(poll.body)}`);
    }
    result = poll.body;
  }
  const status = String(result.status).toLowerCase();
  if (status !== 'completed') {
    throw new Error(`generation ended as "${status}"`);
  }
  const imageUrl = findImageUrl(result);
  if (!imageUrl) throw new Error('completed, but no image URL in the response');
  return { bytes: await download(imageUrl), model: higgsfieldModel, id: requestId };
}

/** OpenAI size for an aspect ratio: GPT Image takes square, landscape or portrait. */
function openaiSize() {
  const [w, h] = aspect.split(':').map(Number);
  if (!w || !h || w === h) return '1024x1024';
  return w > h ? '1536x1024' : '1024x1536';
}

/** OpenAI Images API. Returns image bytes. */
async function viaOpenAI() {
  const result = await postJson(`${OPENAI_API}/v1/images/generations`, {
    model: openaiModel,
    prompt,
    size: openaiSize(),
    quality: 'high',
    n: 1,
  });
  if (result.status >= 300) {
    const message = result.body?.error?.message ?? JSON.stringify(result.body).slice(0, 300);
    throw new Error(`refused (HTTP ${result.status}): ${message}`);
  }
  const item = result.body?.data?.[0];
  const id = result.body?.created;
  if (item?.b64_json)
    return { bytes: Buffer.from(item.b64_json, 'base64'), model: openaiModel, id };
  if (item?.url) return { bytes: await download(item.url), model: openaiModel, id };
  throw new Error('no image in the response');
}

const order = provider === 'auto' ? ['higgsfield', 'openai'] : [provider];
const attempts = [];
let made = null;
for (const name of order) {
  try {
    const result = name === 'higgsfield' ? await viaHiggsfield() : await viaOpenAI();
    made = { provider: name, ...result };
    break;
  } catch (error) {
    attempts.push(`${name}: ${error.message}`);
    console.error(`${name} did not produce an image: ${error.message}`);
  }
}
if (!made) {
  console.error('No provider produced an image; nothing was written.');
  process.exit(1);
}

await mkdir(path.dirname(path.resolve(out)), { recursive: true });
const jpeg = await sharp(made.bytes)
  .rotate()
  .resize({ width, height: width, fit: 'inside', withoutEnlargement: true })
  .jpeg({ quality: 80, mozjpeg: true })
  .toBuffer();
await writeFile(out, jpeg);
const { size } = await stat(out);
console.log(
  JSON.stringify({
    file: out,
    kb: Math.round(size / 1024),
    provider: made.provider,
    model: made.model,
    id: made.id,
    aspect,
    fellBackFrom: attempts.length ? attempts : undefined,
  }),
);
