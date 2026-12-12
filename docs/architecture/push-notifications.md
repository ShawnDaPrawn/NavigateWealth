# Push notifications

**Who this is for:** anyone sending a notification from a new place, changing
what a notification says, or switching push on for the store app.

**State (2026-12-12):** slices 1 and 2 of 5 are built: the device table, the
delivery log and the `notifications` Edge Function that sends, and the PWA's
opt-in. A client can turn notifications on for a browser and send themselves a
test, once an operator has set the two Firebase secrets below; until then the
opt-in card stays hidden. Nothing in the platform sends a real notification
yet. The slices are listed at the end.

## The shape

```text
browser / store app ──register token──▶ notifications function ──▶ push_devices
                                              │
something to tell a client ──kind──▶ sendPushToUser ──FCM HTTP v1──▶ Firebase ──▶ device
                                              │
                                              └──▶ push_delivery_log
```

- **One provider for every platform: Firebase Cloud Messaging.** The PWA gets
  a Firebase token through the Firebase JS SDK. The store app will get one
  through `@capacitor-firebase/messaging`, which is already linked into
  `android/` and `ios/`. Both kinds of token go in the same table and go out
  through the same sender, so the native app needs no server change. The
  standard Web Push protocol (VAPID, without Firebase) would have meant a
  second sender for the phones.
- **Its own Edge Function, `notifications`.** The main function is at its
  deploy size limit (STATUS, "Standing constraints"), so push lives beside
  `wills`: `src/supabase/functions/notifications`, deployed by the same
  workflow after `wills`, and checked by
  `post-deploy-smoke.mjs --function notifications`. Both small functions are
  built in the same shell, `server/function-shell.ts`.
  `notifications-function-graph.test.ts` keeps the two import graphs apart.
- **No Firebase SDK on the server.** `fcm.ts` signs a service-account JWT with
  WebCrypto, exchanges it for an access token (cached per isolate) and POSTs
  one message per device.

## The rules

- **The words come from a list, never from the caller.** `PUSH_KINDS` in
  `src/shared/notifications/pushKinds.ts` holds each kind's title, body and
  portal link. A sender names a kind, so no name, amount or policy detail can
  reach a lock screen (GUIDELINES §23.4). A new kind is added there first,
  with generic words.
- **A tap only opens a portal path.** `isSafePortalLink` refuses anything that
  is not a path on the portal's own origin, and the sender falls back to the
  kind's own link.
- **A notification never fails its cause** (§25.3). `sendPushToUser` returns
  a result for every outcome and writes a row to `push_delivery_log`:
  `accepted`, `rejected` (the token was given up on), `failed`,
  `not_configured` or `no_devices`. The text is never stored.
- **Dead tokens are revoked, never deleted.** Firebase's `UNREGISTERED` (or a
  token from another project) revokes at once. `INVALID_ARGUMENT` revokes
  only after three in a row, because a bad payload looks the same as a bad
  token. An outage or a credentials problem revokes nothing.
- **A device belongs to whoever registered it last.** A token is unique, so a
  shared computer's token moves to the person now signed in. One person keeps
  at most ten active devices; past that the stalest is revoked as `replaced`.
- **Browsers get data-only messages** and the portal's service worker draws
  them. Phones get a `notification` block, so the system shows it while the
  app is closed.

## The browser half

- **The card.** "Notifications on this device", on the client's
  communication preferences page
  (`src/components/client/communication/components/PushDeviceCard.tsx`). It
  is a setting of the browser, not the account, so it acts at once and is not
  part of the page's Save. It renders nothing until `GET /push/config` says
  push is on, and nothing in the store app.
- **iPhone and iPad.** Apple allows web push only for a site added to the
  Home Screen and opened from there (iOS 16.4 or later). In a Safari tab the
  card explains that step instead of offering a switch.
- **Permission first.** `enableWebPush` asks for permission before it awaits
  anything else, because Safari shows the prompt only inside the tap.
- **Firebase loads late.** `firebase/app` and `firebase/messaging` are
  imported dynamically inside `src/utils/push/webPush.ts`, so only a browser
  that is opting in, or has opted in, downloads them. The token comes from
  Firebase against the portal's own service worker registration; the worker
  imports no Firebase code.
- **The service worker draws and opens.** `public/service-worker.js` shows
  every push (browsers require it), with a fallback title and body for one
  it cannot read, and a tap focuses an open portal window or opens one, on a
  path of the portal's own origin only (`src/__tests__/service-worker.test.ts`).
