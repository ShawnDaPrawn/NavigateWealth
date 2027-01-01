/**
 * Social-media AI text generation: platform limits, the prompts, the request to
 * OpenAI, and the generation history. One slice of social-media-ai-service.ts.
 */
import * as kv from '../kv_store.tsx';
import { createModuleLogger } from '../stderr-logger.ts';
import {
  AiCallError,
  callResponses,
  parseJsonResponse,
  resolvePreferredModel,
} from '../ai-model-config.ts';
import { APIError } from '../error.middleware.ts';
import { getOpenAIKey } from './social-media-ai-shared.ts';
import { getErrMsg } from '../shared-logger-utils.ts';

const log = createModuleLogger('social-media-ai');

/** Platform character limits */
const PLATFORM_CHAR_LIMITS: Record<string, number> = {
  linkedin: 3000,
  instagram: 2200,
  facebook: 63206,
  x: 280,
  twitter: 280,
};

/** Platform display names */
const PLATFORM_NAMES: Record<string, string> = {
  linkedin: 'LinkedIn',
  instagram: 'Instagram',
  facebook: 'Facebook',
  x: 'X (Twitter)',
  twitter: 'X (Twitter)',
};

// ---------------------------------------------------------------------------
// Brand Identity Constants (Navigate Wealth defaults)
// ---------------------------------------------------------------------------

/**
 * Navigate Wealth default brand identity.
 * Used as the base for all image prompts.
 * When the brand colour palette is stored in KV (brand:colours:palette),
 * those colours augment these defaults at generation time.
 */

export type SocialAIPlatform = 'linkedin' | 'instagram' | 'facebook' | 'x';

export type ContentTone =
  'professional' | 'conversational' | 'authoritative' | 'friendly' | 'educational';

export type ContentGoal =
  'engagement' | 'awareness' | 'education' | 'promotion' | 'thought_leadership';

export interface GeneratePostTextInput {
  /** Target platforms for content generation */
  platforms: SocialAIPlatform[];
  /** Topic or subject for the post */
  topic: string;
  /** Desired tone of the content */
  tone: ContentTone;
  /** Content goal */
  goal: ContentGoal;
  /** Optional article body to repurpose into social posts */
  articleContent?: string;
  /** Optional article title for context */
  articleTitle?: string;
  /** Key points to include */
  keyPoints?: string[];
  /** Whether to include hashtags */
  includeHashtags: boolean;
  /** Whether to include a call-to-action */
  includeCTA: boolean;
  /** Custom instructions */
  additionalInstructions?: string;
}

export interface GeneratedPlatformPost {
  platform: SocialAIPlatform;
  content: string;
  hashtags: string[];
  characterCount: number;
  characterLimit: number;
  withinLimit: boolean;
  callToAction?: string;
}

export interface GeneratePostTextResult {
  posts: GeneratedPlatformPost[];
  tokensUsed: number;
  generationId: string;
}

