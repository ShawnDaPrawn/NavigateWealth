/**
 * The shapes a social picture is drawn in: one list for the server, which asks
 * OpenAI for the size, and for the browser, which shows it.
 *
 * Each size is the platform's own shape. OpenAI draws any size whose sides are
 * both divisible by 16 (checked live on 2027-01-01: 1200x627 is refused), so
 * these are the closest such sizes, and nothing has to be cropped afterwards.
 *
 * No imports, so the Vite app and the Edge Function (Deno) can both load it.
 */

export type SocialImageFormatId = 'linkedin' | 'instagram' | 'instagram_story' | 'facebook' | 'x';

export type SocialImageSize = `${number}x${number}`;

export interface SocialImageFormat {
  /** What the person choosing it reads. */
  label: string;
  /** What the picture is for, in the words the model is given. */
  purpose: string;
  /** The shape in words: "Portrait 4:5". */
  shape: string;
  width: number;
  height: number;
}

export const SOCIAL_IMAGE_FORMATS: Readonly<Record<SocialImageFormatId, SocialImageFormat>> = {
  linkedin: {
    label: 'LinkedIn',
    purpose: 'LinkedIn landscape',
    shape: 'Landscape 1.91:1',
    width: 1536,
    height: 800,
  },
  instagram: {
    label: 'Instagram post',
    purpose: 'Instagram portrait',
    shape: 'Portrait 4:5',
    width: 1088,
    height: 1360,
  },
  instagram_story: {
    label: 'Instagram story',
    purpose: 'Instagram story',
    shape: 'Full screen 9:16',
    width: 1008,
    height: 1792,
  },
  facebook: {
    label: 'Facebook',
    purpose: 'Facebook landscape',
    shape: 'Landscape 1.91:1',
    width: 1536,
    height: 800,
  },
  x: {
    label: 'X (Twitter)',
    purpose: 'X landscape',
    shape: 'Landscape 16:9',
    width: 1536,
    height: 864,
  },
};

/** The format for a platform; LinkedIn's for a name that is not in the list. */
export function socialImageFormat(platform: string): SocialImageFormat {
  return Object.hasOwn(SOCIAL_IMAGE_FORMATS, platform)
    ? SOCIAL_IMAGE_FORMATS[platform as SocialImageFormatId]
    : SOCIAL_IMAGE_FORMATS.linkedin;
}

/** "1536x800", the way OpenAI takes it. */
export function socialImageSize(platform: string): SocialImageSize {
  const { width, height } = socialImageFormat(platform);
  return `${width}x${height}`;
}
