/**
 * The `agent-hub` Edge Function: the MCP server outside agents connect to. See
 * `app.ts`.
 *
 * Deployed from `supabase/functions/agent-hub/index.ts` by
 * `.github/workflows/deploy-supabase-function.yml`, after the other functions.
 */

// MUST stay first: redirects console.log/info to stderr before any other
// module can write to stdout and corrupt an HTTP response body.
import '../server/console-override.ts';

import { createAgentHubApp } from './app.ts';

Deno.serve(createAgentHubApp().fetch);
