# Push notifications

**Who this is for:** anyone sending a notification from a new place, changing
what a notification says, or switching push on for the store app.

**State (2026-12-12):** all five slices are built: the device table, the
delivery log and the `notifications` Edge Function that sends; the PWA's
opt-in; the push outbox, fed by delivered client emails (e-sign requests and
reminders, adviser messages, documents and form requests); the admin's
view of a client's devices and notifications; and registration from the
store app (`nativePush.ts`), not yet run on a phone. A client can turn notifications on for a browser once an operator
has set the two Firebase secrets below; until then the opt-in card stays
hidden and nothing is sent. The slices are listed at the end.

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
- **Push follows the email.** Everything that tells a client something
  already goes through `sendEmail()`, which records each attempt in
  `email_delivery_log` under a catalogued kind (GUIDELINES §25.1). A trigger
  on that table turns a delivered email of a mapped kind into a
  `push_outbox` row for the person it went to, and the `notifications`
  function sends it. So a feature never sends its own push, and the main
  function, at its size limit, did not change. See "From an email to a push"
  below.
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
  person who turned it on. The store app keeps its token under the same two
  keys and follows the same rules (`nativePush.ts`).
- **A refresh never turns a device back on.** It is sent with
  `refresh: true`, and the server refuses (409 `PUSH_DEVICE_REVOKED`) a
  token that was turned off: by the client on another device, at sign-out,
  or by an adviser from the Security tab. The browser or app then lets go of
  the token and reads "Off" until the client turns it on there. Only a
  device retired for going unseen (`stale`) comes back by itself A token
  Firebase rotated is sent with the one it replaces (`previousToken`): turned
  off under the old token stays off under the new one, and an active
  device's old token is retired as `replaced`. The card reads the permission
  again whenever the page or app comes back to the front, so allowing
  notifications in the settings and coming back shows the switch.

## From an email to a push

```text
sendEmail() ──▶ email_delivery_log ──trigger──▶ push_outbox ──pg_net──▶ POST /push/dispatch
                                                     ▲                         │
                         push-outbox-sweep (2 min) ──┘           sendPushToUser per row
```

1. **The trigger** (`private.enqueue_push_for_email`) runs after an insert
   into `email_delivery_log`. It acts only on `status = 'sent'` and on a kind
   `private.push_kind_for_email` maps; it picks the email's `client_id`, else
   the sign-in user with the recipient's address; it skips staff accounts
   and anyone with no active device. It never fails or slows the email: an
   error becomes a warning. One email makes at most one row
   (`source_id` is unique).
2. **Dispatch.** The trigger asks the function to send at once, with pg_net
   and the Vault cron token. `push-outbox-sweep` repeats the ask every two
   minutes while anything is due, so a lost call or a retry is picked up.
3. **The function** claims due rows (`public.claim_push_outbox`, skip-locked,
   so two dispatches never send one row twice), skips a closed or suspended
   account, sends, and records the outcome on the row. A device that failed
   for a reason that may pass is retried after 2, then 4 minutes; the third
   failure is final. The devices that already took it are kept on the row
   (`delivered_device_ids`), so a retry goes only to the others, and a row
   ends `sent` if any device took it.

| Email kind           | Push kind         | Says                                                                 | Opens            |
| -------------------- | ----------------- | -------------------------------------------------------------------- | ---------------- |
| `esign_invitation`   | `esign_request`   | "You have a document waiting for your signature."                    | `/e-signatures`  |
| `esign_reminder`     | `esign_reminder`  | "A document is still waiting for your signature."                    | `/e-signatures`  |
| `direct_message`     | `adviser_message` | "You have a new message from your adviser."                          | `/communication` |
| `documents_sent`     | `documents_sent`  | "Your adviser has sent you documents. They are in your email."       | `/dashboard`     |
| `request_invitation` | `form_request`    | "You have been asked to complete a form. The link is in your email." | `/dashboard`     |

