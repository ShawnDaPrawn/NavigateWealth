/**
 * Who gets past the sign-in check.
 *
 * An admin always does. Anyone else does only while the will builder is
 * switched on for clients (`setting.ts`). While it is off a client is told so
 * with `WILL_BUILDER_OFF`, which the portal reads as "not available", and no
 * route below runs.
 *
 * `adminOnly` is for the routes a client never uses, whatever the setting
 * says: changing the setting, and the drafting check, which spends a model
 * request on nobody's will.
 */
import type { Context, MiddlewareHandler } from 'npm:hono';

import { caller, notSignedIn } from './caller.ts';
import type { WillBuilderSettingStore } from './setting.ts';

export const willBuilderOff = (c: Context) =>
  c.json({ error: 'The will builder is not available yet', code: 'WILL_BUILDER_OFF' }, 403);

export function clientGate(setting: WillBuilderSettingStore): MiddlewareHandler {
  return async (c, next) => {
    const who = caller(c);
    if (!who) return notSignedIn(c);
    if (!who.isAdmin && !(await setting.read()).enabled) return willBuilderOff(c);
    await next();
  };
}

export const adminOnly: MiddlewareHandler = async (c, next) => {
  const who = caller(c);
  if (!who) return notSignedIn(c);
  if (!who.isAdmin) {
    return c.json({ error: 'Forbidden: Admin access required', code: 'FORBIDDEN_ADMIN' }, 403);
  }
  await next();
};