export interface AIGenerationRecord {
  id: string;
  input: GeneratePostTextInput;
  result: GeneratePostTextResult;
  createdBy: string;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Image Generation Types
// ---------------------------------------------------------------------------

function buildSystemPrompt(): string {
  return `You are the social media content strategist for Navigate Wealth, a South African financial advisory practice. Your role is to create engaging, platform-specific social media posts.

CORE IDENTITY:
- Navigate Wealth is a forward-thinking, highly competent financial advisory firm
- Content must reinforce the importance of independent professional advice
- All content is aimed at South African audiences

LOCALISATION:
- Use South African English spelling (e.g., "optimise" not "optimize")
- Reference South African financial concepts where relevant (RA, TFSA, Reg 28, JSE)
- Use ZAR (R) for currency references
- Reference South African economic context

COMPLIANCE (NON-NEGOTIABLE):
- Never guarantee investment returns or make specific performance promises
- Comply with FAIS Act, FICA, POPIA
- Always recommend professional advice for individual circumstances
- No misleading claims about financial products

TONE GUIDELINES:
- Professional: Authoritative, data-driven, suitable for industry peers
- Conversational: Approachable, relatable, uses everyday language
- Authoritative: Expert positioning, thought leadership, confident
- Friendly: Warm, inclusive, community-building
- Educational: Informative, explanatory, value-adding

OUTPUT:
- "content" is the finished post, ready to publish, without hashtags. If a call to action is asked for, it is the last sentence of "content".
- "callToAction" repeats that sentence, or is null.
- "hashtags" are single words without the # sign; an empty list if none are asked for.
- Plain text only: no markdown.`;
}

function buildUserPrompt(input: GeneratePostTextInput): string {
  const platformList = input.platforms
    .map((p) => `${PLATFORM_NAMES[p]} (max ${PLATFORM_CHAR_LIMITS[p]} chars)`)
    .join(', ');

  let prompt = `Generate social media posts for the following platforms: ${platformList}

Topic: ${input.topic}
Tone: ${input.tone}
Goal: ${input.goal}
Include hashtags: ${input.includeHashtags ? 'Yes (3-5 relevant hashtags per platform)' : 'No'}
Include CTA: ${input.includeCTA ? 'Yes' : 'No'}`;

  if (input.keyPoints && input.keyPoints.length > 0) {
    prompt += `\n\nKey points to cover:\n${input.keyPoints.map((p) => `- ${p}`).join('\n')}`;
  }

  if (input.articleContent) {
    prompt += `\n\nRepurpose this article content into social posts:\n`;
    if (input.articleTitle) {
      prompt += `Title: ${input.articleTitle}\n`;
    }
    // Truncate article content to avoid excessive token usage
    const truncated = input.articleContent.slice(0, 3000);
    prompt += `Content: ${truncated}${input.articleContent.length > 3000 ? '...[truncated]' : ''}`;
  }

  if (input.additionalInstructions) {
    prompt += `\n\nAdditional instructions: ${input.additionalInstructions}`;
  }

  prompt += `\n\nGenerate one post per platform. The character limit counts the post and its hashtags together; stay well inside it.`;

  return prompt;
}

// ---------------------------------------------------------------------------
// OpenAI API Call
// ---------------------------------------------------------------------------

/** Best first; the first one the account serves writes the post. */
export const SOCIAL_TEXT_MODEL_PREFERENCES = [
  'gpt-6.2-sol',
  'gpt-6.1-sol',
  'gpt-6-sol',
  'gpt-5.6-sol',
  'gpt-5.5',
] as const;

const postsSchema = (platforms: SocialAIPlatform[]) => ({
  name: 'social_posts',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['posts'],
    properties: {
      posts: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['platform', 'content', 'hashtags', 'callToAction'],
          properties: {
            platform: { type: 'string', enum: platforms },
            content: { type: 'string' },
            hashtags: { type: 'array', items: { type: 'string' } },
            callToAction: { type: ['string', 'null'] },
          },
        },
      },
    },
  },
});

interface WrittenPost {
  platform: string;
  content: string;
  hashtags?: string[];
  callToAction?: string | null;
}

/** Both APIs say what was used, in the same place. */
function tokensOf(raw: unknown): number {
  const total = (raw as { usage?: { total_tokens?: unknown } } | null)?.usage?.total_tokens;
  return typeof total === 'number' ? total : 0;
}

async function writePosts(
  input: GeneratePostTextInput,
): Promise<{ posts: WrittenPost[]; tokensUsed: number }> {
  if (!getOpenAIKey()) {
    throw new APIError('OPENAI_API_KEY is not configured', 503, 'AI_NOT_CONFIGURED');
  }

  let answer: Awaited<ReturnType<typeof callResponses>>;
  try {
    answer = await callResponses({
      model: await resolvePreferredModel(SOCIAL_TEXT_MODEL_PREFERENCES, 'OPENAI_SOCIAL_MODEL'),
      messages: [
        { role: 'system', content: buildSystemPrompt() },
        { role: 'user', content: buildUserPrompt(input) },
      ],
      jsonSchema: postsSchema(input.platforms),
      reasoningEffort: 'low',
      // A reasoning model's thinking counts towards this as well as the posts.
      maxOutputTokens: 6000,
    });
  } catch (error) {
    log.error('Writing the posts failed', error, {
      model: error instanceof AiCallError ? error.model : undefined,
    });
    if (/rate limit/i.test(getErrMsg(error))) {
      throw new APIError(
        'OpenAI is busy: the rate limit was reached. Wait a minute and try again.',
        429,
        'AI_RATE_LIMIT',
      );
    }
    throw new APIError(
      'OpenAI could not write the post just now. Please try again.',
      502,
      'AI_FAILED',
    );
  }

  let parsed: { posts?: unknown };
  try {
    parsed = parseJsonResponse<{ posts?: unknown }>(answer.text);
  } catch (error) {
    log.error('The answer was not JSON', error, { model: answer.model });
    throw new APIError('The answer could not be read. Please try again.', 502, 'AI_UNREADABLE');
  }
  if (!Array.isArray(parsed?.posts) || parsed.posts.length === 0) {
    throw new APIError('The answer held no posts. Please try again.', 502, 'AI_NO_POSTS');
  }
  return { posts: parsed.posts as WrittenPost[], tokensUsed: tokensOf(answer.raw) };
}

