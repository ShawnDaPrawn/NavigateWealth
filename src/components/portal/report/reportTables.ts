/**
 * The portfolio schedule's tables, narrowed for a portrait page.
 *
 * The schedule sets each figure in its own column across a landscape page.
 * The report has two thirds of that width, so it keeps four columns (the
 * policy, its cover or value, what the client pays a month, and when it was
 * updated) and carries each figure over cell for cell. The report and the
 * schedule cannot disagree, because the report never recounts a figure.
 */
import type { Cell, Table } from './reportTypes';

interface Spec {
  /** The schedule columns folded into the one "cover or value" column. */
  values: string[];
  /** Put each figure's column name before it ("Life cover R3,000,000"). */
  labelled: boolean;
  valueLabel: string;
  pay: string;
}

const SPECS: Record<string, Spec> = {
  'Risk cover': {
    values: ['Life cover', 'Disability', 'Severe illness', 'Income protection'],
    labelled: true,
    valueLabel: 'Cover',
    pay: 'Premium a month',
  },
  'Medical aid': {
    values: ['Plan type', 'Hospital cover'],
    labelled: false,
    valueLabel: 'Plan',
    pay: 'Premium a month',
  },
  'Retirement policies': {
    values: ['Value today'],
    labelled: false,
    valueLabel: 'Value today',
    pay: 'You pay a month',
  },
  'Investment policies': {
    values: ['Value today'],
    labelled: false,
    valueLabel: 'Value today',
    pay: 'You pay a month',
  },
  'Other policies': {
    values: ['Kind', 'Value or cover'],
    labelled: false,
    valueLabel: 'Kind and value',
    pay: 'Premium a month',
  },
};

const DASH: Cell = { text: '–', tone: 'muted' };
const empty = (c: Cell | undefined) => !c || !c.text || c.text === '–';

function fold(row: Cell[], columns: Table['columns'], spec: Spec): Cell {
  const at = spec.values
    .map((label) => [label, row[columns.findIndex((c) => c.label === label)]] as const)
    .filter(([, cell]) => !empty(cell));
  if (at.length === 0) return DASH;
  if (spec.values.length === 1) return at[0][1]!;
  const muted = at.every(([, cell]) => cell!.tone === 'muted');
  const line = ([label, cell]: readonly [string, Cell | undefined]) =>
    [spec.labelled ? label : '', cell!.text, cell!.sub ?? ''].filter(Boolean).join(' ');
  return {
    text: at.map(line).join(spec.labelled ? '\n' : ', '),
    ...(muted ? { tone: 'muted' as const } : {}),
  };
}

/** The schedule table `table`, in four columns. A table it does not know is returned as it is. */
export function portraitTable(table: Table): Table {
  const spec = SPECS[table.title];
  if (!spec) return table;
  const col = (label: string) => table.columns.findIndex((c) => c.label === label);
  const pick = (row: Cell[], label: string): Cell => row[col(label)] ?? DASH;
  const compact = (row: Cell[]): Cell[] => [
    row[0],
    fold(row, table.columns, spec),
    pick(row, spec.pay),
    pick(row, 'Updated'),
  ];
  return {
    title: table.title,
    caption: table.caption,
    columns: [
      { label: 'Policy', width: 0.36 },
      { label: spec.valueLabel, width: 0.32, align: spec.labelled ? undefined : 'right' },
      { label: 'You pay a month', width: 0.17, align: 'right' },
      { label: 'Updated', width: 0.15 },
    ],
    rows: table.rows.map(compact),
    // "You hold" only: each section sets out what the plan needs itself.
    foot: table.foot.slice(0, 1).map(compact),
  };
}
