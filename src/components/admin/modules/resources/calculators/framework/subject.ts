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

/**
 * What a calculator opens with when it is reached from another one: the
 * inputs brought across and the person they are for.
 */
export interface CalculatorCarry {
  values: Record<string, unknown>;
  subject: CalculatorSubject;
  /** The calculator the inputs came from. Empty when its own inputs are being put back. */
  fromTitle: string;
}
