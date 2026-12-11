/** Who a calculation is for: a client on the system, or a person who is not. */
export interface CalculatorClient {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  idNumber?: string;
  profile?: Record<string, unknown>;
}

export type CalculatorSubject =
  { kind: 'client'; client: CalculatorClient | null } | { kind: 'new'; name: string };

export const EMPTY_SUBJECT: CalculatorSubject = { kind: 'client', client: null };

/** The name a report is prepared for; empty when nobody is named. */
export function subjectName(subject: CalculatorSubject): string {
  if (subject.kind === 'new') return subject.name.trim();
  return subject.client ? `${subject.client.firstName} ${subject.client.lastName}`.trim() : '';
}
