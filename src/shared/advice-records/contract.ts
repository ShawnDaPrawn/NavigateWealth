/**
 * An advice contract: what a Record of Advice has to ask, explain, cost,
 * compare and disclose for one kind of advice.
 *
 * NOTHING IN A CONTRACT IS REQUIRED. There is no required field, no required
 * file and nothing that stops a record from being finished. A question with no
 * answer is a gap: the adviser sees it while there is time to fill it, and if
 * it stays open the record tells the client what was not known and what that
 * means for the advice (General Code of Conduct, s8(4)). That is both quicker
 * and more honest than a form that will not submit.
 *
 * The wording lives in `contracts/`. A super admin may change a contract in
 * the admin; the changed copy is stored and used in its place.
 */

export const ADVICE_GROUPS = [
  'Risk cover',
  'Investments',
  'Retirement',
  'Health',
  'Business',
  'Estate and reviews',
] as const;

export type AdviceGroup = (typeof ADVICE_GROUPS)[number];

export interface AdviceQuestion {
  id: string;
  /** What the record prints beside the answer: "Smoker status". */
  label: string;
  /** What the adviser is asked. */
  ask: string;
}

export interface AdviceContract {
  id: string;
  group: AdviceGroup;
  title: string;
  /** One line under the title where a topic is picked. */
  about: string;
  /** What the adviser has to know. Each answer is printed; each open one is a gap. */
  questions: AdviceQuestion[];
  /** What the written advice has to explain. */
  covers: string[];
  /**
   * For advice that replaces or changes something the client already has: the
   * rows in which the two are set side by side (General Code s8(1)(d) and
   * s9(1)(d)). Empty for new advice.
   */
  compares: string[];
  /** The amounts the client is told (General Code s7). */
  costs: string[];
  /** Printed as they stand. */
  disclosures: string[];
  /** Files that fill in most of the answers by themselves. */
  documents: string[];
  /** The rules the contract follows. Shown to staff. */
  rules: string[];
}

/** A contract as a super admin sees it. */
export interface ContractEntry {
  contract: AdviceContract;
  /** Goes up with every change; 0 for one that was never changed. */
  version: number;
  /** `library`: as it came. `changed`: the practice's wording of it. `own`: added here. */
  from: 'library' | 'changed' | 'own';
  /** Not offered for new records. */
  hidden: boolean;
}

export const question = (id: string, label: string, ask: string): AdviceQuestion => ({
  id,
  label,
  ask,
});
