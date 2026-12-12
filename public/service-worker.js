/**
 * The portal's service worker.
 *
 * It does two things. It makes the portal installable (the install and
 * activate handlers take control at once and cache nothing), and it shows push
 * notifications and opens the portal when one is tapped.
 *
 * PUSH
 * ----
 * Firebase delivers a data-only message (`buildMessage` in
 * src/supabase/functions/notifications/push-service.ts), so this worker, not
 * Firebase, decides what is shown. The words come from the server's fixed
 * list (src/shared/notifications/pushKinds.ts) and never carry personal
 * information. A tap opens a path on this origin only: anything else opens
 * the dashboard. See docs/architecture/push-notifications.md.
 *
 * Every push shows a notification. Browsers require it (`userVisibleOnly`),
 * and Safari withdraws permission from a site that receives pushes it does
 * not show.
 */

const NW_PUSH_FALLBACK_LINK = '/dashboard';
const NW_PUSH_DEFAULT_TITLE = 'Navigate Wealth';
const NW_PUSH_DEFAULT_BODY = 'You have a new update in your portal.';
const NW_PUSH_ICON = '/favicon-192x192.png?v=20260922';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

/** The message's data, whichever shape Firebase wrapped it in. */
function nwPushData(event) {
  let payload;
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  const data = payload && typeof payload.data === 'object' && payload.data ? payload.data : payload;
  return data && typeof data === 'object' ? data : {};
}

/** A path on this origin, or the dashboard. */
function nwSafeLink(link) {
  if (typeof link !== 'string' || !link.startsWith('/') || link.startsWith('//')) {
    return NW_PUSH_FALLBACK_LINK;
  }
  if (link.includes('\\') || link.length > 300) return NW_PUSH_FALLBACK_LINK;
  try {
    const url = new URL(link, self.location.origin);
    return url.origin === self.location.origin
      ? url.pathname + url.search + url.hash
      : NW_PUSH_FALLBACK_LINK;
  } catch {
    return NW_PUSH_FALLBACK_LINK;
  }
}

function nwText(value, fallback, max) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback;
}

self.addEventListener('push', (event) => {
  const data = nwPushData(event);
  const title = nwText(data.title, NW_PUSH_DEFAULT_TITLE, 60);
  const options = {
    body: nwText(data.body, NW_PUSH_DEFAULT_BODY, 160),
    icon: NW_PUSH_ICON,
    badge: NW_PUSH_ICON,
    tag: nwText(data.kind, 'navigate-wealth', 60),
    data: { link: nwSafeLink(data.link) },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = nwSafeLink(event.notification.data && event.notification.data.link);
  const target = new URL(link, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (open) {
        return open
          .focus()
          .then((focused) =>
            (focused || open).navigate ? (focused || open).navigate(target) : undefined,
          );
      }
      return self.clients.openWindow(target);
    }),
  );
});
