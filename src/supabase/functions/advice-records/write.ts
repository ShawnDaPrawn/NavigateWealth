/**
 * The assistant writes a record: every topic at once, then the opening parts,
 * which need the advice. What comes back is put into the record by this file.
 *
 * WHAT IT MAY TOUCH. It fills in what is empty. Only when the adviser asks to
 * have a part written again does it replace the text of that part, and an
 * answer the adviser gave stays even then. What one request could not do is
 * named in `failed`; the rest is kept. The summary and the next steps follow
 * from the topics, so they are written again when a topic came or went.
 *
 * @module advice-records/write
 */
import {
  openChecks,
  overviewText,
  topicText,
  unsupported,
} from '../../../shared/advice-records/figures.ts';
import type {
  AdviceRecordContent,
  FigureToCheck,
  TopicAdvice,
} from '../../../shared/advice-records/record.ts';
import type { Ask } from './ask.ts';
import {
  openFacts,
  openQuestions,
  overviewQuestion,
  sourceWords,
  topicQuestion,
  type SourceText,
} from './prompts.ts';

/** The opening parts, where a topic's id would stand. */
export const OVERVIEW_PART = 'overview';
/** The opening parts too, but of their text only what follows from the topics is replaced. */
export const SUMMARY_PART = 'summary';

/** Together they stay under the 150 seconds Supabase gives a request. */
const TOPICS_WITHIN = 80_000;
const OVERVIEW_WITHIN = 45_000;

type Row = Record<string, unknown>;
const row = (value: unknown): Row =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {};
const rows = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** What a model writes when it should have left the text empty. */
const NOTHING =
  /^(?:unknown|none (?:given|stated|supplied)|not (?:known|stated|given|specified|supplied|provided|available|confirmed)|to be confirmed|tbc|[-–—.]*)\.?$/i;

