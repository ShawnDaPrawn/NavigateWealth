/**
 * Keeps an opted-in browser's push token fresh: at most once a day, on a
 * portal page, it re-registers the token (which also picks up one Firebase
 * has rotated). Renders nothing. For a browser that has not turned
 * notifications on it does nothing and loads nothing.
 */
import { useEffect } from 'react';

import { useAuth } from '../auth/AuthContext';

import { pushApi } from '../../utils/push/pushApi';
import { refreshWebPush } from '../../utils/push/webPush';

export function WebPushRefresher() {
  const { user } = useAuth();
  const userId = user?.id;
  useEffect(() => {
    // After the page has settled: this is housekeeping, never in the way.
    // A new signed-in person re-runs it, so the device follows the account.
    const timer = window.setTimeout(() => {
      refreshWebPush(pushApi.config, Date.now(), userId).catch(() => undefined);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [userId]);
  return null;
}
