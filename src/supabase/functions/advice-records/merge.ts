/**
 * Puts what the browser sent into the stored record. Who the clients and the
 * adviser are, and the wording of each contract, stay the server's: they are
 * never taken from the request.
 *
 * @module advice-records/merge
 */
import type { AdviceContract } from '../../../shared/advice-records/contract.ts';
import type {
  AdviceRecordContent,
  RecordAdviser,
  TopicAdvice,
} from '../../../shared/advice-records/record.ts';
import type { SentContent } from './schemas.ts';

export function mergeContent(
  stored: AdviceRecordContent,
  sent: SentContent,
  from: { adviser: RecordAdviser; library: readonly AdviceContract[] },
): AdviceRecordContent {
  const kept = new Map(stored.topics.map((topic) => [topic.id, topic.contract]));
  const seen = new Set<string>();
  const topics = sent.topics.flatMap((topic): TopicAdvice[] => {
    const contract = kept.get(topic.id) ?? from.library.find(({ id }) => id === topic.contract.id);
    if (!contract || seen.has(topic.id)) return [];
    seen.add(topic.id);
    return [{ ...topic, contract }];
  });
  return {
    people: stored.people.map((person, at) => ({
      ...person,
      facts: sent.people[at]?.facts ?? person.facts,
    })),
    adviser: from.adviser,
    overview: sent.overview,
    topics,
    decision: sent.decision,
    notes: sent.notes,
    // The browser can tick a figure off, and cannot add one.
    toCheck: stored.toCheck.filter(
      (one) =>
        !sent.toCheck ||
        sent.toCheck.some(
          ({ topicId, figure }) => topicId === one.topicId && figure === one.figure,
        ),
    ),
  };
}
