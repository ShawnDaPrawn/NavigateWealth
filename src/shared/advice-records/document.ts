/**
 * The Record of Advice as a document: which parts it has, in which order, and
 * every word in them. The PDF writer only draws this.
 *
 * Who wrote the text (an adviser, or a model of either provider) is not known
 * here, so it cannot change how the document looks. What the law asks the
 * record to show is put together here, by code: the information the advice
 * rests on and the information that was missing, the products considered, the
 * comparison when something is replaced, the costs, the disclosures of each
 * contract word for word, and where a complaint goes.
 */
import { formatDate, SA_TIME } from '../formatting/format.ts';
import { recordGaps } from './gaps.ts';
import {
  namesOf,
  recordReference,
  type AdviceRecord,
  type ComparisonRow,
  type Line,
  type RecordPerson,
  type TopicAdvice,
} from './record.ts';
import {
  ABOUT_US,
  ADVISER_CONFIRMS,
  CLIENT_CONFIRMS,
  COMPARE_NOTE,
  COMPLAINTS,
  COST_NOTE,
  DECISION_WORDS,
  FIRM,
  LIMITS_NONE,
  LIMITS_OPEN,
  NOT_CONFIRMED,
  NOT_OBTAINED,
  ombudsFor,
  YOUR_RIGHTS,
  type Heading,
} from './standing.ts';

export interface DocumentColumn {
  label: string;
  width: number;
}

export type DocumentBlock =
  | { kind: 'text'; heading?: string; paragraphs: string[] }
  /** The recommendation: set apart, so it is found at a glance. */
  | { kind: 'panel'; heading: string; paragraphs: string[] }
  | { kind: 'points'; heading?: string; points: string[] }
  | { kind: 'table'; heading: string; columns: DocumentColumn[]; rows: string[][]; note?: string }
  /** Short details in two columns, or long ones with the label beside them. */
  | { kind: 'details'; heading: string; rows: Line[]; wide?: boolean }
  | { kind: 'small'; heading: string; items: Heading[] }
  /** `open`: nothing is chosen yet, and the client's answer goes beside the heading. */
  | {
      kind: 'choices';
      heading: string;
      choices: Array<{ text: string; chosen: boolean }>;
      open: boolean;
    }
  | { kind: 'signatures'; people: Array<{ role: SignerRole; name: string; as: string }> };

export type SignerRole = 'client' | 'second-client' | 'adviser';

export interface DocumentSection {
  kicker: string;
  title: string;
  /** Always on a page of its own, or on a new one once half of this one is used. */
  starts?: 'page' | 'half';
  blocks: DocumentBlock[];
}

export interface AdviceDocument {
  reference: string;
  /** "RoA-0012, version 2" */
  fullReference: string;
  clientNames: string;
  subtitle: string;
  draft: boolean;
  strip: Line[];
  summary: string[];
  glance: string[][];
  sections: DocumentSection[];
}

const has = (text: string | undefined): text is string => !!text?.trim();
const filled = (items: readonly string[]) => items.map((item) => item.trim()).filter(Boolean);
/** Text an adviser or a model wrote, in its own paragraphs. */
const paragraphs = (text: string) => filled(text.split(/\n+/));
const or = (value: string, otherwise: string) => (has(value) ? value.trim() : otherwise);

const text = (body: string, heading?: string): DocumentBlock[] =>
  has(body) ? [{ kind: 'text', heading, paragraphs: paragraphs(body) }] : [];
const points = (items: readonly string[], heading?: string): DocumentBlock[] =>
  filled(items).length > 0 ? [{ kind: 'points', heading, points: filled(items) }] : [];
const details = (heading: string, rows: readonly Line[], wide?: boolean): DocumentBlock[] => {
  const shown = rows
    .filter(({ label, value }) => has(label) && has(value))
    .map(({ label, value }) => ({ label: label.trim(), value: value.trim() }));
  return shown.length > 0 ? [{ kind: 'details', heading, rows: shown, wide }] : [];
};

function peopleSection(record: AdviceRecord): DocumentSection {
  const { people, adviser } = record.content;
  const whose = (person: RecordPerson) => (people.length > 1 ? `: ${person.name}` : '');
  return {
    kicker: 'Who this is for',
    title: people.length > 1 ? 'The two of you, and us' : 'You and us',
    blocks: [
      ...people.flatMap((person) =>
        details(`Your details${whose(person)}`, [
          { label: 'Name', value: person.name },
          ...person.identity,
        ]),
      ),
      ...details('Your adviser', [
        { label: 'Adviser', value: filled([adviser.name, adviser.jobTitle]).join(', ') },
        { label: 'Adviser’s email', value: adviser.email },
        { label: 'Provider', value: `${FIRM.legal}, registration ${FIRM.registration}` },
        { label: 'Licence', value: `Authorised financial services provider, FSP ${FIRM.fsp}` },
        { label: 'Address', value: FIRM.address },
        { label: 'Contact', value: `${FIRM.phone}, ${FIRM.email}` },
      ]),
    ],
  };
}

