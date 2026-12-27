/**
 * What the policy extraction pipeline asks the model: downloads the PDF from
 * Supabase Storage, sends it, and reads the answer into the canonical
 * ExtractedPolicyData. `policy-extraction-service.ts` runs the pipeline.
 */
import { createClient } from './supabase-sdk.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { callResponses } from './ai-model-config.ts';
import { bytesToBase64 } from './base64.ts';
import type { ExtractedPolicyData } from './policy-extraction-types.ts';

const log = createModuleLogger('policy-extraction-openai');

const POLICY_DOC_BUCKET = 'make-91ed8379-policy-documents';

// ---------------------------------------------------------------------------
// Supabase + OpenAI helpers
// ---------------------------------------------------------------------------

const getSupabase = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

// ---------------------------------------------------------------------------
// PDF Text Extraction (via OpenAI file processing)
// ---------------------------------------------------------------------------

/**
 * Download a policy PDF from Supabase Storage and return it as a
 * base64-encoded string suitable for the OpenAI API.
 */
export async function downloadPdfAsBase64(storageKey: string): Promise<string> {
  const supabase = getSupabase();

  const { data, error } = await supabase.storage.from(POLICY_DOC_BUCKET).download(storageKey);

  if (error || !data) {
    throw new Error(`Failed to download policy document: ${error?.message || 'Unknown error'}`);
  }

  return bytesToBase64(new Uint8Array(await data.arrayBuffer()));
}

// ---------------------------------------------------------------------------
// OpenAI Extraction Call
// ---------------------------------------------------------------------------

/** Send the PDF to the model and read what the policy says out of its answer. */
export async function callOpenAIExtraction(
  pdfBase64: string,
  systemPrompt: string,
): Promise<{ data: ExtractedPolicyData; model: string }> {
  const ask = () =>
    callResponses({
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: [
            { type: 'file', filename: 'policy_document.pdf', dataBase64: pdfBase64 },
            {
              type: 'text',
              text: 'Extract all structured policy data from this document. Return ONLY valid JSON matching the schema described in your instructions.',
            },
          ],
        },
      ],
      maxOutputTokens: 8000,
      temperature: 0.1,
    });
  const read = ({ text, model }: { text: string; model: string }) => ({
    data: parseExtractionResponse(text),
    model,
  });

  try {
    const answer = await ask();
    try {
      return read(answer);
    } catch {
      // An answer that is not JSON is often one the next time.
      return read(await ask());
    }
  } catch (err) {
    throw new Error(`AI extraction failed: ${getErrMsg(err)}`, { cause: err });
  }
}

// ---------------------------------------------------------------------------
// Response Parsing
// ---------------------------------------------------------------------------

/**
 * Parse the raw AI response text into an ExtractedPolicyData object.
 * Handles potential markdown fences and malformed JSON gracefully.
 */
function parseExtractionResponse(rawText: string): ExtractedPolicyData {
  // Strip markdown fences if present
  let cleaned = rawText.trim();
  if (cleaned.startsWith('```json')) {
    cleaned = cleaned.slice(7);
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.slice(3);
  }
  if (cleaned.endsWith('```')) {
    cleaned = cleaned.slice(0, -3);
  }
  cleaned = cleaned.trim();

  try {
    const parsed = JSON.parse(cleaned);

    // Validate minimum structure
    if (typeof parsed !== 'object' || parsed === null) {
      throw new Error('Parsed result is not an object');
    }

    // Ensure benefits is an array
    if (!Array.isArray(parsed.benefits)) {
      parsed.benefits = [];
    }

    // Ensure overallConfidence exists
    if (typeof parsed.overallConfidence !== 'number') {
      // Calculate from available fields
      const confidences: number[] = [];
      for (const key of [
        'policyNumber',
        'providerName',
        'productName',
        'premiumAmount',
        'policyStartDate',
      ]) {
        if (parsed[key]?.confidence !== undefined) {
          confidences.push(parsed[key].confidence);
        }
      }
      for (const benefit of parsed.benefits) {
        if (benefit.canonicalType?.confidence !== undefined) {
          confidences.push(benefit.canonicalType.confidence);
        }
      }
      parsed.overallConfidence =
        confidences.length > 0
          ? confidences.reduce((a: number, b: number) => a + b, 0) / confidences.length
          : 0.5;
    }

    return parsed as ExtractedPolicyData;
  } catch (parseErr) {
    // The parser's own message quotes the answer, and so the client's document.
    const reason = parseErr instanceof SyntaxError ? 'not valid JSON' : getErrMsg(parseErr);
    log.error('Failed to parse extraction JSON:', { reason, characters: cleaned.length });
    throw new Error(`Failed to parse AI extraction response: ${reason}`, { cause: parseErr });
  }
}

// ---------------------------------------------------------------------------
// Provider Terminology Application
// ---------------------------------------------------------------------------

/**
 * Apply provider-specific terminology mappings to the extracted data.
 * If a provider has a stored terminology map, we use it to refine
 * the canonical benefit types.
 */
