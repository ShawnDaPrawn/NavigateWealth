/**
 * What a Record of Advice holds.
 *
 * One shape for everybody who touches it: the adviser edits it, the assistant
 * fills it in (whichever provider's model that is), and one PDF writer draws
 * it. That is why a different provider cannot give a different document.
 *
 * Nothing here is required. An empty text or list is a part nobody has filled
 * in yet, and `gaps.ts` says which ones those are.
 */
import type { AdviceContract } from './contract.ts';
import type { SigningState } from './signing.ts';

export interface Line {
  label: string;
  value: string;
}

/** A policy or investment the client has now, from the policy register. */
export interface ExistingProduct {
  type: string;
  product: string;
  number: string;
  value: string;
  premium: string;
}

export interface RecordPerson {
  clientId: string;
  name: string;
  firstName: string;
  /** Who they are and how to reach them, from the client's file. */
  identity: Line[];
  /** Their situation: age, family, work, income. The adviser may change these. */
  facts: Line[];
  products: ExistingProduct[];
}

export interface RecordAdviser {
  userId: string;
  name: string;
  jobTitle: string;
  email: string;
}

export interface AdviceOption {
  name: string;
  detail: string;
  cost: string;
  /** Why it was recommended, or why not. */
  outcome: string;
}

/**
 * How long one text may be: the fields stop here, and the server refuses more.
 * `line` is one point of a list, or one fact about a client, and `name` is what a
 * row, a question or a product is called.
 */
export const TEXT_LENGTH = { long: 8000, answer: 4000, line: 2000, name: 300 } as const;

/** On both sides of a comparison, it says that the feature is not part of this advice. */
export const DOES_NOT_APPLY = 'Does not apply';

export interface ComparisonRow {
  feature: string;
  current: string;
  proposed: string;
}

export interface CostRow {
  item: string;
  amount: string;
}

export interface TopicAdvice {
  /** The contract's id, with a number behind it when a record has the topic twice. */
  id: string;
  /** The contract as it was when the topic was added: a later change leaves this record alone. */
  contract: AdviceContract;
  /** By question id. */
  answers: Record<string, string>;
  need: string;
  recommendation: string;
  /** The terms of what is recommended: provider, product, amount, term. */
  terms: Line[];
  reasons: string[];
  options: AdviceOption[];
  comparison: ComparisonRow[];
  risks: string[];
  costs: CostRow[];
}

/** What the client decided. `open` prints the three choices for the client to tick. */
export const DECISIONS = ['open', 'accepts', 'differs', 'declines'] as const;
export type Decision = (typeof DECISIONS)[number];

export interface RecordOverview {
  /** What the client asked for, and what was left out of the advice. */
  request: string;
  /** The advice in a few sentences, on the first page. */
  summary: string;
  circumstances: string;
  objectives: string[];
  riskProfile: string;
  /** What the adviser knows to be missing or limited, besides the open questions. */
  limits: string;
  nextSteps: string[];
}

/** An amount the assistant wrote that is in none of its sources. */
export interface FigureToCheck {
  /** The topic it stands in; null for the overview. */
  topicId: string | null;
  figure: string;
}

export interface AdviceRecordContent {
  people: RecordPerson[];
  adviser: RecordAdviser;
  overview: RecordOverview;
  topics: TopicAdvice[];
  decision: { kind: Decision; note: string };
  /** The adviser's own notes, which the assistant reads. Never printed. */
  notes: string;
  /** For the adviser to check (`figures.ts`). Never printed. */
  toCheck: FigureToCheck[];
}

export type AdviceRecordStatus = 'draft' | 'final';

/** A record as the list shows it. */
export interface AdviceRecordSummary {
  id: string;
  number: number;
  version: number;
  status: AdviceRecordStatus;
  clientId: string;
  secondClientId: string | null;
  clientNames: string[];
  adviserName: string;
  topics: string[];
  updatedAt: string;
  finalisedAt: string | null;
  /** How far its signatures are, in the list. */
  signing?: SigningState | null;
}

export interface AdviceRecord extends AdviceRecordSummary {
  /** Goes up with every save, so that two people cannot overwrite each other unseen. */
  revision: number;
  content: AdviceRecordContent;
  createdAt: string;
}

/** The reference on the document: RoA-0012. */
export const recordReference = (number: number) => `RoA-${String(number).padStart(4, '0')}`;

export function emptyOverview(): RecordOverview {
  return {
    request: '',
    summary: '',
    circumstances: '',
    objectives: [],
    riskProfile: '',
    limits: '',
    nextSteps: [],
  };
}

/** A topic nobody has filled in yet, with its contract's rows ready. */
export function emptyTopic(contract: AdviceContract, taken: readonly string[] = []): TopicAdvice {
  let id = contract.id;
  for (let n = 2; taken.includes(id); n++) id = `${contract.id}-${n}`;
  return {
    id,
    contract,
    answers: {},
    need: '',
    recommendation: '',
    terms: [],
    reasons: [],
    options: [],
    comparison: contract.compares.map((feature) => ({ feature, current: '', proposed: '' })),
    risks: [],
    costs: contract.costs.map((item) => ({ item, amount: '' })),
  };
}

export function topicsFor(contracts: readonly AdviceContract[]): TopicAdvice[] {
  const topics: TopicAdvice[] = [];
  for (const contract of contracts) {
    topics.push(
      emptyTopic(
        contract,
        topics.map(({ id }) => id),
      ),
    );
  }
  return topics;
}

/** "Thandi and Pieter van Wyk" is hard to get right from two names; both are written out. */
export const namesOf = (content: Pick<AdviceRecordContent, 'people'>): string =>
  content.people
    .map(({ name }) => name)
    .filter(Boolean)
    .join(' and ') || 'Client';
