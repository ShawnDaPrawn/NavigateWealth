import { complianceApi, type SubjectPatch } from '../../api';
import { useComplianceMutation } from '../../hooks';
import type { SubjectRef } from '../../pages';

/** Save a change to one person's compliance record and refresh every screen that shows it. */
export function useUpdateSubject(subject: SubjectRef) {
  return useComplianceMutation((patch: Omit<SubjectPatch, 'kind'>) =>
    complianceApi.updateSubject(subject.id, { kind: subject.kind, ...patch }),
  );
}
