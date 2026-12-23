/** Who reviews a card an agent worked on. */
import { tasks } from './repositories/tasks-repository.ts';
import { getTaskDirectory } from './task-directory.ts';

/** The saved reviewer, else whoever gave the card, if they may approve tasks. */
export async function reviewerFor(taskId: string, givenBy: string) {
  const saved = (await tasks.get(taskId))?.reviewer_id;
  const { people } = await getTaskDirectory(givenBy);
  const reviews = (id: unknown) =>
    people.find((person) => person.id === id && person.canReview !== false);
  return reviews(saved) ?? reviews(givenBy) ?? null;
}
