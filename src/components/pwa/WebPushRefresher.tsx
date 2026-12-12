/**
 * Push housekeeping on a portal page. Renders nothing.
 *
 * - In a browser: at most once a day it re-registers an opted-in browser's
 *   token (which also picks up one Firebase has rotated). For a browser that
 *   has not turned notifications on it does nothing and loads nothing.
 * - In the store app: a tapped notification opens its portal page, a rotated
 *   token is registered at once, and the token is refreshed daily the same
 *   way (`nativePush.ts`).
 * - Either way, a different signed-in person re-runs it at once, so the
 *   device follows the account.
 */
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';

import { useAuth } from '../auth/AuthContext';
import { isNativeApp } from '../../utils/platform/nativeApp';
import { listenForNativePush, refreshNativePush } from '../../utils/push/nativePush';
import { pushApi } from '../../utils/push/pushApi';
import { refreshWebPush } from '../../utils/push/webPush';

export function WebPushRefresher() {
  const { user } = useAuth();
  const userId = user?.id;
  const navigate = useNavigate();
  // Read through a ref, so a new navigate function after a route change does
  // not tear the listeners down and restart the timer.
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  useEffect(() => {
    const native = isNativeApp();
    let stopListening: (() => void) | null = null;
    let cancelled = false;
    if (native) {
      // At once, not after the delay: a tap that opened the app is waiting.
      listenForNativePush((path) => navigateRef.current(path))
        .then((stop) => {
          if (cancelled) stop();
          else stopListening = stop;
        })
        .catch(() => undefined);
    }
    // After the page has settled: this is housekeeping, never in the way.
    const timer = window.setTimeout(() => {
      const refresh = native
        ? refreshNativePush(Date.now(), userId)
        : refreshWebPush(pushApi.config, Date.now(), userId);
      refresh.catch(() => undefined);
    }, 5000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      stopListening?.();
    };
  }, [userId]);
  return null;
}
