/**
 * Social-media AI image generation: brand context, prompt building,
 * the image bucket + storage upload, and the image history. One slice of
 * social-media-ai-service.ts.
 */
import * as kv from '../kv_store.tsx';
import { APIError, NotFoundError, ValidationError } from '../error.middleware.ts';
import { createModuleLogger } from '../stderr-logger.ts';
import { getSupabase } from './social-media-ai-shared.ts';
import { changeImage, drawImage, type DrawnPicture } from './social-image-client.ts';
import {
  socialImageFormat,
  socialImageSize,
  type SocialImageFormatId,
} from '../../../../shared/social/imageFormats.ts';
import { getErrMsg } from '../shared-logger-utils.ts';

const log = createModuleLogger('social-media-ai');

export const AI_IMAGES_BUCKET = 'make-91ed8379-social-ai-images';

/**
 * The look of a Navigate Wealth picture. The same art direction as the website's
 * photographs (`src/assets/service-cards/README.md`), so a post and the page it
 * links to belong together. Violet is for the words set over a picture, never
 * for what is in it.
 */
const NW_BRAND_DEFAULTS = {
  visualIdentity: [
    'Navigate Wealth is an independent financial advisory practice that serves clients across South Africa.',
    'The pictures are calm, trustworthy, quietly optimistic and grown-up: one clear moment with few elements, so it reads at a glance on a phone.',
    'Light: soft, warm natural daylight from the side, gentle shadows, never flash.',
    'People: real South Africans of different ages and backgrounds in understated, smart-casual clothing, candid and unposed; nobody looks into the lens.',
    'Places: South African homes, workplaces, towns and landscapes that suit the subject. Vary them; do not fall back on Table Mountain or a city skyline.',
  ].join(' '),
  palette:
    'Warm cream, oatmeal, sand and stone neutrals with pale natural oak; deep navy blue (#313653) as the one accent colour; muted olive and eucalyptus greens from plants and landscape. No bright saturated colours, no gold, no neon.',
};

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ImageStyle =
  'photorealistic' | 'editorial' | 'abstract' | 'conceptual' | 'lifestyle' | 'data_visualisation';

export interface GenerateImageInput {
  /** Target platform(s) — determines the output dimensions */
  platform: SocialImageFormatId;
  /** Subject / scene description */
  subject: string;
  /** Visual style preference */
  style: ImageStyle;
  /** Optional topic context (used to enrich the prompt) */
  topic?: string;
  /** Optional additional style instructions */
  additionalInstructions?: string;
  /** Quality: standard or hd */
  quality?: 'standard' | 'hd';
  /** Keep the lower part calm, for words set over the picture afterwards */
  spaceForHeadline?: boolean;
  /** An earlier picture of the caller's to change, in place of a new one */
  changeOf?: { storagePath: string; instruction: string };
}

export interface GeneratedImage {
  /** Platform this image was sized for */
  platform: string;
  /** Supabase Storage signed URL (1-hour expiry) */
  signedUrl: string;
  /** Storage path (for later retrieval / deletion) */
  storagePath: string;
  /** Width and height it was drawn in */
  dimensions: string;
  /** The prompt it was drawn from (useful for iteration) */
  revisedPrompt: string;
  /** The model that drew it */
  model?: string;
}

export interface GenerateImageResult {
  images: GeneratedImage[];
  generationId: string;
}