function situationSection(record: AdviceRecord): DocumentSection {
  const { people, overview } = record.content;
  const whose = (person: RecordPerson) => (people.length > 1 ? `: ${person.name}` : '');
  const products = people.flatMap((person): DocumentBlock[] =>
    person.products.length === 0
      ? []
      : [
          {
            kind: 'table',
            heading: `What you have now${whose(person)}`,
            columns: [
              { label: 'Type', width: 0.17 },
              { label: 'Product', width: 0.3 },
              { label: 'Number', width: 0.18 },
              { label: 'Cover or value', width: 0.19 },
              { label: 'Premium', width: 0.16 },
            ],
            rows: person.products.map((product) =>
              [product.type, product.product, product.number, product.value, product.premium].map(
                (cell) => or(cell, '–'),
              ),
            ),
          },
        ],
  );
  return {
    kicker: 'What the advice rests on',
    title: 'Your situation',
    blocks: [
      ...text(overview.request, 'What you asked us'),
      ...text(overview.circumstances, 'Where you are now'),
      ...points(overview.objectives, 'What you want to reach'),
      ...text(overview.riskProfile, 'How much risk suits you'),
      ...people.flatMap((person) =>
        details(`What we know about you${whose(person)}`, person.facts),
      ),
      ...products,
    ],
  };
}

export const COMPARISON = 'What you have now against what is proposed';
const APART = 'Not part of this comparison, because it does not apply:';
/** One line names these, so the table holds only what can be compared. */
const leftOut = ({ current, proposed }: ComparisonRow) =>
  [current, proposed].every((side) =>
    /^(does not apply|not applicable|n\/a)\.?$/i.test(side.trim()),
  );

function topicSection(topic: TopicAdvice, at: number, of: number): DocumentSection {
  const { contract } = topic;
  const answered = contract.questions
    .filter(({ id }) => has(topic.answers[id]))
    .map(({ id, label }) => ({ label, value: topic.answers[id] }));
  const options = topic.options.filter(({ name }) => has(name));
  const named = topic.comparison.filter(({ feature }) => has(feature));
  const compared = named.filter((row) => !leftOut(row));
  const apart = named.filter(leftOut).map(({ feature }) => feature.trim());
  const costs = topic.costs.filter(({ item }) => has(item));
  const blocks: DocumentBlock[] = [
    ...text(topic.need, 'What you need'),
    {
      kind: 'panel',
      heading: 'What we recommend',
      paragraphs: has(topic.recommendation)
        ? paragraphs(topic.recommendation)
        : ['This record does not contain a recommendation on this topic.'],
    },
    ...details('The terms', topic.terms),
    ...points(topic.reasons, 'Why it suits you'),
  ];
  if (options.length > 0) {
    blocks.push({
      ...{ kind: 'table', heading: 'What we considered' },
      columns: [
        { label: 'Option', width: 0.24 },
        { label: 'What it offers', width: 0.3 },
        { label: 'Cost', width: 0.16 },
        { label: 'Outcome', width: 0.3 },
      ],
      rows: options.map(({ name, detail, cost, outcome }) => [
        name.trim(),
        or(detail, '–'),
        or(cost, '–'),
        or(outcome, '–'),
      ]),
    });
  }
  if (compared.length === 0 && apart.length > 0) {
    blocks.push(...text(`${APART} ${apart.join(', ')}.`, COMPARISON));
  }
  if (compared.length > 0) {
    blocks.push({
      ...{ kind: 'table', heading: COMPARISON },
      columns: [
        { label: 'Feature', width: 0.28 },
        { label: 'What you have now', width: 0.36 },
        { label: 'What is proposed', width: 0.36 },
      ],
      rows: compared.map(({ feature, current, proposed }) => [
        feature.trim(),
        or(current, NOT_OBTAINED),
        or(proposed, NOT_OBTAINED),
      ]),
      note:
        [
          apart.length > 0 ? `${APART} ${apart.join(', ')}.` : '',
          compared.some(({ current, proposed }) => !has(current) || !has(proposed))
            ? COMPARE_NOTE
            : '',
        ]
          .filter(Boolean)
          .join(' ') || undefined,
    });
  }
  blocks.push(...points(topic.risks, 'Risks and limits'));
  if (costs.length > 0) {
    blocks.push({
      ...{ kind: 'table', heading: 'What it costs, and what we earn' },
      columns: [
        { label: 'Item', width: 0.42 },
        { label: 'Amount', width: 0.58 },
      ],
      rows: costs.map(({ item, amount }) => [item.trim(), or(amount, NOT_CONFIRMED)]),
      note: costs.some(({ amount }) => !has(amount)) ? COST_NOTE : undefined,
    });
  }
  blocks.push(
    ...details('What you told us', answered, true),
    ...points(contract.disclosures, 'Please note'),
  );
  return {
    kicker: of > 1 ? `Advice ${at + 1} of ${of}` : 'The advice',
    title: contract.title,
    starts: 'half',
    blocks,
  };
}

