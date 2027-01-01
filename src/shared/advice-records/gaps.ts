/**
 * What a record does not say yet.
 *
 * A gap never stops anything. The adviser sees it while it can still be
 * filled, in one list with a place to type the answer. Whatever is still open
 * when the record is finished is printed for the client, with what it means
 * for the advice (General Code of Conduct, s8(4)).
 */
import type { AdviceRecordContent, TopicAdvice } from './record.ts';

export type GapKind =
  'question' | 'fact' | 'overview' | 'text' | 'options' | 'comparison' | 'costs';

export interface Gap {
  kind: GapKind;
  /** The topic it belongs to; null for the record as a whole. */
  topicId: string | null;
  /** The question, fact or field. */
  field: string;
  /** Short, as the document prints it: "Smoker status". */
  label: string;
  /** As the adviser is asked. */
  ask: string;
}

const blank = (value: string | undefined) => !value?.trim();
const none = (list: readonly string[]) => list.every(blank);

const OVERVIEW: Array<
  [field: 'request' | 'objectives' | 'riskProfile', label: string, ask: string]
> = [
  ['request', 'What you asked for', 'What did the client ask for, and was anything left out?'],
  ['objectives', 'Your goals', 'What does the client want to reach, and by when?'],
  [
    'riskProfile',
    'Your risk profile',
    'How much risk suits the client, and how was it worked out?',
  ],
];

function topicGaps(topic: TopicAdvice): Gap[] {
  const gap = (kind: GapKind, field: string, label: string, ask: string): Gap => ({
    ...{ kind, topicId: topic.id, field, label, ask },
  });
  const found: Gap[] = topic.contract.questions
    .filter(({ id }) => blank(topic.answers[id]))
    .map(({ id, label, ask }) => gap('question', id, label, ask));
  if (blank(topic.recommendation)) {
    found.push(
      gap(
        'text',
        'recommendation',
        'The recommendation',
        'What do you recommend, and for how much?',
      ),
    );
  }
  if (none(topic.reasons)) {
    found.push(gap('text', 'reasons', 'Why it suits you', 'Why does it suit this client?'));
  }
  if (topic.options.every(({ name }) => blank(name))) {
    found.push(
      gap(
        'options',
        'options',
        'What else was considered',
        'Which products did you look at, and why not those?',
      ),
    );
  }
  const unknown = topic.comparison.filter(
    ({ current, proposed }) => blank(current) || blank(proposed),
  );
  if (unknown.length > 0) {
    found.push(
      gap(
        'comparison',
        'comparison',
        `Comparison: ${unknown.map(({ feature }) => feature).join(', ')}`,
        'Fill in what you know about the old and the new product, and remove what does not apply.',
      ),
    );
  }
  const unpriced = topic.costs.filter(({ amount }) => blank(amount));
  if (unpriced.length > 0) {
    found.push(
      gap(
        'costs',
        'costs',
        `Amounts: ${unpriced.map(({ item }) => item).join(', ')}`,
        'Fill in each amount, write "None" where there is none, and remove what does not apply.',
      ),
    );
  }
  return found;
}

export function recordGaps(content: AdviceRecordContent): Gap[] {
  const overview = OVERVIEW.filter(([field]) => {
    const value = content.overview[field];
    return typeof value === 'string' ? blank(value) : none(value);
  }).map(([field, label, ask]): Gap => ({
    ...{ kind: 'overview', topicId: null, field, label, ask },
  }));
  const several = content.people.length > 1;
  const facts = content.people.flatMap((person, at) =>
    person.facts
      .filter(({ value }) => blank(value))
      .map(({ label }): Gap => ({
        ...{ kind: 'fact', topicId: null, field: `${at}:${label}` },
        label: several ? `${label} (${person.firstName || person.name})` : label,
        ask: `${label} is not on ${several ? `${person.firstName || person.name}’s` : 'the client’s'} file. What is it?`,
      })),
  );
  return [...overview, ...facts, ...content.topics.flatMap(topicGaps)];
}
