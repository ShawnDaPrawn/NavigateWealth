import { isSuperAdminEmail } from './constants.ts';
import { listStaff } from './personnel-invitations.ts';
import { permissionRecords } from './repositories/personnel-permissions-repository.ts';

export interface TaskPerson {
  id: string;
  name: string;
  initials: string;
  canReview?: boolean;
}

/** A projection for task assignment only. Never expose the Personnel record. */
export async function getTaskDirectory(selfId: string) {
  const [staff, permissions] = await Promise.all([
    listStaff('Find active staff for task assignment'),
    permissionRecords.listAll(),
  ]);
  const grants = new Map(permissions.map((p) => [p.personnelId, p.modules?.tasks]));
  const people: TaskPerson[] = [];
  for (const p of staff) {
    if (!p?.id || p.status !== 'active') continue;
    const grant = grants.get(p.id);
    const admin = isSuperAdminEmail(p.email);
    if (!admin && grant?.access !== true) continue;
    const actions = grant?.capabilities;
    const names = [p.firstName?.trim(), p.lastName?.trim()].filter(Boolean);
    if (!names.length) continue;
    people.push({
      id: p.id,
      canReview: admin || !actions?.length || actions.includes('edit'),
      name: names.join(' '),
      initials: names
        .map((n) => n[0])
        .join('')
        .toUpperCase(),
    });
  }
  return { selfId, people: people.sort((a, b) => a.name.localeCompare(b.name)) };
}