function limitsSection(record: AdviceRecord): DocumentSection {
  const { content } = record;
  const gaps = recordGaps(content);
  const missing = (topicId: string | null) =>
    gaps.filter((gap) => gap.topicId === topicId).map(({ label }) => label);
  const rows = [
    ['About you', missing(null)] as const,
    ...content.topics.map((topic) => [topic.contract.title, missing(topic.id)] as const),
  ].filter(([, labels]) => labels.length > 0);
  return {
    kicker: 'Limits of this advice',
    title: 'What we did not know',
    blocks: [
      { kind: 'text', paragraphs: [gaps.length > 0 ? LIMITS_OPEN : LIMITS_NONE] },
      ...text(content.overview.limits),
      ...(rows.length > 0
        ? [
            {
              ...{ kind: 'table' as const, heading: 'Still open' },
              columns: [
                { label: 'About', width: 0.34 },
                { label: 'Not known', width: 0.66 },
              ],
              rows: rows.map(([about, labels]) => [about, `${labels.join('; ')}.`]),
            },
          ]
        : []),
    ],
  };
}

function rightsSection(record: AdviceRecord): DocumentSection {
  const groups = record.content.topics.map(({ contract }) => contract.group);
  return {
    kicker: 'Good to know',
    title: 'About us, and your rights',
    blocks: [
      { kind: 'small', heading: '', items: [...ABOUT_US, ...YOUR_RIGHTS] },
      { kind: 'text', heading: 'If you have a complaint', paragraphs: [COMPLAINTS] },
      { kind: 'points', points: ombudsFor(groups) },
    ],
  };
}

function decisionSection(record: AdviceRecord): DocumentSection {
  const { content } = record;
  const { kind, note } = content.decision;
  const choices = Object.entries(DECISION_WORDS).map(([choice, { choice: words }]) => ({
    text: words,
    chosen: choice === kind,
  }));
  const warnings = Object.entries(DECISION_WORDS)
    .filter(([choice, words]) => words.note && (kind === 'open' || kind === choice))
    .map(([, words]) => words.note);
  const roles: SignerRole[] = ['client', 'second-client'];
  return {
    kicker: 'To sign',
    title: 'Your decision',
    starts: 'page',
    blocks: [
      ...points(content.overview.nextSteps, 'What happens next'),
      {
        kind: 'choices',
        heading: content.people.length > 1 ? 'We choose' : 'I choose',
        choices:
          content.people.length > 1
            ? choices.map((choice) => ({ ...choice, text: choice.text.replace(/\bI\b/g, 'We') }))
            : choices,
        open: kind === 'open',
      },
      ...text(note, 'What you decided'),
      ...(warnings.length > 0 ? [{ kind: 'text' as const, paragraphs: warnings }] : []),
      ...points(CLIENT_CONFIRMS, 'By signing I confirm'),
      {
        kind: 'signatures',
        people: content.people.slice(0, 2).map((person, at) => ({
          ...{ role: roles[at], name: person.name, as: 'Client' },
        })),
      },
      { kind: 'text', heading: 'The adviser confirms', paragraphs: [ADVISER_CONFIRMS] },
      {
        kind: 'signatures',
        people: [{ role: 'adviser', name: content.adviser.name, as: `Adviser, ${FIRM.name}` }],
      },
    ],
  };
}

const LONG_DAY: Intl.DateTimeFormatOptions = {
  ...{ day: 'numeric', month: 'long', year: 'numeric', timeZone: SA_TIME },
};

/** @param on The day on the document: today for a draft, the day it was finished for a final. */
export function adviceDocument(record: AdviceRecord, on: Date): AdviceDocument {
  const { content, status, number, version } = record;
  const reference = recordReference(number);
  const fullReference = version > 1 ? `${reference}, version ${version}` : reference;
  const topics = content.topics;
  return {
    reference,
    fullReference,
    clientNames: namesOf(content),
    subtitle: topics.map(({ contract }) => contract.title).join('  ·  '),
    draft: status === 'draft',
    strip: [
      { label: 'Reference', value: fullReference },
      { label: 'Date', value: formatDate(on, LONG_DAY) },
      { label: 'Adviser', value: or(content.adviser.name, 'Navigate Wealth') },
      { label: 'Provider', value: `${FIRM.name}, FSP ${FIRM.fsp}` },
    ],
    summary: paragraphs(content.overview.summary),
    glance: topics.map(({ contract, recommendation, terms }) => [
      contract.title,
      paragraphs(recommendation)[0] ?? 'No recommendation in this record.',
      filled(
        terms.filter(({ value }) => has(value)).map(({ label, value }) => `${label}: ${value}`),
      )
        .slice(0, 3)
        .join('\n') || '–',
    ]),
    sections: [
      situationSection(record),
      ...topics.map((topic, at) => topicSection(topic, at, topics.length)),
      limitsSection(record),
      peopleSection(record),
      rightsSection(record),
      decisionSection(record),
    ].filter(({ blocks }) => blocks.length > 0),
  };
}
