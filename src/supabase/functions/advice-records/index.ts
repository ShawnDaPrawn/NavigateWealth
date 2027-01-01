/**
 * The `advice-records` Edge Function: Records of Advice. See `app.ts`.
 *
 * Deployed from `supabase/functions/advice-records/index.ts` by
 * `.github/workflows/deploy-supabase-function.yml`, after the other
 * functions. This file only redirects the console and starts the server; the
 * app is built in `app.ts`, where it can be tested.
 */

// MUST stay first: redirects console.log/info to stderr before any other
// module can write to stdout and corrupt an HTTP response body.
import '../server/console-override.ts';

import { createAdviceRecordsApp } from './app.ts';

Deno.serve(createAdviceRecordsApp().fetch);
