/**
 * The `notifications` Edge Function: push notifications to the PWA and, later,
 * the store app. See `app.ts` and docs/architecture/push-notifications.md.
 *
 * Deployed from `supabase/functions/notifications/index.ts` by
 * `.github/workflows/deploy-supabase-function.yml`, after the main function
 * and `wills`. Like them, this file only redirects the console and starts the
 * server; the app is built in `app.ts`, where it can be tested.
 */

// MUST stay first: redirects console.log/info to stderr before any other
// module can write to stdout and corrupt an HTTP response body.
import '../server/console-override.ts';

import { createNotificationsApp } from './app.ts';

Deno.serve(createNotificationsApp().fetch);
