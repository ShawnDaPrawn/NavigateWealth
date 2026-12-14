/**
 * Whether to show this person the way into the will builder.
 *
 * It is shown to clients once the admin setting is on (`GET /wills/status`),
 * and to an admin always, who may use it before it is opened. The server
 * decides who may actually use it; this only keeps a door that would not
 * open off the page. While the answer is not known, and when it cannot be
 * fetched, the door is not shown.
 */
import { useEffect, useState } from 'react';

import { willsApi } from '../../../utils/wills/willsApi';

export const WILL_BUILDER_PATH = '/dashboard/estate-planning/will';

/** The roles the server lets through whatever the setting says. */
const ADMIN_ROLES = new Set(['admin', 'super_admin', 'super-admin']);

export function useWillBuilderOffered(role: string | undefined): boolean {
  const admin = role !== undefined && ADMIN_ROLES.has(role);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (admin) return;
    let cancelled = false;
    willsApi
      .status()
      .then((status) => {
        if (!cancelled) setEnabled(status.enabled === true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [admin]);

  return admin || enabled;
}
