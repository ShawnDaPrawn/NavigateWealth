/**
 * The one screen every calculator opens in: what the client told us on the
 * left with the assumptions under it, the answer on the right. It renders
 * from a `CalculatorDefinition`, so a new calculator needs no screen of its
 * own.
 */
import { useId, useMemo, useRef, useState } from 'react';
import { ArrowRight, Download, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import {
  groupFields,
  restoreCalculatorValues,
  visibleFields,
  type CalculatorDefinition,
  type CalculatorField,
  type CalculatorResult,
  type CalculatorTable,
  type CalculatorValue,
  type CalculatorValues,
} from '../../../../../../shared/calculators/types';
import { CurrencyInputField } from '../../../../../ui/currency-input';
import { NumberInputField } from '../../../../../ui/number-input';
import { Label } from '../../../../../ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../../ui/select';
import { Switch } from '../../../../../ui/switch';
import { cn } from '../../../../../ui/utils';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  DsStat,
  DsStats,
  DsState,
  Notice,
  PageHeader,
} from '../../../../layout/page';
import { BackLink } from '../../components/BackLink';
import { CalculatorScenarios } from './CalculatorScenarios';
import { CalculatorSubjectCard } from './CalculatorSubject';
import { ScenarioComparisonCard } from './ScenarioComparison';
import {
  EMPTY_SUBJECT,
  subjectName,
  type CalculatorCarry,
  type CalculatorSubject,
} from './subject';
import { formatCalculatorNumber } from './format';
import { printCalculatorReport, reportDate } from './report';
import { usePrefill } from './usePrefill';

interface CalculatorWorkspaceProps {
  calculator: CalculatorDefinition<CalculatorValues>;
  onBack: () => void;
  /** Where the back link goes. "Calculators" unless this was opened from another calculator. */
  backTo?: string;
  /** Inputs and the person brought from another calculator. Read once, when the screen opens. */
  carried?: CalculatorCarry;
  /** Opens another calculator with inputs from this one's answer. Without it no hand-offs are offered. */
  onHandOff?: (
    to: string,
    values: CalculatorValues,
    from: { values: CalculatorValues; subject: CalculatorSubject },
  ) => void;
}

const TONE_CLASS = {
  neutral: '',
  ok: 'text-[color:var(--nw-success)]',
  warn: 'text-nw-warn-dark',
  bad: 'text-[color:var(--nw-danger)]',
} as const;

