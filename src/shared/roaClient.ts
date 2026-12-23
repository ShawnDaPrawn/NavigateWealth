// A lightweight profile is valid under the same rules in the wizard and compiler.
export interface RoAManualClient {
  firstName: string;
  lastName: string;
  email: string;
  mobile: string;
  idOrDob: string;
  advisorId: string;
}

export function completeRoAClient(value: unknown): value is RoAManualClient {
  if (!value || typeof value !== 'object') return false;
  const fields = value as Partial<RoAManualClient>;
  return (
    [fields.firstName, fields.lastName, fields.mobile, fields.idOrDob, fields.advisorId].every(
      (part) => typeof part === 'string' && part.trim().length > 0,
    ) &&
    typeof fields.email === 'string' &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email.trim())
  );
}