- **The token is remembered in localStorage** (`nw.push.webToken`) while
  notifications are on, so signing out can revoke the device without loading
  Firebase. `AuthContext.logout` calls `forgetPushDeviceOnSignOut` before it
  ends the session; it gives up after two seconds and never fails a sign-out.
  Turning notifications off forgets the token only after the server has
  agreed, so a failed request leaves the switch on and can be retried.
- **Kept fresh once a day, and tied to the account.** `WebPushRefresher`,
  mounted lazily on portal pages, re-registers an opted-in browser's token
  at most daily. That keeps `last_seen_at` true and picks up a token
  Firebase rotated. The user id it was registered for is kept beside it
  (`nw.push.webTokenOwner`): when someone else signs in on the browser, the
  device moves to them at once, and the card reads "Off" for anyone but the
  person who turned it on.

## Tables

`push_devices` and `push_delivery_log`, migration
`20261212002215_push_devices.sql`. RLS on with no policies: only the service
role reads or writes, and every route scopes to the signed-in user in code,
the way `email_delivery_log` works.

## Routes

All under `https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/notifications`.
Every route except the health probe sits behind `requireAuth`, the main
function's sign-in and account-state check.

| Route                       | What it does                                                                        |
| --------------------------- | ----------------------------------------------------------------------------------- |
| `GET /health`               | Booted. No session needed.                                                          |
| `GET /push/config`          | `{ enabled, web }`: whether push is on, and the browser's public Firebase settings. |
| `GET /push/devices`         | The caller's active devices (platform, label, dates; never the token).              |
| `POST /push/devices`        | `{ token, platform, label? }` registers or refreshes this device.                   |
| `POST /push/devices/remove` | `{ token or id, reason? }` stops sending to one of the caller's devices.            |
| `POST /push/test`           | Sends the `test` kind to the caller's devices. Five per ten minutes.                |

## Switching it on — operator steps

Push stays off, and every send is logged as `not_configured`, until both
secrets below are set. Setting them needs no deploy.

1. **Register a Web app** in the Firebase project `navigate-wealth-app`
   (Project settings → General → Your apps → Add app → Web). Copy `apiKey`,
   `appId`, `projectId` and `messagingSenderId` from its config.
2. **Generate a Web Push certificate** (Project settings → Cloud Messaging →
   Web configuration → Generate key pair). Copy the public key: that is the
   `vapidKey`.
3. **Create a service account key** (Project settings → Service accounts →
   Generate new private key). The default Firebase Admin SDK account can
   send; it needs the Firebase Cloud Messaging API enabled, which a new
   project has.
4. In Supabase → Project → Edge Functions → Secrets, set:
   - `NW_FCM_SERVICE_ACCOUNT_JSON`: the downloaded JSON, whole (or
     base64-encoded). **A secret.** Never commit it or paste it in a chat.
   - `NW_FCM_WEB_CONFIG`:
     `{"apiKey":"…","appId":"…","projectId":"navigate-wealth-app","messagingSenderId":"…","vapidKey":"…"}`.
     Not secret: every browser that loads the portal receives these values.
5. Check: `GET /push/config` as a signed-in user answers `enabled: true`.

iPhones in the store app also need an Apple push key uploaded to Firebase,
which needs the Apple Developer account (ROADMAP §9b item 1). The PWA on an
iPhone does not: Safari's web push goes through the Web Push certificate.

## Checking it in production

```sql
-- Devices by platform, active only.
select platform, count(*) from public.push_devices where revoked_at is null group by 1;

-- The last day of attempts, by outcome.
select kind, status, count(*) from public.push_delivery_log
where created_at > now() - interval '1 day' group by 1, 2 order by 1, 2;
```

## Slices

1. **Device table and sender** (done). Tables, the function, the test route.
2. **Opt-in on the PWA** (done). The service worker's `push` and
   `notificationclick` handlers, the "Notifications on this device" card,
   sign-out removing the device, the test button.
3. **Preferences and the first real events.** Push as a channel in the
   client's communication preferences; e-sign requests and reminders.
4. **More events and admin visibility.** Documents, requests and adviser
   messages; devices and push history on the client profile; a job revoking
   tokens unseen for 60 days.
5. **The store app.** Register through `@capacitor-firebase/messaging` behind
   `isNativeApp()`; no server change.
