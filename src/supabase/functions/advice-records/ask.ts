/**
 * The one place this function calls a model.
 *
 * ChatGPT writes by default: with `store: false` OpenAI keeps nothing of a
 * request (GUIDELINES §24.2), and of the models measured on 1 January 2027
 * with a made-up replacement record the first one below wrote the best text
 * in about twenty seconds, with every figure right and nothing invented.
 * `ADVICE_RECORDS_MODEL` sets another one without a deploy. A name that
 * starts with `claude-` goes to Claude.
 *
 * Either way the answer is held to the same JSON schema and lands in the same
 * record, and one writer draws every record. The provider cannot change what
 * the document looks like.
 *
 * @module advice-records/ask
 */
import {
  callResponses,
  parseJsonResponse,
  resolvePreferredModel,
} from '../server/ai-model-config.ts';

/** A ranking, checked against what the account serves, and not a claim that they exist. */
export const MODEL_PREFERENCES: readonly string[] = [
  'gpt-6.3-astra',
  'gpt-6.2-sol',
  'gpt-6.1-sol',
  'gpt-6-sol',
  'gpt-5.6-sol',
  'gpt-5.5',
  'gpt-5-mini',
];

/** Room for a long comparison and what the model thinks before it writes. */
const MAX_OUTPUT_TOKENS = 12_000;

export interface Question {
  /** Which part this is, for the log. */
  purpose: string;
  system: string;
  user: string;
  schema: Record<string, unknown>;
  /** In milliseconds. */
  within: number;
}

export type Ask = (question: Question) => Promise<{ value: unknown; model: string }>;

export const ask: Ask = async ({ purpose, system, user, schema, within }) => {
  const model = await resolvePreferredModel(MODEL_PREFERENCES, 'ADVICE_RECORDS_MODEL');
  if (/^claude-/i.test(model)) {
    // Loaded only when it is used: the SDK is most of what it weighs.
    const { createAskClaude } = await import('../wills/claude.ts');
    const askClaude = createAskClaude({
      ...{ model, effort: 'low', logTag: '[ADVICE-RECORDS]', finishBy: Date.now() + within },
    });
    return { value: await askClaude({ purpose, system, user, schema, read: (v) => v }), model };
  }
  const answer = await callResponses({
    model,
    fallbackModel: await resolvePreferredModel(
      MODEL_PREFERENCES.filter((name) => name !== model),
      'ADVICE_RECORDS_FALLBACK_MODEL',
    ),
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    reasoningEffort: 'low',
    jsonSchema: { name: purpose.replace(/[^a-z0-9_-]/gi, '_').slice(0, 60), schema, strict: true },
    signal: AbortSignal.timeout(within),
  });
  return { value: parseJsonResponse(answer.text), model: answer.model };
};
