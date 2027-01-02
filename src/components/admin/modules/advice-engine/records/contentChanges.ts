/** Small changes to an open record, one field at a time. */
import {
  DOES_NOT_APPLY,
  TEXT_LENGTH,
  type AdviceRecordContent,
  type FigureToCheck,
  type RecordOverview,
  type TopicAdvice,
} from '../../../../../shared/advice-records/record';
import type { Gap } from '../../../../../shared/advice-records/gaps';
import type { ContentChange } from './useRecordDraft';

export const overviewWith =
  (change: Partial<RecordOverview>): ContentChange =>
  (content) => ({ ...content, overview: { ...content.overview, ...change } });

export const topicWith =
  (topicId: string, change: Partial<TopicAdvice>): ContentChange =>
  (content) => ({
    ...content,
    topics: content.topics.map((topic) => (topic.id === topicId ? { ...topic, ...change } : topic)),
  });

export const answerWith =
  (topicId: string, questionId: string, answer: string): ContentChange =>
  (content) => ({
    ...content,
    topics: content.topics.map((topic) =>
      topic.id === topicId
        ? { ...topic, answers: { ...topic.answers, [questionId]: answer } }
        : topic,
    ),
  });

export const factWith =
  (person: number, label: string, value: string): ContentChange =>
  (content) => ({
    ...content,
    people: content.people.map((one, at) =>
      at === person
        ? {
            ...one,
            facts: one.facts.map((fact) => (fact.label === label ? { ...fact, value } : fact)),
          }
        : one,
    ),
  });

/** The adviser looked at this amount and it is right. */
export const checked =
  ({ topicId, figure }: FigureToCheck): ContentChange =>
  (content) => ({
    ...content,
    toCheck: content.toCheck.filter((one) => one.topicId !== topicId || one.figure !== figure),
  });

/** Where an open point is answered: the text that is there now, and how to change it. */
export interface Answer {
  value: string;
  /** What fits where it is kept. */
  maxLength: number;
  set: (value: string) => ContentChange;
}

const LISTS = new Set(['objectives', 'reasons']);
/** A list is typed as one text here, a line for each point. */
const asLines = (values: readonly string[]) => values.join('\n');
const asPoints = (text: string) => (text ? text.split('\n') : []);

/** Null for one with several fields of its own, which is answered in its topic. */
export function answerTo(gap: Gap, content: AdviceRecordContent): Answer | null {
  const { kind, field, topicId } = gap;
  if (kind === 'fact') {
    const [person, ...label] = field.split(':');
    const at = Number(person);
    const name = label.join(':');
    return {
      value: content.people[at]?.facts.find((fact) => fact.label === name)?.value ?? '',
      maxLength: TEXT_LENGTH.line,
      set: (value) => factWith(at, name, value),
    };
  }
  if (kind === 'overview') {
    const key = field as 'request' | 'objectives' | 'riskProfile';
    const now = content.overview[key];
    return {
      value: typeof now === 'string' ? now : asLines(now),
      maxLength: LISTS.has(key) ? TEXT_LENGTH.line : TEXT_LENGTH.long,
      set: (value) => overviewWith({ [key]: LISTS.has(key) ? asPoints(value) : value }),
    };
  }
  const topic = content.topics.find(({ id }) => id === topicId);
  if (!topic) return null;
  if (kind === 'question') {
    return {
      value: topic.answers[field] ?? '',
      maxLength: TEXT_LENGTH.answer,
      set: (value) => answerWith(topic.id, field, value),
    };
  }
  if (kind === 'text') {
    return field === 'reasons'
      ? {
          value: asLines(topic.reasons),
          maxLength: TEXT_LENGTH.line,
          set: (value) => topicWith(topic.id, { reasons: asPoints(value) }),
        }
      : {
          value: topic.recommendation,
          maxLength: TEXT_LENGTH.long,
          set: (value) => topicWith(topic.id, { recommendation: value }),
        };
  }
  return null;
}

/** A line of a comparison or a list of amounts that has nothing in it yet. */
export interface OpenLine {
  name: string;
  /** Says that it does not apply, or that there is no such amount. */
  none: ContentChange;
}

const filled = (now: string, text: string) => (now.trim() ? now : text);

/** The lines that are still open in a point with several fields of its own. */
export function openLines({ kind, topicId }: Gap, content: AdviceRecordContent): OpenLine[] {
  const topic = content.topics.find(({ id }) => id === topicId);
  if (!topic) return [];
  const change =
    (next: (topic: TopicAdvice) => Partial<TopicAdvice>): ContentChange =>
    (now) => ({
      ...now,
      topics: now.topics.map((one) => (one.id === topicId ? { ...one, ...next(one) } : one)),
    });
  if (kind === 'comparison') {
    return topic.comparison
      .filter(({ current, proposed }) => !current.trim() || !proposed.trim())
      .map(({ feature }) => ({
        name: feature,
        none: change(({ comparison }) => ({
          comparison: comparison.map((row) =>
            row.feature === feature
              ? {
                  feature,
                  current: filled(row.current, DOES_NOT_APPLY),
                  proposed: filled(row.proposed, DOES_NOT_APPLY),
                }
              : row,
          ),
        })),
      }));
  }
  if (kind === 'costs') {
    return topic.costs
      .filter(({ amount }) => !amount.trim())
      .map(({ item }) => ({
        name: item,
        none: change(({ costs }) => ({
          costs: costs.map((row) =>
            row.item === item ? { item, amount: filled(row.amount, 'None') } : row,
          ),
        })),
      }));
  }
  return [];
}
