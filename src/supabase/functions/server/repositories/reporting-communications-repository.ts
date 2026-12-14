import { countKeys, exact } from './reporting-counts.ts';

/** One per history entry. Recipient logs and campaigns have separate keys. */
export async function countCommunicationHistory(): Promise<number> {
  return exact(await countKeys('communication_history:'));
}
