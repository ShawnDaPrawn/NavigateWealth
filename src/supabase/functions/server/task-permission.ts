import type { MiddlewareHandler } from 'npm:hono';
import { PermissionsService } from './personnel-permissions-service.ts';

export const requireTaskPermission =
  (capability: 'view' | 'edit' | 'create' | 'delete'): MiddlewareHandler =>
  async (c, next) => {
    c.header('Cache-Control', 'private, no-store');
    if (
      !['super-admin', 'super_admin'].includes(c.get('userRole')) &&
      !(await PermissionsService.hasCapability(c.get('userId'), 'tasks', capability))
    ) {
      return c.json({ error: 'You do not have this To-Do permission.' }, 403);
    }
    await next();
  };
