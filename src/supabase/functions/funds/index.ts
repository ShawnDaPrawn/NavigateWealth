/**
 * The `funds` Edge Function: the fund library. See `app.ts` and
 * docs/architecture/fund-library.md.
 *
 * Deployed from `supabase/functions/funds/index.ts` by
 * `.github/workflows/deploy-supabase-function.yml`, after the other
 * functions. Like them, this file only redirects the console and starts the
 * server; the app is built in `app.ts`, where it can be tested.
 */

// MUST stay first: redirects console.log/info to stderr before any other
// module can write to stdout and corrupt an HTTP response body.
import '../server/console-override.ts';

import { createFundsApp } from './app.ts';

Deno.serve(createFundsApp().fetch);
