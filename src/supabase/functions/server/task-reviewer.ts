/** Who reviews a card an agent worked on. */
import { agentReviewer } from '../../../shared/task-agents.ts';
import { tasks } from './repositories/tasks-repository.ts';
import { getTaskDirectory } from './task-directory.ts';

/** The saved reviewer, else whoever gave the card, if they may approve tasks. */
export async function reviewerFor(taskId: string, givenBy: string) {
  const saved = (await tasks.get(taskId))?.reviewer_id;
  const { people } = await getTaskDirectory(givenBy);
  return agentReviewer(people, saved, givenBy);
}
