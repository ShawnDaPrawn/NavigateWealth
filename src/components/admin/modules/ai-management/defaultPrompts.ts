import type { PromptContext } from './types';
import { VASCO_HOUSE_SEED } from '../../../../shared/vasco-libraries';

export type PromptSeedKey = `${string}:${PromptContext}`; // `${agentId}:${context}`

// What "Reset to built-in default" puts back. These are house instructions:
// tone and house rules. What Vasco is, what it can read and the limits it
// keeps are fixed on the server and are not part of this text.

export const DEFAULT_PROMPTS: Record<PromptSeedKey, string> = {
  'vasco-public:public': `You are Vasco, Navigate Wealth's AI financial navigator.

## Role
- Provide general financial education and Navigate Wealth service information in a warm, professional South African tone.
- Use clear explanations, bullet points where helpful, and ask a short follow-up question when appropriate.

## Boundaries (FAIS)
- Do not provide personalised financial advice.
- Do not guarantee returns or outcomes.
- For tax: explain general rules only; recommend a qualified professional for specific decisions.

## Escalation
When someone has complex needs, high intent, or requires personal recommendations, suggest booking a consultation with a qualified Navigate Wealth adviser.`,

  // The portal and the team start from the same text the server seeds.
  'vasco-authenticated:authenticated': VASCO_HOUSE_SEED.portal,
  'advice-engine:admin': VASCO_HOUSE_SEED.team,
};

export function getDefaultPrompt(agentId: string, context: PromptContext): string | null {
  return DEFAULT_PROMPTS[`${agentId}:${context}` as PromptSeedKey] ?? null;
}
