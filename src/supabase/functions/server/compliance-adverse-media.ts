/**
 * Adverse media check: a web search for negative press or legal information
 * about one person, read and sorted by a model.
 *
 * Not a FICA duty in itself; the RMCP makes it part of enhanced due diligence.
 * The model only proposes. Every result that might matter waits for a person's
 * decision before the report can be finalised, and the page says so.
 *
 * PRIVACY: only the name, city and occupation leave the platform. The identity
 * number is never sent.
 *
 * When the search cannot run (no key, the provider refuses, nothing parseable
 * comes back) the outcome is `unavailable` with the reason. It never reports
 * "nothing found" for a search that did not happen.
 */

import type { AdverseMedia, MediaFinding } from '../../../shared/compliance/adverseMedia.ts';
import { getOpenAIKey, OPENAI_PRIMARY_MODEL, parseJsonResponse } from './ai-model-config.ts';
import { createModuleLogger } from './stderr-logger.ts';

const log = createModuleLogger('compliance-adverse-media');

export interface MediaSubject {
  name: string;
  city?: string;
  occupation?: string;
}

const INSTRUCTIONS = `You help a South African financial adviser check a person for adverse media as part of anti-money-laundering due diligence.
Search the web for news, court records and regulator notices about the person described. Look for fraud, corruption, money laundering, sanctions, tax offences, bribery, organised crime, regulatory action, debarment and insolvency. Look back ten years.
Be careful with namesakes: many people share a name. Say plainly when you cannot tell whether a result is about this person.
Reply with JSON only, in this shape:
{"findings":[{"title":"headline","source":"publisher","date":"YYYY-MM-DD or year","url":"https://...","summary":"two plain sentences: what it says and whether it is likely this person","view":"relevant|possibly|not_adverse"}]}
"relevant": adverse and very likely this person. "possibly": adverse but you cannot confirm it is this person. "not_adverse": about this person but not negative.
Return at most 8 findings. Return {"findings":[]} when you find nothing adverse. Never invent a source or a link.`;

function extractText(payload: unknown): string {
  const root = payload as { output_text?: unknown; output?: unknown };
  if (typeof root?.output_text === 'string') return root.output_text;
  const parts: string[] = [];
  for (const item of Array.isArray(root?.output) ? root.output : []) {
    const content = (item as { content?: unknown }).content;
    for (const block of Array.isArray(content) ? content : []) {
      const text = (block as { text?: unknown }).text;
      if (typeof text === 'string') parts.push(text);
    }
  }
  return parts.join('\n');
}

const unavailable = (error: string, by: string): AdverseMedia => ({
  status: 'unavailable',
  skipReason: '',
  ranAt: new Date().toISOString(),
  ranBy: by,
  findings: [],
  error,
});

export async function runAdverseMedia(subject: MediaSubject, by: string): Promise<AdverseMedia> {
  let apiKey: string;
  try {
    apiKey = getOpenAIKey();
  } catch {
    return unavailable('The AI service is not set up, so the search could not run.', by);
  }
  const described = [
    `Name: ${subject.name}`,
    subject.city ? `Lives in or near: ${subject.city}, South Africa` : 'Country: South Africa',
    subject.occupation ? `Occupation: ${subject.occupation}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  try {
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: OPENAI_PRIMARY_MODEL,
        store: false,
        tools: [{ type: 'web_search' }],
        input: [
          { role: 'system', content: INSTRUCTIONS },
          { role: 'user', content: described },
        ],
      }),
    });
    if (!res.ok) {
      log.warn('Adverse media search refused', { status: res.status });
      return unavailable(
        'The search service did not answer. Try again, or skip with a reason.',
        by,
      );
    }
    const parsed = parseJsonResponse<{ findings?: unknown }>(extractText(await res.json()));
    if (!parsed || !Array.isArray(parsed.findings)) {
      return unavailable('The search ran but its answer could not be read. Try again.', by);
    }
    const findings: MediaFinding[] = parsed.findings.slice(0, 8).map((raw) => {
      const f = (raw ?? {}) as Record<string, unknown>;
      const text = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 1000) : '');
      const url = text(f.url);
      const view = text(f.view);
      return {
        id: crypto.randomUUID(),
        title: text(f.title) || 'Untitled result',
        source: text(f.source),
        date: text(f.date),
        url: /^https:\/\//.test(url) ? url : '',
        summary: text(f.summary),
        aiView: view === 'relevant' || view === 'not_adverse' ? view : 'possibly',
        decision: '',
        decidedBy: '',
      };
    });
    return {
      status: 'done',
      skipReason: '',
      ranAt: new Date().toISOString(),
      ranBy: by,
      findings,
      error: '',
    };
  } catch (err) {
    log.warn('Adverse media search failed', {
      error: err instanceof Error ? err.message : String(err),
    });
    return unavailable('The search could not be completed. Try again, or skip with a reason.', by);
  }
}
