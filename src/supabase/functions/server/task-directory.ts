import type { PersonnelProfile } from './client-management-personnel-types.ts';
import { isSuperAdminEmail } from './constants.ts';
import { createKvRepository } from './repositories/kv-repository.ts';
import { permissionRecords } from './repositories/personnel-permissions-repository.ts';

const profiles = createKvRepository<PersonnelProfile>('personnel:profile:');

export interface TaskPerson {
  id: string;
  name: string;
  initials: string;
  canReview?: boolean;
}

/** A projection for task assignment only. Never expose the Personnel record. */
export async function getTaskDirectory(selfId: string) {
  const [staff, permissions] = await Promise.all([
    profiles.listAll('Find active staff for task assignment'),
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
