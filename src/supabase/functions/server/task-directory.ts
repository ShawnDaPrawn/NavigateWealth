import type { PersonnelProfile } from './client-management-personnel-types.ts';
import { isSuperAdminEmail } from './constants.ts';
import { createKvRepository } from './repositories/kv-repository.ts';
import { permissionRecords } from './repositories/personnel-permissions-repository.ts';

const profiles = createKvRepository<PersonnelProfile>('personnel:profile:');

export interface TaskPerson {
  id: string;
  name: string;
  initials: string;
}

/** A projection for task assignment only. Never expose the Personnel record. */
export async function getTaskDirectory(selfId: string) {
  const [staff, permissions] = await Promise.all([
    profiles.listAll('Find active staff for task assignment'),
    permissionRecords.listAll(),
  ]);
  const eligible = new Set(
    permissions.filter((p) => p.modules?.tasks?.access === true).map((p) => p.personnelId),
  );
  const people: TaskPerson[] = [];
  for (const p of staff) {
    if (!p?.id || p.status !== 'active') continue;
    if (!eligible.has(p.id) && !isSuperAdminEmail(p.email)) continue;
    const names = [p.firstName?.trim(), p.lastName?.trim()].filter(Boolean);
    if (!names.length) continue;
    people.push({
      id: p.id,
      name: names.join(' '),
      initials: names
        .map((n) => n[0])
        .join('')
        .toUpperCase(),
    });
  }
  return { selfId, people: people.sort((a, b) => a.name.localeCompare(b.name)) };
}
