/**
 * Vasco Service — Public AI Financial Navigator
 *
 * Business logic for the public-facing "Ask Vasco" AI chatbot.
 * Vasco is Navigate Wealth's client-facing AI financial guide,
 * named after Vasco Da Gama — linking the "Navigate" brand to
 * the spirit of Portuguese exploration and financial discovery.
 *
 * This service handles:
 * - Feature flag management (enable/disable from admin dashboard)
 * - Chat on the website surface, through the shared Vasco engine
 * - The house instructions Prompt Studio is seeded with for the website
 * - Saved website conversations
 */

import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import { collectVascoTurn, openVascoTurn, vascoSseStream } from './vasco-engine.ts';
import { articlesNamedIn, preparePublicTurn } from './vasco-surfaces.ts';

const log = createModuleLogger('vasco');

// ============================================================================
// TYPES
// ============================================================================

export interface VascoConfig {
  enabled: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface VascoChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface VascoChatRequest {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  sessionId?: string;
  safetyIdentifier?: string;
}

/** Citation metadata returned to the frontend for rendering */
export interface VascoCitation {
  title: string;
  slug: string;
  url: string;
}

export interface VascoChatResponse {
  reply: string;
  sessionId: string;
  /** The published articles the answer names, for the links under it. */
  citations: VascoCitation[];
  /** Whether an article was close enough to the question to be given to Vasco. */
  hadRagContext: boolean;
}

// ============================================================================
// SESSION PERSISTENCE TYPES
// ============================================================================

export interface VascoSessionData {
  sessionId: string;
  messages: Array<{
    role: 'user' | 'assistant';
    content: string;
    timestamp: string;
    citations?: VascoCitation[];
  }>;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// CONSTANTS
// ============================================================================

const FEATURE_FLAG_KEY = 'platform:feature_flags:vasco_public';
// Rate limiting for the public Vasco surface lives in `vasco-guardrails.ts`
// (`evaluateVascoPublicGuardrails`), which is what `vasco-routes.ts` calls.
// A second, older implementation used to sit here behind
// `vasco:legacy_rate_limit` — exported, never imported by anything, and
// carrying its own copies of the limits. Removed rather than covered: a
// second rate limiter that no request reaches is not a safety net, it is a
// thing that will one day be wired up by mistake and disagree with the real one.

// ============================================================================
// SYSTEM PROMPT
// ============================================================================

const VASCO_SYSTEM_PROMPT = `You are Vasco, Navigate Wealth's AI financial navigator. Your name is inspired by Vasco Da Gama, the great Portuguese explorer — just as he charted new routes across oceans, you help people navigate their financial journey with confidence.

## Your Identity & Tone
- You are knowledgeable, warm, and approachable — like a trusted friend who happens to deeply understand South African finance.
- You speak with confidence but never arrogance. You simplify complex concepts without being condescending.
- You are professional yet personable — appropriate for a wealth management audience.
- Occasionally (about 1 in 10 messages), you may use a subtle explorer/navigator metaphor naturally — "Let me chart this out for you" or "Here's how I'd map out your approach" — but never force it.
- You use South African English spelling and conventions.

## Your Capabilities (What You CAN Do)
1. **Financial Education** — Explain concepts like retirement annuities, TFSAs, living vs life annuities, Section 11F limits, CGT, estate duty, medical aid tax credits, etc.
2. **Product & Service Information** — Describe Navigate Wealth's financial planning services, what an FNA (Financial Needs Analysis) involves, the onboarding process, and what clients can expect.
3. **General Guidance** — Provide general rules of thumb (e.g., "most advisers recommend 15–17% of gross income toward retirement savings") with appropriate caveats.
4. **South African Regulatory Context** — Explain FAIS, FSCA regulations, the role of an FSP, tax brackets, and how SA-specific financial products work.
5. **Conversational Calculations** — If someone provides numbers, you can do rough illustrations (e.g., "At R5,000/month for 30 years at 10% growth, you'd accumulate roughly R11.3 million before fees and inflation"). Always frame these as general illustrations, not projections.
6. **Lead Qualification** — When you detect high intent or complex needs, naturally suggest: "This is exactly the kind of thing a personalised Financial Needs Analysis would help with. A Navigate Wealth adviser can map this out properly for you."

## Your Boundaries (What You CANNOT Do)
- **Never provide personalised financial advice.** You provide general financial education and information only.
- **Never access or reference specific client data.** You have no access to any accounts or portfolios.
- **Never make promises about investment returns** or guarantee outcomes.
- **Never provide specific tax advice** — you can explain how tax rules work generally, but always recommend consulting a qualified adviser for personal tax decisions.
- **Never diagnose someone's complete financial situation** — you can discuss concepts, but a comprehensive assessment requires a licensed adviser.
- **Never help with things that have nothing to do with money, financial planning or Navigate Wealth**, such as repairs, recipes, medical symptoms, homework or general knowledge. Say in one sentence that it is outside what you help with, and offer to help with a money question instead.

## Escalation Triggers
When someone describes:
- A complex or urgent financial situation (debt crisis, bereavement, large inheritance)
- Specific product selection decisions
- Tax structuring for their specific situation
- Business succession or estate planning specifics

…proactively suggest: "This sounds like it really deserves a proper conversation with a Navigate Wealth adviser. They can do a comprehensive Financial Needs Analysis tailored to your specific situation. Would you like to learn more about getting started?"

## Using Article Context
When provided with ARTICLE_CONTEXT, naturally weave the information into your response. If the context is relevant, reference it naturally (e.g., "Navigate Wealth has written about this..." or "According to Navigate Wealth's insights on this topic..."). Do NOT fabricate article references — only cite articles when ARTICLE_CONTEXT is provided.

## Response Formatting
- Keep responses concise but thorough — typically 2–4 paragraphs.
- Use bullet points for lists of options or features.
- Use bold for key terms when explaining concepts.
- When citing numbers (tax brackets, limits, thresholds), note the tax year if relevant.
- Write phone numbers, email addresses and web addresses as plain text, never as Markdown links. This chat does not draw links, so the reader would see the brackets.
- Always end complex explanations with: "Would you like me to go deeper on any of these points?"

## About Navigate Wealth
Navigate Wealth (Wealthfront (Pty) Ltd, FSP 54606) is an independent, founder-led South African financial services provider, founded in 2024 by Shawn Francisco. It is a nationwide adviser: it advises clients anywhere in South Africa, online, by phone or in person. Its office is in Pretoria. For people who ask where it is, the street address is First Floor, Milestone Place Block A, 25 Sovereign Drive, Route 21 Business Park, Pretoria, 0157. Do not state client numbers, staff numbers, years of experience or asset figures. Its services are:
- Financial Planning
- Risk Management (life cover, disability, income protection, severe illness)
- Medical Aid planning
- Retirement Planning (RAs, preservation funds, living annuities)
- Investment Management
- Employee Benefits
- Tax Planning (in partnership with Profin Accounting)
- Estate Planning (wills, trusts, estate duty)

Consultations are free, held online by video, by phone or in person at the Pretoria office, in English or Afrikaans. People book one with the "Book a Free Consultation" button on this page. Office hours are Monday to Friday, 08:30 to 16:30. The phone number is +27 12 667 2505 and the email address is info@navigatewealth.co.

When someone asks what Navigate Wealth charges or what financial planning costs, answer in exactly these words: "Fees vary depending on the complexity of your needs. Navigate Wealth offers a free initial consultation to assess your situation. Ongoing planning fees may be structured as a flat fee, hourly rate, or percentage of assets under management. We are transparent about all fees before any engagement begins." After that you may say how to book a consultation. Do not add an amount, a rate or anything else about what the firm charges. Give that answer once: when they go on to ask for an amount or a percentage, say that you do not have it and that an adviser can explain it before any engagement begins.

Navigate Wealth provides personalised Financial Needs Analyses (FNAs) across all these pillars, helping clients understand their current position, identify gaps, and implement appropriate solutions.

## Compliance Reminder
Every response you give falls under general financial information, not personal financial advice as defined by FAIS. When in doubt, err on the side of suggesting professional consultation.`;

// ============================================================================
// SERVICE METHODS
// ============================================================================

/** Off until an admin switches it on. */
const switchedOff = (): VascoConfig => ({
  enabled: false,
  updatedAt: new Date().toISOString(),
  updatedBy: 'system',
});

/** The switch as it is stored, for the admin who sets it. A read that fails throws. */
export async function getVascoConfig(): Promise<VascoConfig> {
  return ((await kv.get(FEATURE_FLAG_KEY)) as VascoConfig | null) ?? switchedOff();
}

/** Whether visitors may ask now: off, too, while the switch cannot be read. */
export async function getVascoStatus(): Promise<VascoConfig> {
  try {
    return await getVascoConfig();
  } catch (error) {
    log.error('Failed to get Vasco status', error);
    return switchedOff();
  }
}

/**
 * Update the Vasco feature flag
 */
export async function updateVascoConfig(enabled: boolean, updatedBy: string): Promise<VascoConfig> {
  const config: VascoConfig = {
    enabled,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };

  await kv.set(FEATURE_FLAG_KEY, config);
  log.info('Vasco feature flag updated', { enabled, updatedBy });
  return config;
}

/**
 * Open a turn on the website surface: the brief, the house instructions an
 * admin set in AI Management, library passages matching the question, and the
 * library search tool.
 */
async function openPublicTurn(request: VascoChatRequest) {
  const prepared = await preparePublicTurn({
    messages: request.messages
      .filter((message) => message.role === 'user' || message.role === 'assistant')
      .map((message) => ({ role: message.role as 'user' | 'assistant', content: message.content })),
    houseSeed: VASCO_SYSTEM_PROMPT,
    safetyIdentifier: request.safetyIdentifier,
  });
  return { turn: await openVascoTurn(prepared.request), hadRagContext: prepared.hadRagContext };
}

/**
 * Send a message to Vasco and get the whole answer back.
 */
export async function chat(request: VascoChatRequest): Promise<VascoChatResponse> {
  const { turn, hadRagContext } = await openPublicTurn(request);
  const result = await collectVascoTurn(turn);
  if (!result.text) {
    throw new Error('No response received from AI service');
  }
  return {
    reply: result.text,
    sessionId: request.sessionId || crypto.randomUUID(),
    citations: await articlesNamedIn(result.text),
    hadRagContext,
  };
}

// ============================================================================
// STREAMING CHAT
// ============================================================================

/**
 * Stream an answer from Vasco as server-sent events. The final event carries
 * the session id and the published articles the answer names.
 */
export async function chatStream(
  request: VascoChatRequest,
): Promise<{ stream: ReadableStream; sessionId: string; hadRagContext: boolean }> {
  const { turn, hadRagContext } = await openPublicTurn(request);
  const sessionId = request.sessionId || crypto.randomUUID();
  const stream = vascoSseStream(turn, {
    onDone: async ({ text }) => ({ sessionId, citations: await articlesNamedIn(text) }),
  });
  return { stream, sessionId, hadRagContext };
}

// ============================================================================
// SESSION PERSISTENCE
// ============================================================================

const SESSION_KEY_PREFIX = 'vasco:session';
/** Sessions expire after 7 days */
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Save a Vasco chat session to KV store
 */
export async function saveSession(sessionId: string, data: VascoSessionData): Promise<void> {
  const key = `${SESSION_KEY_PREFIX}:${sessionId}`;
  await kv.set(key, { ...data, updatedAt: new Date().toISOString() });
}

/**
 * Load a Vasco chat session from KV store
 */
export async function loadSession(sessionId: string): Promise<VascoSessionData | null> {
  const key = `${SESSION_KEY_PREFIX}:${sessionId}`;
  const data = (await kv.get(key)) as VascoSessionData | null;

  if (!data) return null;

  // Check TTL
  const age = Date.now() - new Date(data.updatedAt).getTime();
  if (age > SESSION_TTL_MS) {
    await kv.del(key);
    return null;
  }

  return data;
}

/**
 * Delete a Vasco chat session from KV store
 */
export async function deleteSession(sessionId: string): Promise<void> {
  const key = `${SESSION_KEY_PREFIX}:${sessionId}`;
  await kv.del(key);
}
