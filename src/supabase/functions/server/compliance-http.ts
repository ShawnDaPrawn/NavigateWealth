/**
 * Pieces every Compliance route shares: who is calling, what they may do, and
 * the audit line a change leaves behind.
 */

import type { Context, Next } from 'npm:hono';
import { AdminAuditService } from './admin-audit-service.ts';
import type { Actor } from './compliance-config-service.ts';
import { PermissionsService } from './personnel-permissions-service.ts';
import { personnelProfiles } from './repositories/client-adviser-repository.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { createModuleLogger } from './stderr-logger.ts';

const log = createModuleLogger('compliance');

type Capability = 'view' | 'create' | 'edit' | 'approve' | 'export';

/**
 * The caller, as `requireAdmin` left them on the context, under the name on the
 * staff list: that is where a colleague's name is kept and corrected, and what
 * is signed here is printed on reports for years. The name on the sign-in
 * account stands in for somebody the list does not name. It stays what it was
 * when the account was made, and many accounts hold none.
 */
export async function actor(c: Context): Promise<Actor> {
  const id = (c.get('userId') as string) || 'unknown';
  const user = c.get('user') as
    { email?: string; user_metadata?: Record<string, unknown> } | undefined;
  const meta = user?.user_metadata ?? {};
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const full = (...parts: unknown[]) => parts.map(text).filter(Boolean).join(' ');
  const listed = await personnelProfiles.get(id).catch((error: unknown) => {
    log.warn(`The staff record of a caller could not be read: ${getErrMsg(error)}`);
    return null;
  });
  return {
    id,
    name:
      full(listed?.firstName, listed?.lastName) ||
      text(meta.full_name) ||
      text(meta.name) ||
      full(text(meta.firstName) || meta.first_name, text(meta.lastName) || meta.last_name) ||
      user?.email ||
      'Staff member',
  };
}

/** The id in the address of the route: every route that asks for it has one. */
export const idOf = (c: Context): string => c.req.param('id')!;

export async function hasCapability(c: Context, capability: Capability): Promise<boolean> {
  const user = c.get('user') as { email?: string } | undefined;
  if (user?.email && PermissionsService.isSuperAdmin(user.email)) return true;
  const userId = (c.get('userId') as string) || '';
  if (!userId) return false;
  if (capability !== 'approve') {
    return PermissionsService.hasCapability(userId, 'compliance', capability);
  }
  // Elsewhere "no capabilities ticked" means all of them, for accounts that
  // predate capabilities. Approval is the exception: it signs off ratings and
  // the RMCP and opens the Reports to the FIC register, so it must have been
  // given on purpose.
  const permissions = await PermissionsService.getPermissions(userId);
  const module = permissions?.modules?.compliance;
  return Boolean(module?.access && module.capabilities?.includes('approve'));
}

/**
 * Gate a route on a Compliance capability. Reads are gated too: reports carry
 * identity numbers and screening results, which the admin role alone must not
 * open. Super admins pass; everyone else needs the capability on the module.
 */
export function can(capability: Capability) {
  return async (c: Context, next: Next) => {
    if (await hasCapability(c, capability)) return next();
    return c.json(
      {
        error:
          capability === 'approve'
            ? 'Only the key individual or compliance officer can do this.'
            : 'You do not have access to this part of Compliance.',
        code: 'FORBIDDEN_COMPLIANCE',
      },
      403,
    );
  };
}

/**
 * One line in the admin audit trail. The summary names what changed, never
 * whose identity number or what a screening found.
 */
export function audit(
  c: Context,
  action: string,
  summary: string,
  entity?: { type: string; id?: string },
  severity: 'info' | 'warning' | 'critical' = 'info',
): void {
  AdminAuditService.record({
    actorId: (c.get('userId') as string) || 'unknown',
    actorRole: (c.get('userRole') as string) || 'admin',
    category: 'compliance',
    action,
    summary,
    severity,
    entityType: entity?.type,
    entityId: entity?.id,
  }).catch(() => {});
}