An adviser message is pushed only when it was also emailed: the push follows
the email. A message left only in the portal inbox sends no push.

**Adding an event:** add the push kind to `PUSH_KINDS` first, then map the
email kind in a new migration that replaces `private.push_kind_for_email`.
`push-outbox-mapping.test.ts` reads the newest definition and fails on a kind
that is not catalogued, not for clients, or one of the never-pushed kinds
(newsletters, campaigns, codes, staff digests).

**Turning it off:** per device, with the switch on the communication
preferences page, which revokes that device. There is no account-wide push
preference: a person with no active device gets no outbox row at all.

## Tables

`push_devices` and `push_delivery_log`, migration
`20261212002215_push_devices.sql`; `push_outbox`, migration
`…_push_outbox.sql`; the slice 4 mappings and the stale-device job,
`…_push_more_events.sql`.

**Stale devices.** `push-devices-stale-sweep` runs daily at 01:41 UTC and
stops sending to a device not seen for 60 days (`revoked_reason = 'stale'`).
A browser with the portal open refreshes its registration at most daily, so
60 days unseen is a browser or phone nobody uses. RLS on with no policies: only the service
role reads or writes, and every route scopes to the signed-in user in code,
the way `email_delivery_log` works.

## Routes

All under `https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/notifications`.
Every route except the health probe and the dispatch sits behind
`requireAuth`, the main function's sign-in and account-state check. The
dispatch is registered above it, behind `requireCronAuth` instead: Postgres
calls it and has no session.

| Route                                                 | What it does                                                                                |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `GET /health`                                         | Booted. No session needed.                                                                  |
| `GET /push/config`                                    | `{ enabled, web }`: whether push is on, and the browser's public Firebase settings.         |
| `GET /push/devices`                                   | The caller's active devices (platform, label, dates; never the token).                      |
| `POST /push/devices`                                  | `{ token, platform, label?, refresh?, previousToken? }` registers or refreshes this device. |
| `POST /push/devices/remove`                           | `{ token or id, reason? }` stops sending to one of the caller's devices.                    |
| `POST /push/test`                                     | Sends the `test` kind to the caller's devices. Five per ten minutes.                        |
| `GET /admin/users/:id/push`                           | Admin only. A client's devices (no tokens), recent attempts and outbox rows.                |
| `POST /admin/users/:id/push/devices/:deviceId/revoke` | Admin only. Stops sending to one of that client's devices.                                  |
| `POST /push/dispatch`                                 | Sends what is due in `push_outbox`. Cron token only (`requireCronAuth`), no session.        |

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

-- The outbox: what the emails asked for, and how it ended.
select kind, status, result, count(*) from public.push_outbox
where created_at > now() - interval '7 days' group by 1, 2, 3 order by 1, 2;

-- Rows still waiting (should be empty or minutes old).
select id, kind, attempts, next_attempt_at, claimed_at from public.push_outbox
where status in ('pending', 'sending') order by created_at;
```

## Slices

1. **Device table and sender** (done). Tables, the function, the test route.
2. **Opt-in on the PWA** (done). The service worker's `push` and
   `notificationclick` handlers, the "Notifications on this device" card,
   sign-out removing the device, the test button.
3. **The first real events** (done). The push outbox, its trigger on
   `email_delivery_log` and the dispatch route; e-sign requests and
   reminders. Turning push off stays per device (see above).
4. **More events and admin visibility** (done). Adviser messages, documents
   and form requests; the "Push notifications" card on the client profile's
   Security tab (devices, recent notifications, stop a device); the daily
   job retiring devices unseen for 60 days.
5. **The store app** (done, not run on a phone). Register through
   `@capacitor-firebase/messaging` behind `isNativeApp()`, from the same
   card; taps open their portal page; no server change. iPhones also need
   the Apple push key in Firebase (ROADMAP §9b item 1).