export interface AIImageRecord {
  id: string;
  input: GenerateImageInput;
  result: GenerateImageResult;
  createdBy: string;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// System prompt (fallback when stored prompt is not available)
// ---------------------------------------------------------------------------

interface BrandContext {
  visualIdentity: string;
  colourDescription: string;
  voiceTone: string;
}

/**
 * Build a brand context object by merging KV-stored brand data with defaults.
 * Reads from brand:colours:palette and brand:guidelines:voice (non-blocking).
 */
async function resolveBrandContext(): Promise<BrandContext> {
  let colourDescription = NW_BRAND_DEFAULTS.palette;
  let voiceTone = 'Professional, trustworthy, forward-thinking.';

  try {
    const [palette, voice] = await Promise.all([
      kv.get('brand:colours:palette'),
      kv.get('brand:guidelines:voice'),
    ]);

    // Enrich colours from stored palette if available
    if (palette && typeof palette === 'object' && 'swatches' in palette) {
      const swatches = (
        palette as { swatches: Array<{ name: string; hex: string; group: string }> }
      ).swatches;
      if (swatches.length > 0) {
        const colourLines = swatches.map((s) => `${s.name} (${s.group}): ${s.hex}`);
        colourDescription = `Brand colours from corporate identity: ${colourLines.join(', ')}.`;
        log.info('Using stored brand colour palette for image generation', {
          colourCount: swatches.length,
        });
      }
    }

    // Enrich voice/tone if available
    if (voice && typeof voice === 'object') {
      const v = voice as { tone?: string; terminology?: string; notes?: string };
      const parts: string[] = [];
      if (v.tone) parts.push(`Tone: ${v.tone}`);
      if (v.terminology) parts.push(`Terminology: ${v.terminology}`);
      if (v.notes) parts.push(v.notes);
      if (parts.length > 0) {
        voiceTone = parts.join('. ');
      }
    }
  } catch (brandErr: unknown) {
    log.warn('Failed to load brand context from KV, using defaults', {
      error: getErrMsg(brandErr),
    });
  }

  return {
    visualIdentity: NW_BRAND_DEFAULTS.visualIdentity,
    colourDescription,
    voiceTone,
  };
}

// ---------------------------------------------------------------------------
// Prompt Builder
// ---------------------------------------------------------------------------

const IMAGE_STYLE_DIRECTIVES: Record<ImageStyle, string> = {
  photorealistic:
    'Photorealistic, high-resolution photograph. Natural lighting, shallow depth of field, editorial quality. Shot on a professional camera.',
  editorial:
    'High-end editorial photography style. Magazine-quality composition, dramatic but natural lighting, professional colour grading.',
  abstract:
    'Abstract geometric composition. Clean shapes, bold colour blocking, minimalist design. Modern graphic art style.',
  conceptual:
    'Conceptual illustration with metaphorical visual storytelling. Thoughtful composition, symbolic elements, sophisticated colour palette.',
  lifestyle:
    'Authentic lifestyle photography. Candid, warm, natural moments. Real people in real settings, aspirational but relatable.',
  data_visualisation:
    'Clean, modern data visualisation aesthetic. Abstract representation of charts, graphs, or financial growth patterns. Minimal, elegant, tech-forward.',
};

/**
 * Build the prompt with Navigate Wealth branding baked in.
 */
function buildImagePrompt(input: GenerateImageInput, brand: BrandContext): string {
  const styleDirective = IMAGE_STYLE_DIRECTIVES[input.style] || IMAGE_STYLE_DIRECTIVES.editorial;
  const format = socialImageFormat(input.platform);
  const platformContext = `This image is for a ${format.purpose} post (${format.shape}). Keep faces, hands and key objects well inside the frame.`;

  const parts: string[] = [
    // Core brand identity
    `BRAND CONTEXT: ${brand.visualIdentity}`,
    '',
    // Colour directive
    `COLOUR PALETTE: ${brand.colourDescription} The image should harmonise with these brand colours — use them as dominant tones, accents, or background elements where natural.`,
    '',
    // Style directive
    `VISUAL STYLE: ${styleDirective}`,
    '',
    // Platform context
    platformContext,
    '',
    // Subject
    `SUBJECT: ${input.subject}`,
  ];

  if (input.topic) {
    parts.push(
      `TOPIC CONTEXT: The post is about "${input.topic}" in the context of financial planning and wealth management.`,
    );
  }

  if (input.spaceForHeadline) {
    parts.push(
      'COMPOSITION: Place the main subject in the upper two thirds. Keep the lower third calm, uncluttered and even in tone: a headline is set there afterwards.',
    );
  }

  if (input.additionalInstructions) {
    parts.push(`ADDITIONAL REQUIREMENTS: ${input.additionalInstructions}`);
  }

  // Hard constraints
  parts.push(
    '',
    'CONSTRAINTS (NON-NEGOTIABLE):',
    '- Do NOT include any text, words, letters, numbers, logos, or watermarks in the image.',
    '- Do NOT render any UI elements, buttons, or interface components.',
    '- The image must be suitable for professional social media use by a financial advisory firm.',
    '- No clichéd financial imagery: no piggy banks, coins, banknotes, handshakes, lightbulbs, arrows or glowing graphs.',
    '- No real or recognisable person, brand or building. Any paper or screen is blurred or turned away.',
    '- Ensure the image feels premium, trustworthy, and South African in context.',
  );

  return parts.filter(Boolean).join('\n');
}

// ---------------------------------------------------------------------------
// Supabase Storage Helpers
// ---------------------------------------------------------------------------

/**
 * Ensure the AI images bucket exists (idempotent).
 */
export async function ensureImageBucket(): Promise<void> {
  const supabase = getSupabase();
  const { data: buckets } = await supabase.storage.listBuckets();
  const exists = buckets?.some((b: { name: string }) => b.name === AI_IMAGES_BUCKET);
  if (!exists) {
    const { error } = await supabase.storage.createBucket(AI_IMAGES_BUCKET, { public: false });
    if (error) {
      log.error('Failed to create AI images bucket', { error: error.message });
    } else {
      log.info('Created AI images bucket', { bucket: AI_IMAGES_BUCKET });
    }
  }
}

/** Keep a picture in the private bucket, and answer with a link to it. */
export async function uploadImageToStorage(
  picture: Omit<DrawnPicture, 'model'>,
  storagePath: string,
): Promise<{ storagePath: string; signedUrl: string }> {
  const supabase = getSupabase();

  // Upload to Supabase Storage
  const { error: uploadError } = await supabase.storage
    .from(AI_IMAGES_BUCKET)
    .upload(storagePath, picture.bytes, {
      contentType: picture.contentType,
      upsert: true,
    });

  if (uploadError) {
    log.error('Failed to upload AI image to storage', { error: uploadError.message, storagePath });
    throw new APIError(
      'The picture was drawn but could not be saved. Please try again.',
      502,
      'IMAGE_NOT_SAVED',
    );
  }

  // Create a signed URL (1 hour expiry)
  const { data: signedData, error: signedError } = await supabase.storage
    .from(AI_IMAGES_BUCKET)
    .createSignedUrl(storagePath, 3600);

  if (signedError || !signedData?.signedUrl) {
    log.error('Failed to create signed URL', { error: signedError?.message, storagePath });
    throw new APIError(
      'The picture was drawn but could not be opened. Please try again.',
      502,
      'IMAGE_NOT_SIGNED',
    );
  }

  return { storagePath, signedUrl: signedData.signedUrl };
}

/**
 * The branded prompt for an input, with the brand context resolved.
 * Exported so the social-assets image job can render straight into its own
 * (public) bucket while sharing the brand voice, colour and constraint rules.
 */
export async function buildBrandedImagePrompt(input: GenerateImageInput): Promise<string> {
  const brand = await resolveBrandContext();
  return buildImagePrompt(input, brand);
}

/** An earlier picture, read back to be changed. Only the person's own. */
async function readOwnPicture(storagePath: string, userId: string): Promise<Blob> {
  const missing = new NotFoundError('The picture to change was not found. Draw a new one.');
  if (!storagePath.startsWith(`${userId}/`) || storagePath.includes('..')) throw missing;
  const { data, error } = await getSupabase().storage.from(AI_IMAGES_BUCKET).download(storagePath);
  if (error || !data) {
    log.warn('Picture to change could not be read', { storagePath, reason: error?.message });
    throw missing;
  }
  return data;
}

const changePrompt = (instruction: string) =>
  [
    `Change only this: ${instruction}`,
    'Keep the rest of the picture, its people, light and composition as they are.',
    'No text, letters, numbers, logos, watermarks or currency.',
  ].join('\n');

// ---------------------------------------------------------------------------
// Public Image Generation Service Function
// ---------------------------------------------------------------------------

/**
 * Generate a branded social media image for a specific platform.
 * 1. Resolves brand context from KV store
 * 2. Builds a brand-aware prompt
 * 3. Has it drawn in the platform's dimensions
 * 4. Uploads result to Supabase Storage
 * 5. Returns signed URL + metadata
 */
export async function generateImage(
  input: GenerateImageInput,
  userId: string,
): Promise<GenerateImageResult> {
  log.info('Generating branded social media image', {
    platform: input.platform,
    style: input.style,
    subject: input.subject.slice(0, 80),
  });

  // Ensure storage bucket exists
  await ensureImageBucket();

  const size = socialImageSize(input.platform);
  const quality = input.quality || 'standard';
  let prompt: string;
  let picture: DrawnPicture;
  if (input.changeOf) {
    const earlier = await readOwnPicture(input.changeOf.storagePath, userId);
    prompt = changePrompt(input.changeOf.instruction);
    picture = await changeImage(earlier, prompt, size, quality);
  } else {
    prompt = await buildBrandedImagePrompt(input);
    picture = await drawImage(prompt, size, quality);
  }

  // Upload to Supabase Storage
  const generationId = crypto.randomUUID();
  const timestamp = Date.now();
  const storagePath = `${userId}/${generationId}_${input.platform}_${timestamp}.${picture.extension}`;

  const { storagePath: finalPath, signedUrl } = await uploadImageToStorage(picture, storagePath);

  const image: GeneratedImage = {
    platform: input.platform,
    signedUrl,
    storagePath: finalPath,
    dimensions: size,
    revisedPrompt: prompt,
    model: picture.model,
  };

  const result: GenerateImageResult = {
    images: [image],
    generationId,
  };

  // Persist image generation record
  const record: AIImageRecord = {
    id: generationId,
    input,
    result,
    createdBy: userId,
    createdAt: new Date().toISOString(),
  };

  try {
    await kv.set(`social_ai_image:${generationId}`, record);
    log.info('AI image record saved', { generationId });
  } catch (kvErr: unknown) {
    log.warn('Failed to save AI image record', {
      generationId,
      error: getErrMsg(kvErr),
    });
  }

  log.success('Branded social media image generated', {
    generationId,
    platform: input.platform,
    dimensions: size,
    quality,
  });

  return result;
}

/** A finished picture is under 1 MB; this only keeps out what is not one. */
const MAX_FINISHED_BYTES = 8 * 1024 * 1024;

/**
 * Keep a picture the person's browser set words over, so that a post can be
 * made with it. It goes where their drawn pictures are, and is not a generation.
 */
export async function keepFinishedImage(
  bytes: Uint8Array<ArrayBuffer>,
  platform: SocialImageFormatId,
  userId: string,
): Promise<{ storagePath: string; signedUrl: string }> {
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!isJpeg) throw new ValidationError('The picture must be a JPEG.');
  if (bytes.length > MAX_FINISHED_BYTES) throw new ValidationError('The picture is too large.');
  await ensureImageBucket();
  return uploadImageToStorage(
    { bytes, contentType: 'image/jpeg', extension: 'jpg' },
    `${userId}/${crypto.randomUUID()}_${platform}_finished.jpg`,
  );
}