/** One text, never longer than a save accepts (`schemas.ts`). */
const words = (value: unknown, longest = 2000): string => {
  const text = (typeof value === 'string' ? value : '')
    .replace(/\[(?:number|phone number|email) removed\]/g, '')
    // One kind of apostrophe in the whole document.
    .replace(/(?<=\p{L})'(?=\p{L}|\s)/gu, '’')
    .trim();
  return NOTHING.test(text) ? '' : text.slice(0, longest);
};
const points = (value: unknown, most = 20) =>
  rows(value)
    .map((item) => words(item))
    .filter(Boolean)
    .slice(0, most);

const blank = (value: string | undefined) => !value?.trim();

/** The stored text unless it is empty or is being written again and there is something new. */
const pick = (kept: string, fresh: string, again: boolean) =>
  blank(kept) || (again && fresh) ? fresh : kept;
const pickList = <T>(kept: T[], fresh: T[], again: boolean) =>
  kept.length === 0 || (again && fresh.length > 0) ? fresh : kept;

function topicWith(topic: TopicAdvice, asked: TopicAdvice, value: unknown, again: boolean) {
  const sent = row(value);
  const answers = { ...topic.answers };
  openQuestions(asked).forEach(({ id }, at) => {
    const answer = words(row(sent.answers)[`q${at}`], 4000);
    if (blank(answers[id]) && answer) answers[id] = answer;
  });
  // By name and not by place: the adviser may have taken a row out meanwhile.
  const compared = new Map(
    asked.comparison.map(({ feature }, at) => [feature, row(row(sent.comparison)[`f${at}`])]),
  );
  const priced = new Map(
    asked.costs.map(({ item }, at) => [item, words(row(sent.costs)[`c${at}`], 1000)]),
  );
  return {
    ...topic,
    answers,
    need: pick(topic.need, words(sent.need, 8000), again),
    recommendation: pick(topic.recommendation, words(sent.recommendation, 8000), again),
    terms: pickList(
      topic.terms,
      rows(sent.terms)
        .map((term) => ({ label: words(row(term).label, 300), value: words(row(term).value) }))
        .filter(({ label, value }) => label && value)
        .slice(0, 12),
      again,
    ),
    reasons: pickList(topic.reasons, points(sent.reasons), again),
    risks: pickList(topic.risks, points(sent.risks), again),
    options: pickList(
      topic.options,
      rows(sent.options)
        .map(row)
        .map(({ name, detail, cost, outcome }) => ({
          name: words(name, 300),
          detail: words(detail),
          cost: words(cost, 300),
          outcome: words(outcome),
        }))
        .filter(({ name }) => name)
        .slice(0, 12),
      again,
    ),
    comparison: topic.comparison.map((kept) => ({
      feature: kept.feature,
      current: pick(kept.current, words(compared.get(kept.feature)?.current), again),
      proposed: pick(kept.proposed, words(compared.get(kept.feature)?.proposed), again),
    })),
    costs: topic.costs.map(({ item, amount }) => ({
      item,
      amount: pick(amount, priced.get(item) ?? '', again),
    })),
  };
}

function overviewWith(
  content: AdviceRecordContent,
  asked: AdviceRecordContent,
  value: unknown,
  again: boolean,
  /** Whether the summary and the next steps are replaced, if the rest is not. */
  summaryAgain: boolean,
): AdviceRecordContent {
  const sent = row(value);
  const kept = content.overview;
  const facts = new Map(
    openFacts(asked).map(({ person, fact }, at) => [
      `${person} ${asked.people[person].facts[fact].label}`,
      words(row(sent.facts)[`p${at}`]),
    ]),
  );
  return {
    ...content,
    people: content.people.map((person, at) => ({
      ...person,
      facts: person.facts.map(({ label, value: known }) => ({
        label,
        value: pick(known, facts.get(`${at} ${label}`) ?? '', false),
      })),
    })),
    overview: {
      request: pick(kept.request, words(sent.request, 8000), again),
      summary: pick(kept.summary, words(sent.summary, 8000), summaryAgain),
      circumstances: pick(kept.circumstances, words(sent.circumstances, 8000), again),
      objectives: pickList(kept.objectives, points(sent.objectives), again),
      riskProfile: pick(kept.riskProfile, words(sent.risk_profile, 8000), again),
      limits: pick(kept.limits, words(sent.limits, 8000), again),
      nextSteps: pickList(kept.nextSteps, points(sent.next_steps), summaryAgain),
    },
  };
}

const topicDone = (topic: TopicAdvice) =>
  openQuestions(topic).length === 0 &&
  ![topic.need, topic.recommendation].some(blank) &&
  [topic.terms, topic.reasons, topic.risks, topic.options].every((all) => all.length > 0) &&
  topic.comparison.every((one) => !blank(one.current) && !blank(one.proposed)) &&
  topic.costs.every(({ amount }) => !blank(amount));

export interface Written {
  /**
   * Puts what was written into a record. It is a function, because the adviser
   * may have saved something while the assistant was writing.
   */
  into(content: AdviceRecordContent): AdviceRecordContent;
  /** The parts that could not be written: topic ids, `overview` or `summary`. */
  failed: string[];
  /** The models that answered. */
  models: string[];
}

export async function writeRecord(
  content: AdviceRecordContent,
  from: {
    files: readonly SourceText[];
    /** Topic ids, `overview` and `summary`; everything that is not complete when left out. */
    parts?: readonly string[];
    again: boolean;
    ask: Ask;
    onError: (part: string, error: unknown) => void;
  },
): Promise<Written> {
  const { files, again, ask } = from;
  const wanted = (part: string) => !from.parts || from.parts.includes(part);
  const failed: string[] = [];
  const models = new Set<string>();

  const asked = async (
    part: string,
    within: number,
    question: ReturnType<typeof topicQuestion>,
  ) => {
    try {
      const answer = await ask({ ...question, within });
      models.add(answer.model);
      return [{ part, value: answer.value }];
    } catch (error) {
      from.onError(part, error);
      failed.push(part);
      return [];
    }
  };

  const topics = content.topics.filter((topic) => wanted(topic.id) && (again || !topicDone(topic)));
  const answers = new Map(
    (
      await Promise.all(
        topics.map((topic) =>
          asked(topic.id, TOPICS_WITHIN, topicQuestion(content, topic, files, again)),
        ),
      )
    )
      .flat()
      .map(({ part, value }) => [part, value]),
  );
  const before = new Map(content.topics.map((topic) => [topic.id, topic]));
  const withTopics = (now: AdviceRecordContent): AdviceRecordContent => ({
    ...now,
    topics: now.topics.map((topic) => {
      const was = before.get(topic.id);
      return was && answers.has(topic.id)
        ? topicWith(topic, was, answers.get(topic.id), again)
        : topic;
    }),
  });

  const advised = withTopics(content);
  const summaryOnly = !wanted(OVERVIEW_PART) && wanted(SUMMARY_PART);
  const withoutSummary = (now: AdviceRecordContent): AdviceRecordContent =>
    summaryOnly ? { ...now, overview: { ...now.overview, summary: '', nextSteps: [] } } : now;
  const part = summaryOnly ? SUMMARY_PART : OVERVIEW_PART;
  const opening = wanted(part)
    ? await asked(
        part,
        OVERVIEW_WITHIN,
        overviewQuestion(withoutSummary(advised), files, again && !summaryOnly),
      )
    : [];

  const into = (now: AdviceRecordContent): AdviceRecordContent => {
    const next = opening.reduce(
      (all, { value }) =>
        overviewWith(all, advised, value, again && !summaryOnly, again || summaryOnly),
      withTopics(now),
    );
    // What the adviser wrote is a source too. Text that is being replaced is not.
    const kept = (text: string, fresh: boolean) => (again && fresh ? '' : text);
    const sources = [
      sourceWords(now, files),
      kept(overviewText(withoutSummary(now).overview), opening.length > 0 && !summaryOnly),
      ...now.topics.map((topic) => kept(topicText(topic), answers.has(topic.id))),
    ].join('\n');
    const found: FigureToCheck[] = next.topics
      .filter(({ id }) => answers.has(id))
      .flatMap((topic) =>
        unsupported(topicText(topic), sources).map((figure) => ({ topicId: topic.id, figure })),
      );
    if (opening.length > 0) {
      // An amount from a topic is checked there, and not once more in the summary.
      const advice = [sources, ...next.topics.map(topicText)].join('\n');
      found.push(
        ...unsupported(overviewText(next.overview), advice).map((figure) => ({
          ...{ topicId: null, figure },
        })),
      );
    }
    const known = new Set(now.toCheck.map(({ topicId, figure }) => `${topicId} ${figure}`));
    const all = [
      ...now.toCheck,
      ...found.filter(({ topicId, figure }) => !known.has(`${topicId} ${figure}`)),
    ];
    return { ...next, toCheck: openChecks({ ...next, toCheck: all }).slice(0, 200) };
  };

  return { into, failed, models: [...models] };
}
