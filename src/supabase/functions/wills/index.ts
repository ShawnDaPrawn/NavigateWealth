/**
 * The `wills` Edge Function: the will builder's server side.
 *
 * It is a function of its own because the main function
 * (`make-server-91ed8379`) is at its deploy size limit (docs/STATUS.md,
 * "Standing constraints"). Nothing under `../server` may import this folder or
 * `src/shared/wills`. This folder may import from `../server`: it uses the
 * same sign-in checks, CORS list and error handler, so the two functions
 * cannot disagree about who a caller is.
 *
 * Deployed from `supabase/functions/wills/index.ts` by
 * `.github/workflows/deploy-supabase-function.yml`. The `deno.json` beside
 * that entrypoint maps the bare `zod` import in `src/shared/wills`, which the
 * browser also loads, to the version the main function pins.
 *
 * Like the main entrypoint, this file only redirects the console and starts
 * the server. The app is built in `app.ts`, where it can be tested.
 */

// MUST stay first: redirects console.log/info to stderr before any other
// module can write to stdout and corrupt an HTTP response body.
import '../server/console-override.ts';

import { createWillsApp } from './app.ts';

Deno.serve(createWillsApp().fetch);
