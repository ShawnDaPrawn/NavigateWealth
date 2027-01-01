/**
 * Amounts the assistant wrote that none of its sources has.
 *
 * A model is told never to guess a figure. This checks it: every amount and
 * percentage in its text is looked up in what it was given. One that is not
 * there may be right (a sum of two others) or made up, so the adviser is
 * asked to look at it. It never stops a record.
 */
import type { AdviceRecordContent, FigureToCheck, RecordOverview, TopicAdvice } from './record.ts';

/** "R1 480.50", "4,4 million", "1.42%", "R85k", "30". Spaces and commas part thousands. */
const NUMBER =
  /(?<![\w.,])(R ?)?(\d{1,3}(?:[ ,\u00a0]\d{3})+(?!\d)|\d+)(?:[.,](\d{1,2})(?!\d))?(?: ?(%|per cent|million|mil|m|k|thousand)(?![a-z]))?/gi;

const TIMES: Record<string, number> = { million: 1e6, mil: 1e6, m: 1e6, k: 1e3, thousand: 1e3 };
const YEAR = /^(?:19|20)\d\d$/;

interface Figure {
  written: string;
  value: number;
  /** An amount or a percentage, and not a year, an age or a number of children. */
  counts: boolean;
  /** Half of the last digit that was written: "R1.9 million" stands for 1,850,000 to 1,949,999. */
  within: number;
}

function figuresIn(text: string): Figure[] {
  return [...text.matchAll(NUMBER)].map(([written, rand, whole, cents, unit]) => {
    const times = TIMES[unit?.toLowerCase() ?? ''] ?? 1;
    const digits = whole.replace(/\D/g, '');
    const value = Number(`${digits}.${cents ?? 0}`) * times;
    const grouped = digits !== whole;
    return {
      written: written.trim(),
      value,
      counts: !!rand || !!unit || grouped || (value >= 1000 && !YEAR.test(whole)),
      within: times > 1 ? (times / 10 ** (cents?.length ?? 0)) * 0.5 : 0.005,
    };
  });
}

/** What is written in `text` and nowhere in `sources`, each figure once. */
export function unsupported(text: string, sources: string): string[] {
  const known = figuresIn(sources).map(({ value }) => value);
  const found = figuresIn(text).filter(
    ({ value, counts, within }) => counts && !known.some((one) => Math.abs(one - value) <= within),
  );
  return [...new Set(found.map(({ written }) => written))];
}

const everyText = (value: unknown): string =>
  typeof value === 'string'
    ? value
    : value && typeof value === 'object'
      ? Object.values(value).map(everyText).join('\n')
      : '';

/** The words of a topic that an adviser or the assistant wrote: not its contract. */
export const topicText = ({ contract: _contract, id: _id, ...written }: TopicAdvice) =>
  everyText(written);
export const overviewText = (overview: RecordOverview) => everyText(overview);

/** What is still to be checked: a figure that is no longer in the text has been dealt with. */
export function openChecks(content: AdviceRecordContent): FigureToCheck[] {
  const texts = new Map<string | null, string>([
    [null, overviewText(content.overview)],
    ...content.topics.map((topic): [string, string] => [topic.id, topicText(topic)]),
  ]);
  return content.toCheck.filter(({ topicId, figure }) => texts.get(topicId)?.includes(figure));
}
