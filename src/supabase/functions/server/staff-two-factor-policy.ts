import { PERSONNEL_ROLES } from './constants.ts';

/** Server-only opt-in by trusted role. A personal opt-in always wins. */
export function requiresStaffFactor(role?: string): boolean {
  const name = role === 'super-admin' ? 'super_admin' : role;
  const configured = typeof Deno === 'undefined' ? '' : Deno.env.get('NW_STAFF_2FA_ROLES');
  if (!configured || !name) return false;
  const roles = configured
    .trim()
    .toLowerCase()
    .split(/[,;\s]+/);
  return (
    (roles.includes('all') || roles.includes(name)) &&
    PERSONNEL_ROLES.some((staff) => staff === name)
  );
}
