/**
 * The requests to OpenAI's Images API: draw a picture, or change one.
 *
 * Which model draws is asked of the account (GUIDELINES §24.1), never assumed:
 * the first of IMAGE_MODEL_PREFERENCES it serves. A model that turns out not to
 * be there hands over to the next one. OPENAI_SOCIAL_IMAGE_MODEL pins one.
 *
 * Every failure is an APIError in words the person can act on. A plain Error
 * reaches the browser as "internal server error", so a refused description used
 * to look like an outage.
 */
import { base64ToBytes } from '../base64.ts';
import { APIError, ValidationError } from '../error.middleware.ts';
import { createModuleLogger } from '../stderr-logger.ts';
import { getErrMsg } from '../shared-logger-utils.ts';
import { listAvailableModels } from '../ai-model-config.ts';
import { getOpenAIKey } from './social-media-ai-shared.ts';
import type { SocialImageSize } from '../../../../shared/social/imageFormats.ts';

const log = createModuleLogger('social-image-client');

/** Best first. Checked against the account on 2027-01-01. */
export const IMAGE_MODEL_PREFERENCES = [
  'gpt-image-2.6-sunburst',
  'gpt-image-2.5-sunburst',
  'gpt-image-2',
] as const;

/** Asked for when the account's list cannot be read: the one in use the longest. */
const SAFE_IMAGE_MODEL = 'gpt-image-2';

/** A high quality picture takes about 40 seconds; the function itself has 150. */
const TIMEOUT_MS = 110_000;

export type ImageQuality = 'standard' | 'hd';

export interface DrawnPicture {
  bytes: Uint8Array<ArrayBuffer>;
  contentType: 'image/jpeg';
  extension: 'jpg';
  model: string;
}

/** JPEG: about 200 KB where a PNG is 3 MB, and what every network takes. */
const OUTPUT = { output_format: 'jpeg', output_compression: 92 } as const;

async function imageModels(): Promise<string[]> {
  const pinned = Deno.env.get('OPENAI_SOCIAL_IMAGE_MODEL')?.trim();
  if (pinned) return [pinned];
  const served = await listAvailableModels();
  const usable = served ? IMAGE_MODEL_PREFERENCES.filter((id) => served.has(id)) : [];
  return usable.length > 0 ? usable : [SAFE_IMAGE_MODEL];
}

interface ProviderError {
  message?: string;
  code?: string | null;
}

const isMissingModel = (status: number, error: ProviderError) =>
  status === 404 || error.code === 'model_not_found' || error.code === 'invalid_model';

function failureFor(status: number, error: ProviderError): APIError {
  const message = error.message ?? '';
  if (status === 429) {
    return new APIError(
      error.code === 'insufficient_quota'
        ? 'The OpenAI account has no credit left. Add credit in the OpenAI dashboard, then try again.'
        : 'OpenAI is busy: the image rate limit was reached. Wait a minute and try again.',
      429,
      'IMAGE_RATE_LIMIT',
    );
  }
  if (status === 400 && /safety|policy|moderation/i.test(`${error.code ?? ''} ${message}`)) {
    return new APIError(
      'OpenAI’s safety system refused this description. Change the wording and try again.',
      422,
      'IMAGE_REFUSED',
    );
  }
  if (status === 401 || status === 403) {
    return new APIError(
      'OpenAI did not accept the API key. Ask an administrator to check OPENAI_API_KEY.',
      502,
      'IMAGE_KEY_REFUSED',
    );
  }
  return new APIError(
    'OpenAI could not draw the picture just now. Please try again.',
    502,
    'IMAGE_FAILED',
  );
}

async function request(
  path: 'generations' | 'edits',
  bodyFor: (model: string) => { body: BodyInit; contentType?: string },
): Promise<DrawnPicture> {
  const apiKey = getOpenAIKey();
  if (!apiKey) {
    throw new APIError('OPENAI_API_KEY is not configured', 503, 'AI_NOT_CONFIGURED');
  }

  const models = await imageModels();
  for (const [index, model] of models.entries()) {
    const { body, contentType } = bodyFor(model);
    let response: Response;
    try {
      response = await fetch(`https://api.openai.com/v1/images/${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          ...(contentType ? { 'Content-Type': contentType } : {}),
        },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      log.error('Image request did not complete', undefined, { model, reason: getErrMsg(error) });
      throw new APIError('OpenAI took too long to answer. Please try again.', 504, 'IMAGE_TIMEOUT');
    }

    if (!response.ok) {
      const parsed = (await response.json().catch(() => null)) as { error?: ProviderError } | null;
      const error = parsed?.error ?? {};
      log.error('Image request refused', undefined, {
        model,
        status: response.status,
        code: error.code,
        reason: error.message,
      });
      if (isMissingModel(response.status, error) && index < models.length - 1) continue;
      throw failureFor(response.status, error);
    }

    const answer = (await response.json()) as { data?: Array<{ b64_json?: string }> };
    const picture = answer.data?.[0]?.b64_json;
    if (!picture) {
      throw new APIError('OpenAI returned no image. Please try again.', 502, 'IMAGE_EMPTY');
    }
    return {
      bytes: base64ToBytes(picture),
      contentType: 'image/jpeg',
      extension: 'jpg',
      model,
    };
  }
  // Not reached: imageModels never answers with an empty list.
  throw new APIError('No image model is available.', 503, 'IMAGE_NO_MODEL');
}

const qualityFor = (quality: ImageQuality) => (quality === 'hd' ? 'high' : 'medium');

/** Have one picture drawn. */
export function drawImage(
  prompt: string,
  size: SocialImageSize,
  quality: ImageQuality = 'standard',
): Promise<DrawnPicture> {
  log.info('Asking for an image', { size, quality, promptLength: prompt.length });
  return request('generations', (model) => ({
    contentType: 'application/json',
    body: JSON.stringify({ model, prompt, n: 1, size, quality: qualityFor(quality), ...OUTPUT }),
  }));
}

/** Have one picture changed: the same scene, with what `change` says done to it. */
export function changeImage(
  picture: Blob,
  change: string,
  size: SocialImageSize,
  quality: ImageQuality = 'standard',
): Promise<DrawnPicture> {
  if (picture.size === 0) throw new ValidationError('The picture to change is empty.');
  log.info('Asking for a change to an image', { size, quality, promptLength: change.length });
  return request('edits', (model) => {
    // No Content-Type of our own: fetch writes the multipart boundary.
    const form = new FormData();
    form.append('model', model);
    form.append('image', picture, picture.type === 'image/png' ? 'picture.png' : 'picture.jpg');
    form.append('prompt', change);
    form.append('size', size);
    form.append('quality', qualityFor(quality));
    form.append('output_format', OUTPUT.output_format);
    form.append('output_compression', String(OUTPUT.output_compression));
    return { body: form };
  });
}
