import type { SubjectRef } from '../../pages';

/** Where the person's own record lives: Client Management or Personnel. */
export function recordHref(subject: SubjectRef): string {
  const id = encodeURIComponent(subject.id);
  return subject.kind === 'staff'
    ? `/admin?module=personnel&person=${id}&personTab=compliance`
    : `/admin?module=clients&client=${id}&ctab=compliance`;
}
