/**
 * The Agent Hub's function: the one address every outside agent connects to.
 *
 *   GET  /agent-hub/health    is it up (no sign-in)
 *   POST /agent-hub/mcp       the MCP server (an agent's own token)
 *   GET  /agent-hub/mcp/.well-known/oauth-protected-resource
 *                             where an agent signs in (no sign-in)
 *   PUT  /agent-hub/files/:token
 *                             one file for one card, at an address `attach_file`
 *                             gave the agent (the address is the permission)
 *
 * The server itself is `server/password-vault-mcp.ts`, which checks the agent's
 * token before any tool. Connectors added with an older address reach it through
 * `server/agent-hub-forward.ts`. Agents sign in through the main function's OAuth server
 * (`broker-ops-auth.ts`), which accepts every address in `vaultResourceUrls`.
 */
import { isHostedAssistantOrigin } from '../server/broker-ops-origin.ts';
import { createFunctionShell } from '../server/function-shell.ts';
import mcp, { HUB_MCP_PATH } from '../server/password-vault-mcp.ts';
import { MAX_ATTACHMENT_SIZE } from '../server/todo-validation.ts';
import { HUB_FILES_PATH, uploads } from '../server/vault-task-files.ts';

export const AGENT_HUB_PREFIX = '/agent-hub';

export function createAgentHubApp() {
  const app = createFunctionShell({
    service: 'agent-hub',
    prefix: AGENT_HUB_PREFIX,
    version: '1.0.0',
    // The longest thing an agent says in a tool call is a file it wrote as text.
    bodyLimitBytes: (path) =>
      path.startsWith(HUB_FILES_PATH + '/') ? MAX_ATTACHMENT_SIZE : 256 * 1024,
    allowMethods: ['GET', 'POST'],
    allowHeaders: ['MCP-Protocol-Version'],
    allowOrigin: isHostedAssistantOrigin,
    // An assistant's page has to read this to find out where to sign in.
    exposeHeaders: ['WWW-Authenticate'],
    logTag: '[AGENT-HUB]',
  });
  app.route(HUB_MCP_PATH, mcp);
  app.route(HUB_FILES_PATH, uploads);
  return app;
}