/** One written post, measured against its platform's limit. */
function measured(post: WrittenPost): GeneratedPlatformPost {
  const platform = post.platform as SocialAIPlatform;
  const characterLimit = PLATFORM_CHAR_LIMITS[platform] || 3000;
  const content = post.content || '';
  const hashtags = (post.hashtags || []).map((h) => h.replace(/^#/, ''));
  const tagText = hashtags.length > 0 ? '\n\n' + hashtags.map((h) => `#${h}`).join(' ') : '';
  const characterCount = content.length + tagText.length;
  return {
    platform,
    content,
    hashtags,
    characterCount,
    characterLimit,
    withinLimit: characterCount <= characterLimit,
    callToAction: post.callToAction || undefined,
  };
}

/** One post for each platform asked for, in that order, and nothing else. */
const onePerPlatform = (platforms: SocialAIPlatform[], posts: GeneratedPlatformPost[]) =>
  platforms.flatMap((platform) => posts.find((post) => post.platform === platform) ?? []);

// ---------------------------------------------------------------------------
// Service Functions
// ---------------------------------------------------------------------------

/**
 * Generate social media post text for specified platforms.
 */
export async function generatePostText(
  input: GeneratePostTextInput,
  userId: string,
): Promise<GeneratePostTextResult> {
  log.info('Generating social media post text', {
    platforms: input.platforms,
    topic: input.topic.slice(0, 50),
    tone: input.tone,
    goal: input.goal,
  });

  const written = await writePosts(input);
  let tokensUsed = written.tokensUsed;
  let posts = onePerPlatform(input.platforms, written.posts.map(measured));

  if (posts.length === 0) {
    throw new APIError('The answer held no posts. Please try again.', 502, 'AI_NO_POSTS');
  }

  // A post over its limit cannot be published, so it is asked for once more,
  // shorter. If that fails the long one stands, marked as over the limit.
  const overlong = posts.filter((post) => !post.withinLimit);
  if (overlong.length > 0) {
    try {
      const again = await writePosts({
        ...input,
        platforms: overlong.map((post) => post.platform),
        additionalInstructions: [
          input.additionalInstructions,
          'An earlier version was too long. Write clearly shorter posts:',
          ...overlong.map(
            (post) =>
              `${PLATFORM_NAMES[post.platform]}: at most ${Math.floor(post.characterLimit * 0.85)} characters with its hashtags.`,
          ),
        ]
          .filter(Boolean)
          .join('\n'),
      });
      tokensUsed += again.tokensUsed;
      const shorter = again.posts.map(measured).filter((post) => post.withinLimit);
      posts = posts.map(
        (post) =>
          (post.withinLimit ? null : shorter.find((s) => s.platform === post.platform)) ?? post,
      );
    } catch (error) {
      log.warn('Shortening an overlong post failed', { reason: getErrMsg(error) });
    }
  }

  const generationId = crypto.randomUUID();

  const result: GeneratePostTextResult = {
    posts,
    tokensUsed,
    generationId,
  };

  // Persist generation record for history
  const record: AIGenerationRecord = {
    id: generationId,
    input,
    result,
    createdBy: userId,
    createdAt: new Date().toISOString(),
  };

  try {
    await kv.set(`social_ai_generation:${generationId}`, record);
    log.info('AI generation record saved', { generationId });
  } catch (kvErr: unknown) {
    // Non-critical — log but don't fail the request
    log.warn('Failed to save AI generation record', {
      generationId,
      error: getErrMsg(kvErr),
    });
  }

  log.success('Social media post text generated', {
    generationId,
    platformCount: posts.length,
    tokensUsed,
  });

  return result;
}

/**
 * Get AI generation history for the current admin.
 */
export async function getGenerationHistory(
  userId: string,
  limit = 20,
): Promise<AIGenerationRecord[]> {
  const allRecords = await kv.getByPrefix('social_ai_generation:');

  if (!allRecords || allRecords.length === 0) {
    return [];
  }

  // Filter by user, sort newest first, apply limit
  const userRecords = allRecords
    .filter((r: AIGenerationRecord) => r.createdBy === userId)
    .sort(
      (a: AIGenerationRecord, b: AIGenerationRecord) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )
    .slice(0, limit);

  return userRecords;
}

/**
 * Get a specific generation record by ID.
 */
export async function getGenerationById(generationId: string): Promise<AIGenerationRecord | null> {
  const record = await kv.get(`social_ai_generation:${generationId}`);
  return record || null;
}