/**
 * Refresh a signed URL for a previously generated image.
 */
export async function refreshImageUrl(storagePath: string): Promise<string | null> {
  const supabase = getSupabase();
  const { data, error } = await supabase.storage
    .from(AI_IMAGES_BUCKET)
    .createSignedUrl(storagePath, 3600);

  if (error || !data?.signedUrl) {
    log.error('Failed to refresh signed URL', { error: error?.message, storagePath });
    return null;
  }
  return data.signedUrl;
}

/** Links that work for an hour, by path. Empty when storage does not answer. */
export async function signImages(paths: string[]): Promise<Map<string, string>> {
  const fresh = new Map<string, string>();
  if (paths.length === 0) return fresh;
  const { data, error } = await getSupabase()
    .storage.from(AI_IMAGES_BUCKET)
    .createSignedUrls(paths, 3600);
  if (error || !data) {
    log.error('Could not renew the links of pictures', undefined, { reason: error?.message });
    return fresh;
  }
  for (const entry of data) {
    if (entry.path && entry.signedUrl) fresh.set(entry.path, entry.signedUrl);
  }
  return fresh;
}

/**
 * The person's own pictures, newest first, each with a link that works now.
 *
 * A link lasts an hour and the record keeps the one from the day it was drawn,
 * so without this every picture older than that showed as broken.
 */
export async function getImageHistory(userId: string, limit = 20): Promise<AIImageRecord[]> {
  const allRecords = await kv.getByPrefix('social_ai_image:');
  if (!allRecords || allRecords.length === 0) return [];

  const records = (allRecords as AIImageRecord[])
    .filter((r) => r.createdBy === userId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, limit);

  const paths = records.flatMap((r) => (r.result?.images ?? []).map((i) => i.storagePath));
  const fresh = await signImages(paths);
  return records.map((record) => ({
    ...record,
    result: {
      ...record.result,
      images: (record.result?.images ?? []).map((image) => ({
        ...image,
        signedUrl: fresh.get(image.storagePath) ?? image.signedUrl,
      })),
    },
  }));
}