export function CalculatorWorkspace({
  calculator,
  onBack,
  backTo = 'Calculators',
  carried,
  onHandOff,
}: CalculatorWorkspaceProps) {
  // What was brought across, limited to the fields this calculator has.
  const broughtKeys = useMemo(
    () =>
      carried
        ? Object.keys(calculator.defaults).filter(
            (key) => carried.values[key] !== undefined && carried.fromTitle !== '',
          )
        : [],
    [calculator, carried],
  );
  const [values, setValues] = useState<CalculatorValues>(() =>
    carried ? restoreCalculatorValues(calculator, carried.values) : calculator.defaults,
  );
  const [subject, setSubject] = useState<CalculatorSubject>(carried?.subject ?? EMPTY_SUBJECT);
  const [showBrought, setShowBrought] = useState(broughtKeys.length > 0);
  const [comparing, setComparing] = useState(false);

  const problem = useMemo(() => calculator.problem(values), [calculator, values]);
  const result = useMemo<CalculatorResult | null>(
    () => (problem ? null : calculator.compute(values)),
    [calculator, values, problem],
  );

  // The calculators this answer leads to, each with what it would open with.
  const handOffs = useMemo(
    () =>
      result && onHandOff
        ? (calculator.handOffs ?? []).flatMap((handOff) => {
            const carry = handOff.carry(values, result);
            return carry ? [{ to: handOff.to, label: handOff.label, values: carry }] : [];
          })
        : [],
    [calculator, values, result, onHandOff],
  );

  const shown = visibleFields(calculator.fields, values);
  const facts = shown.filter((field) => !field.assumption);
  const assumptions = shown.filter((field) => field.assumption);
  // The inputs the adviser has set since this person was chosen. The client's
  // profile figures arrive later and must not replace any of them.
  // Figures brought from another calculator count as set: they are the point of arriving here.
  const settled = useRef(new Set<string>(carried ? Object.keys(carried.values) : []));
  const set = (key: string, value: CalculatorValue) => {
    settled.current.add(key);
    setValues((current) => ({ ...current, [key]: value }));
  };
  const changeSubject = (next: CalculatorSubject) => {
    const sameClient =
      next.kind === 'client' && subject.kind === 'client' && next.client?.id === subject.client?.id;
    if (!sameClient) {
      settled.current.clear();
      // Another person's scenarios are not this comparison.
      setComparing(false);
      // Nor are a client's figures the next person's: where the next profile
      // is silent, the screen goes back to the starting figures.
      if (subject.kind === 'client' && subject.client) {
        setValues(calculator.defaults);
        setShowBrought(false);
      }
    }
    setSubject(next);
  };
  const openScenario = (inputs: Record<string, unknown>) => {
    // A scenario is the whole set of inputs: nothing from the profile goes over it.
    for (const key of Object.keys(calculator.defaults)) settled.current.add(key);
    setValues(restoreCalculatorValues(calculator, inputs));
  };
  const client = subject.kind === 'client' ? subject.client : null;
  const prefill = usePrefill(calculator, client, (profile) => {
    const taken = Object.fromEntries(
      Object.entries(profile).filter(([key]) => !settled.current.has(key)),
    );
    setValues((current) => ({ ...current, ...taken }) as CalculatorValues);
    return Object.keys(taken);
  });

  // Back to where this person started: the starting figures, with the
  // client's own filled in over them again.
  const reset = () => {
    settled.current.clear();
    setValues(calculator.defaults);
    setShowBrought(false);
    prefill.reapply();
  };

  const download = () => {
    if (!result) return;
    const opened = printCalculatorReport({
      calculator,
      values,
      result,
      subjectName: subjectName(subject),
      preparedOn: reportDate(new Date()),
    });
    if (opened) toast.info('Choose "Save as PDF" in the print window.');
    else toast.error('The report window was blocked. Allow pop-ups for this site and try again.');
  };

  return (
    <div className="flex flex-col gap-4">
      <BackLink label={`Back to ${backTo}`} onClick={onBack} />
      <PageHeader
        title={calculator.title}
        description={calculator.summary}
        actions={
          <>
            <DsButton onClick={reset}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Reset
            </DsButton>
            <DsButton variant="primary" disabled={!result} onClick={download}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Download PDF
            </DsButton>
          </>
        }
      />

      <div className="ds-split">
        <div className="flex w-full flex-col gap-5 lg:w-[380px] lg:flex-none">
          <CalculatorSubjectCard subject={subject} onChange={changeSubject} />
          {showBrought && carried && (
            <Notice title={`Brought from ${carried.fromTitle}:`}>
              {calculator.fields
                .filter((field) => broughtKeys.includes(field.key))
                .map((field) => field.label)
                .join(', ')}
              . The rest are this calculator&apos;s own starting figures.
            </Notice>
          )}
          {prefill.status === 'loading' && (
            <p className="ds-meta" role="status">
              Loading the client&apos;s figures
            </p>
          )}
          {prefill.status === 'filled' && prefill.fields.length > 0 && (
            <Notice title="Filled from the client's profile:">
              {prefill.fields.join(', ')}. Check each figure before relying on it.
            </Notice>
          )}
          {prefill.status === 'filled' && prefill.found === 0 && (
            <Notice title="Nothing on the client's profile to fill in.">
              Enter the figures below.
            </Notice>
          )}
          {prefill.status === 'error' && (
            <Notice
              kind="error"
              title="The client's figures could not be loaded."
              action={
                <DsButton size="sm" onClick={prefill.retry}>
                  Try again
                </DsButton>
              }
            >
              You can still enter them below.
            </Notice>
          )}
          <FieldCard title="Inputs" fields={facts} values={values} onChange={set} />
          {assumptions.length > 0 && (
            <FieldCard title="Assumptions" fields={assumptions} values={values} onChange={set} />
          )}
          {client && (
            <CalculatorScenarios
              key={client.id}
              calculatorId={calculator.id}
              clientId={client.id}
              values={problem ? null : values}
              onLoad={openScenario}
              onCompare={() => setComparing(true)}
            />
          )}
        </div>

        <div className="fill flex flex-col gap-5">
          {comparing && client && (
            <ScenarioComparisonCard
              calculator={calculator}
              clientId={client.id}
              onClose={() => setComparing(false)}
            />
          )}
          {result ? (
            <>
              <DsCard>
                <DsCardBody>
                  {/* Only the answer is announced: the tables under it change
                      on every keystroke and would be re-read row by row. */}
                  <p className="text-[15px] leading-relaxed text-nw-ink" aria-live="polite">
                    {result.headline}
                  </p>
                </DsCardBody>
              </DsCard>

              {/* One figure a row on a phone: two a row clips a seven-figure rand amount. */}
              <DsStats className="max-sm:flex max-sm:flex-col">
                {result.figures.map((figure) => (
                  <DsStat
                    key={figure.label}
                    label={figure.label}
                    value={
                      <span className={TONE_CLASS[figure.tone ?? 'neutral']}>
                        {formatCalculatorNumber(figure.value, figure.format)}
                      </span>
                    }
                    meta={figure.meta}
                  />
                ))}
              </DsStats>

              {result.tables.map((table) => (
                <ResultTable key={table.title} table={table} />
              ))}

              <DsCard>
                <DsCardHead title="How this is worked out" />
                <DsCardBody>
                  <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-nw-text-2">
                    {result.notes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </DsCardBody>
              </DsCard>

              {handOffs.length > 0 && (
                <DsCard>
                  <DsCardHead title="Take this further" />
                  <DsCardBody className="flex flex-col items-start gap-2">
                    {handOffs.map((handOff) => (
                      <DsButton
                        key={`${handOff.to} ${handOff.label}`}
                        // A step is a sentence: it wraps inside the card on a phone (§8.6).
                        className="h-auto min-h-9 max-w-full whitespace-normal py-1.5 text-left"
                        onClick={() => onHandOff?.(handOff.to, handOff.values, { values, subject })}
                      >
                        {handOff.label}
                        <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                      </DsButton>
                    ))}
                  </DsCardBody>
                </DsCard>
              )}
            </>
          ) : (
            <DsCard>
              <div aria-live="polite">
                <DsState title="Check the inputs">{problem}</DsState>
              </div>
            </DsCard>
          )}
        </div>
      </div>
    </div>
  );
}

function FieldCard({
  title,
  fields,
  values,
  onChange,
}: {
  title: string;
  fields: ReadonlyArray<CalculatorField>;
  values: CalculatorValues;
  onChange: (key: string, value: CalculatorValue) => void;
}) {
  return (
    <DsCard>
      <DsCardHead title={title} />
      <DsCardBody className="flex flex-col gap-4">
        {groupFields(fields).map((run) => {
          const controls = run.fields.map((field) => (
            <FieldControl
              key={field.key}
              field={field}
              value={values[field.key]}
              onChange={(value) => onChange(field.key, value)}
            />
          ));
          // A rule between runs, so a field after a group never reads as part of it.
          const runClass =
            'flex min-w-0 flex-col gap-4 border-t border-nw-line-soft pt-4 first:border-0 first:pt-0';
          return run.group ? (
            <fieldset key={run.fields[0].key} className={runClass}>
              <legend className="ds-lbl float-left w-full">{run.group}</legend>
              {controls}
            </fieldset>
          ) : (
            <div key={run.fields[0].key} className={runClass}>
              {controls}
            </div>
          );
        })}
      </DsCardBody>
    </DsCard>
  );
}

function FieldControl({
  field,
  value,
  onChange,
}: {
  field: CalculatorField;
  value: CalculatorValue;
  onChange: (value: CalculatorValue) => void;
}) {
  const id = useId();
  const helpId = field.help ? `${id}-help` : undefined;
  const unit = field.kind === 'percent' ? '%' : field.unit;

  if (field.kind === 'toggle') {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor={id}>{field.label}</Label>
          <Switch
            id={id}
            aria-describedby={helpId}
            checked={value === true}
            onCheckedChange={onChange}
          />
        </div>
        {field.help && (
          <p id={helpId} className="ds-meta">
            {field.help}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{field.label}</Label>
      {field.kind === 'select' ? (
        <Select value={String(value)} onValueChange={onChange}>
          <SelectTrigger id={id} aria-describedby={helpId}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(field.options ?? []).map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : field.kind === 'currency' ? (
        <CurrencyInputField
          id={id}
          aria-describedby={helpId}
          value={typeof value === 'number' ? value : 0}
          onValueChange={(next) => onChange(next ?? 0)}
        />
      ) : (
        <div className="flex items-center gap-2">
          <NumberInputField
            id={id}
            aria-describedby={helpId}
            decimals={field.kind === 'percent' ? 2 : (field.decimals ?? 0)}
            // A return or an inflation rate can be negative; a count cannot.
            allowNegative={field.kind === 'percent'}
            value={typeof value === 'number' ? value : 0}
            onValueChange={(next) => onChange(next ?? 0)}
          />
          {unit && <span className="shrink-0 text-sm text-nw-text-3">{unit}</span>}
        </div>
      )}
      {field.help && (
        <p id={helpId} className="ds-meta">
          {field.help}
        </p>
      )}
    </div>
  );
}

function ResultTable({ table }: { table: CalculatorTable }) {
  return (
    <DsCard>
      <DsCardHead title={table.title} />
      <div className="max-h-[480px] overflow-auto">
        <table
          className={cn(
            'w-full border-collapse text-sm',
            // Two columns fit a phone; more scroll inside the card (§8.6).
            table.columns.length === 3 && 'min-w-[420px]',
            table.columns.length > 3 && 'min-w-[560px]',
          )}
        >
          <thead className="sticky top-0 bg-white">
            <tr>
              {table.columns.map((column, index) => (
                <th
                  key={column.label}
                  scope="col"
                  className={cn(
                    'border-b border-nw-line px-4 py-2.5 text-xs font-semibold text-nw-text-3',
                    index === 0 ? 'text-left' : 'text-right',
                  )}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, rowIndex) => (
              <tr key={rowIndex} className="border-b border-nw-line-soft last:border-0">
                {row.map((cell, index) => {
                  const format = table.columns[index]?.format;
                  return (
                    <td
                      key={index}
                      className={cn(
                        'px-4 py-2 tabular-nums text-nw-ink',
                        index === 0 ? 'text-left' : 'whitespace-nowrap text-right',
                      )}
                    >
                      {typeof cell === 'number' && format
                        ? formatCalculatorNumber(cell, format)
                        : cell}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </DsCard>
  );
}
