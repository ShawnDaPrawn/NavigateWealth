/**
 * The fields a Record of Advice is edited in. Each text grows with what is in
 * it, and a list takes another line with one button. None of them is required.
 */
import { useId, type ReactNode } from 'react';
import { Plus, X } from 'lucide-react';
import { TEXT_LENGTH } from '../../../../../shared/advice-records/record';
import { Input } from '../../../../ui/input';
import { Textarea } from '../../../../ui/textarea';
import { DsButton } from '../../../layout/page';

/** One line to start with: it grows with its text. */
const GROWING = 'min-h-10 py-2 leading-6';

export function FieldLabel({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <label htmlFor={id} className="text-[13px] font-semibold text-nw-text-2">
      {children}
    </label>
  );
}

export function TextField({
  label,
  value,
  onChange,
  maxLength = TEXT_LENGTH.long,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <FieldLabel id={id}>{label}</FieldLabel>
      <Textarea
        id={id}
        rows={1}
        className={GROWING}
        value={value}
        maxLength={maxLength}
        placeholder={hint}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

const replaced = <T,>(list: readonly T[], at: number, next: T) =>
  list.map((one, index) => (index === at ? next : one));
const without = <T,>(list: readonly T[], at: number) => list.filter((_, index) => index !== at);

function RemoveButton({ what, onClick }: { what: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Remove ${what}`}
      onClick={onClick}
      className="grid size-10 shrink-0 place-items-center rounded-[4px] text-nw-text-3 transition-colors hover:bg-nw-paper-2 hover:text-nw-ink"
    >
      <X className="size-4" aria-hidden="true" />
    </button>
  );
}

function AddButton({ one, onClick }: { one: string; onClick: () => void }) {
  return (
    <DsButton variant="ghost" size="sm" className="justify-self-start" onClick={onClick}>
      <Plus aria-hidden="true" />
      {`Add ${/^[aeiou]/.test(one) ? 'an' : 'a'} ${one}`}
    </DsButton>
  );
}

/** What a field holds, for the eye: the field itself carries its full name. */
const Small = ({ children, className = '' }: { children: string; className?: string }) => (
  <span aria-hidden="true" className={`text-xs text-nw-text-3 ${className}`}>
    {children}
  </span>
);

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset className="m-0 grid min-w-0 gap-1.5 border-0 p-0">
      <legend className="mb-1.5 p-0 text-[13px] font-semibold text-nw-text-2">{label}</legend>
      {children}
    </fieldset>
  );
}

/** A list of points: reasons, risks, goals, next steps. */
export function PointsField({
  label,
  one,
  values,
  maxLength = TEXT_LENGTH.line,
  onChange,
}: {
  label: string;
  /** What one of them is called: "reason". */
  one: string;
  values: readonly string[];
  maxLength?: number;
  onChange: (values: string[]) => void;
}) {
  return (
    <Group label={label}>
      {values.map((value, at) => (
        <div key={at} className="flex items-start gap-1">
          <Textarea
            rows={1}
            className={GROWING}
            aria-label={`${label}, ${at + 1}`}
            maxLength={maxLength}
            value={value}
            onChange={(event) => onChange(replaced(values, at, event.target.value))}
          />
          <RemoveButton what={`${one} ${at + 1}`} onClick={() => onChange(without(values, at))} />
        </div>
      ))}
      <AddButton one={one} onClick={() => onChange([...values, ''])} />
    </Group>
  );
}

export interface Column<Row> {
  key: keyof Row & string;
  label: string;
  /** Its share of the width, beside the others. */
  grow?: number;
}

/**
 * Rows of a few short texts: terms, costs, the comparison. On a phone each row
 * is a block with its fields under each other.
 */
export function RowsField<Row extends { [Key in keyof Row]: string }>({
  label,
  one,
  rows,
  columns,
  empty,
  onChange,
}: {
  label: string;
  one: string;
  rows: readonly Row[];
  columns: ReadonlyArray<Column<Row>>;
  empty: Row;
  onChange: (rows: Row[]) => void;
}) {
  // A name and a value explain themselves; "now" and "proposed" do not.
  const named = columns.length > 2;
  return (
    <Group label={label}>
      {named && rows.length > 0 && (
        <div className="flex gap-1.5 pr-11 max-sm:hidden">
          {columns.map((column) => (
            <span key={column.key} className="min-w-0" style={{ flex: `${column.grow ?? 1} 1 0%` }}>
              <Small>{column.label}</Small>
            </span>
          ))}
        </div>
      )}
      {rows.map((row, at) => (
        <div
          key={at}
          className="flex items-start gap-1 max-sm:rounded-[6px] max-sm:border max-sm:border-nw-line-soft max-sm:p-2"
        >
          <div className="flex min-w-0 flex-1 gap-1.5 max-sm:flex-col">
            {columns.map((column) => (
              <div
                key={column.key}
                className="grid min-w-0 gap-0.5"
                style={{ flex: `${column.grow ?? 1} 1 0%` }}
              >
                {named && <Small className="sm:hidden">{column.label}</Small>}
                <Textarea
                  rows={1}
                  className={GROWING}
                  aria-label={`${label}, ${one} ${at + 1}: ${column.label}`}
                  placeholder={named ? undefined : column.label}
                  maxLength={column.key === columns[0].key ? TEXT_LENGTH.name : 1000}
                  value={row[column.key]}
                  onChange={(event) =>
                    onChange(replaced(rows, at, { ...row, [column.key]: event.target.value }))
                  }
                />
              </div>
            ))}
          </div>
          <RemoveButton what={`${one} ${at + 1}`} onClick={() => onChange(without(rows, at))} />
        </div>
      ))}
      <AddButton one={one} onClick={() => onChange([...rows, empty])} />
    </Group>
  );
}

/** Blocks of several texts each: the products that were considered. */
export function BlocksField<Row extends { [Key in keyof Row]: string }>({
  label,
  one,
  rows,
  columns,
  empty,
  onChange,
}: {
  label: string;
  one: string;
  rows: readonly Row[];
  /** The first is the block's name. */
  columns: ReadonlyArray<Column<Row>>;
  empty: Row;
  onChange: (rows: Row[]) => void;
}) {
  const [name, ...rest] = columns;
  const set = (at: number, row: Row, key: string, value: string) =>
    onChange(replaced(rows, at, { ...row, [key]: value }));
  return (
    <Group label={label}>
      {rows.map((row, at) => (
        <div key={at} className="grid gap-1.5 rounded-[6px] border border-nw-line-soft p-2.5">
          <div className="flex items-start gap-1">
            <Input
              aria-label={`${label}, ${one} ${at + 1}: ${name.label}`}
              placeholder={name.label}
              maxLength={TEXT_LENGTH.name}
              value={row[name.key]}
              onChange={(event) => set(at, row, name.key, event.target.value)}
            />
            <RemoveButton what={`${one} ${at + 1}`} onClick={() => onChange(without(rows, at))} />
          </div>
          {rest.map((column) => (
            <div key={column.key} className="grid gap-0.5">
              <Small>{column.label}</Small>
              <Textarea
                rows={1}
                className={GROWING}
                aria-label={`${label}, ${one} ${at + 1}: ${column.label}`}
                maxLength={column.key === 'cost' ? TEXT_LENGTH.name : TEXT_LENGTH.line}
                value={row[column.key]}
                onChange={(event) => set(at, row, column.key, event.target.value)}
              />
            </div>
          ))}
        </div>
      ))}
      <AddButton one={one} onClick={() => onChange([...rows, empty])} />
    </Group>
  );
}
