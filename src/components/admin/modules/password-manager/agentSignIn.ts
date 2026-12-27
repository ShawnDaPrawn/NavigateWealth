/** What a person has to do about an agent's sign-in, if anything. */
import type { ConnectionTool, VaultConnection } from '../../../../shared/password-manager';
import { formatDate } from './format';

/** Where each tool keeps its connectors, in the words the Agents tab uses to add one. */
const WHERE: Record<ConnectionTool, string> = {
  claude: 'In Claude, open Settings → Connectors',
  chatgpt: 'In ChatGPT, open Settings → Apps & Connectors',
  other: 'In your AI tool, open its connector settings',
};

/**
 * Why an agent that looks connected can do nothing: its connection has ended,
 * nobody finished its sign-in, or the sign-in ended and it cannot start the
 * next one itself. An agent that can says nothing here, however long ago it
 * last called.
 */
export function signInProblem(
  agent: VaultConnection,
  now = Date.now(),
): { label: string; help: string } | null {
  if (Date.parse(agent.expiresAt) <= now)
    return {
      label: 'Ended',
      help: `Its connection ended on ${formatDate(agent.expiresAt)}. To use it again, connect it afresh with Connect agent.`,
    };
  // An address to return to means it signs in; without one it has a token.
  if (!agent.redirectUri || agent.renewsSignIn || agent.signInEnds === undefined) return null;
  if (agent.signInEnds === null)
    return {
      label: 'Not signed in',
      help: `${WHERE[agent.tool]}, connect Navigate Wealth, and approve the sign-in here.`,
    };
  if (Date.parse(agent.signInEnds) > now) return null;
  return {
    label: 'Sign in again',
    help:
      `Its sign-in ended on ${formatDate(agent.signInEnds)}, so it can do nothing here. ` +
      `${WHERE[agent.tool]}, connect Navigate Wealth again, and approve the sign-in here. ` +
      'It keeps the same Client ID and secret.',
  };
}
