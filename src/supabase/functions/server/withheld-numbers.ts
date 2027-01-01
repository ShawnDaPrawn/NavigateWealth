/**
 * A model never gets an identity, tax or bank account number (GUIDELINES §24.2).
 *
 * Elsewhere such a number is simply left out. The will a chat drafts has to name the
 * client by it, and the heirs too, so here the model gets a mark in place of each number
 * and writes the mark into its answer. The number goes back in before the answer is kept
 * or shown.
 */
import { callResponses } from './ai-model-config.ts';
import { isNumberField, replaceNumbers } from './agent-text.ts';

/** Goes to the model beside a text with marks in it. */
const ABOUT_MARKS = `Identity, tax and bank account numbers are withheld from you. A mark such as [NW-NUMBER-1] stands in the place of each. Where the number belongs in your answer, write its mark exactly as it stands: the platform puts the number back.`;

/** A line of a profile, "SA ID / Passport: AB12345", where the number can have any shape. */
const FIELD = /^(.*): (\S+)$/gm;

/** A mark as the model may hand it back: its brackets kept, escaped or left out, in any case. */
const MARK = /\\?\[?NW-NUMBER-(\d+)\\?\]?/gi;

/** For one request: the same number has the same mark in everything that is sent. */
export function withheldNumbers() {
  const numbers: string[] = [];
  const mark = (number: string) => {
    if (!numbers.includes(number)) numbers.push(number);
    return `[NW-NUMBER-${numbers.indexOf(number) + 1}]`;
  };
  return {
    hide: (text: string) =>
      replaceNumbers(
        text.replace(FIELD, (line, name: string, value: string) =>
          isNumberField(name, value) ? `${name}: ${mark(value)}` : line,
        ),
        mark,
      ),
    /** What the model is told about the marks, once everything else is hidden. */
    explain: (instructions: string) =>
      numbers.length > 0 ? `${instructions}\n\n${ABOUT_MARKS}` : instructions,
    putBack: (answer: string) =>
      answer.replace(MARK, (found, place: string) => numbers[Number(place) - 1] ?? found),
  };
}

interface Message {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** The next turn of a conversation. Its first message is the profile it starts from. */
export async function askWithoutNumbers(messages: Message[], maxOutputTokens: number) {
  const numbers = withheldNumbers();
  const [profile, ...turns] = messages.map(({ role, content }) => ({
    role,
    content: numbers.hide(content),
  }));
  const { text, model } = await callResponses({
    messages: [{ ...profile, content: numbers.explain(profile.content) }, ...turns],
    maxOutputTokens,
  });
  return { text: numbers.putBack(text), model };
}
