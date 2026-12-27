/** The request to OpenAI behind the publications writing tools. */
import { createModuleLogger } from './stderr-logger.ts';

const log = createModuleLogger('publications-ai');

export async function callOpenAI(
  systemPrompt: string,
  userPrompt: string,
  options: { temperature?: number; maxTokens?: number; json?: boolean } = {},
): Promise<{ text: string; tokensUsed: number }> {
  const apiKey = Deno.env.get('OPENAI_API_KEY');
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY is not configured');
  }

  const { temperature = 0.7, maxTokens = 2000, json = false } = options;

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature,
      max_tokens: maxTokens,
      store: false,
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    log.error('OpenAI API error', { status: response.status, body: errorBody });
    throw new Error(`OpenAI API error: ${response.status}`);
  }

  const data = await response.json();
  const text = data.choices?.[0]?.message?.content?.trim() || '';
  const tokensUsed = data.usage?.total_tokens || 0;

  return { text, tokensUsed };
}
