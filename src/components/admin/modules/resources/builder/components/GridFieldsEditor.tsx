/**
 * The inspector's editor for a details grid: how many questions sit on a row,
 * and each question's label, where its answer comes from, whether it is
 * required, whether it is answered at length, and its place in the grid.
 *
 * An answer is either typed on the form and saved under the field's key, or
 * filled from the client record (a key from `@/shared/product-keys`). A
 * question added here gets a key made from its label when the label is first
 * left, never as it is typed. A key is never changed by editing a label: a
 * form already sent out keeps its answers where they are. A saved question
 * without a key keeps answering under `field_<block>_<position>`, which its
 * answers, and any show when rule about it, already use.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import { ALL_PRODUCT_KEYS } from '@/shared/product-keys';
import { answerLines } from '@/shared/forms/longAnswer';
import { DsButton, DsCount, DsSegmented } from '../../../../layout/page';
import { Input } from '../../../../../ui/input';
import { NumberInputField } from '../../../../../ui/number-input';
import { cn } from '../../../../../ui/utils';
import { clampPairs } from '../../components/formSheetValues';
import type { FieldGridData, FieldGridItem, FormBlock } from '../types';
import { cleanKey, isRecordKey, keyForLabel, moveField, pinKeys } from '../gridFields';
import { KeySelector } from './KeySelector';

interface GridFieldsEditorProps {
  block: FormBlock;
  onChange: (key: string | Record<string, unknown>, value?: unknown) => void;
}

const PER_ROW = [
  { value: '1', label: '1' },
  { value: '2', label: '2' },
  { value: '3', label: '3' },
  { value: '4', label: '4' },
] as const;

type PerRow = (typeof PER_ROW)[number]['value'];

/** Lines a question gets when it is first made a long answer. */
const LONG_ANSWER_LINES = 4;

const recordName = (key: string | undefined) =>
  ALL_PRODUCT_KEYS.find((candidate) => candidate.id === key)?.name;

export function GridFieldsEditor({ block, onChange }: GridFieldsEditorProps) {
  const data = block.data as FieldGridData;
  const fields = data.fields ?? [];
  const list = useRef<HTMLOListElement>(null);
  /**
   * The controls to try focusing after the next render, first that is enabled:
   * a moved question keeps focus on its move button, or the other one once it
   * reaches the top or bottom.
   */
  const focusNext = useRef<string[]>([]);
  /** Positions of questions added here that have no key yet. */
  const fresh = useRef(new Set<number>());

  useEffect(() => {
    if (focusNext.current.length === 0) return;
    const target = focusNext.current
      .map((selector) => list.current?.querySelector<HTMLElement>(selector))
      .find((el) => el && !(el as HTMLButtonElement).disabled);
    target?.focus();
    focusNext.current = [];
  });

  const control = (row: number, name: 'label' | 'up' | 'down') =>
    `[data-row="${row}"] [data-control="${name}"]`;
  const save = (next: FieldGridItem[]) => onChange('fields', next);
  const patch = (index: number, change: Partial<FieldGridItem>) =>
    save(fields.map((field, i) => (i === index ? { ...field, ...change } : field)));

  const move = (index: number, to: number, pressed: 'up' | 'down') => {
    focusNext.current = [control(to, pressed), control(to, pressed === 'up' ? 'down' : 'up')];
    const pinned = pinKeys(fields, block.id, fresh.current);
    fresh.current = new Set(
      [...fresh.current].map((i) => (i === index ? to : i === to ? index : i)),
    );
    save(moveField(pinned, index, to));
  };
  const remove = (index: number) => {
    const next = pinKeys(fields, block.id, fresh.current).filter((_, i) => i !== index);
    fresh.current = new Set(
      [...fresh.current].filter((i) => i !== index).map((i) => (i > index ? i - 1 : i)),
    );
    focusNext.current = next.length ? [control(Math.min(index, next.length - 1), 'label')] : [];
    save(next);
  };
  const add = () => {
    fresh.current.add(fields.length);
    focusNext.current = [control(fields.length, 'label')];
    save([...fields, { label: '' }]);
  };

  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-nw-text-2">Questions per row</p>
        <DsSegmented<PerRow>
          label="Questions per row"
          value={String(clampPairs(data.columns)) as PerRow}
          onChange={(value) => onChange('columns', Number(value))}
          options={PER_ROW}
        />
      </div>

      <section aria-labelledby={`${block.id}-questions`} className="space-y-2">
        <h3
          id={`${block.id}-questions`}
          className="flex items-center gap-2 text-xs font-medium text-nw-text-2"
        >
          Questions <DsCount>{fields.length}</DsCount>
        </h3>
        {fields.length === 0 && (
          <p className="text-sm text-nw-text-3">No questions yet. Add the first one below.</p>
        )}
        <ol ref={list} className="space-y-2">
          {fields.map((field, index) => (
            <FieldRow
              key={index}
              index={index}
              field={field}
              last={index === fields.length - 1}
              onLabel={(label) => patch(index, { label })}
              fallbackKey={fresh.current.has(index) ? undefined : `field_${block.id}_${index}`}
              onLeaveLabel={() => {
                if (!fresh.current.has(index) || field.key?.trim()) return;
                const key = keyForLabel(fields, index);
                if (!key) return;
                fresh.current.delete(index);
                patch(index, { key });
              }}
              onKey={(key) => patch(index, { key: key || undefined })}
              onRecordKey={(key) =>
                patch(index, {
                  key,
                  label: field.label.trim() ? field.label : (recordName(key) ?? ''),
                })
              }
              onTypeInstead={() => patch(index, { key: keyForLabel(fields, index) })}
              onRequired={(required) => patch(index, { required })}
              onLines={(lines) => patch(index, { lines })}
              onMove={(to, control) => move(index, to, control)}
              onRemove={() => remove(index)}
            />
          ))}
        </ol>
        <DsButton size="sm" onClick={add}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add a question
        </DsButton>
      </section>
    </div>
  );
}

interface FieldRowProps {
  index: number;
  field: FieldGridItem;
  /** The key a saved question without one answers under. */
  fallbackKey?: string;
  last: boolean;
  onLabel: (label: string) => void;
  onLeaveLabel: () => void;
  onKey: (key: string) => void;
  onRecordKey: (key: string) => void;
  onTypeInstead: () => void;
  onRequired: (required: boolean) => void;
  /** Lines of writing space for a long answer; undefined for a short one. */
  onLines: (lines: number | undefined) => void;
  onMove: (to: number, control: 'up' | 'down') => void;
  onRemove: () => void;
}

function FieldRow({
  index,
  field,
  fallbackKey,
  last,
  onLabel,
  onLeaveLabel,
  onKey,
  onRecordKey,
  onTypeInstead,
  onRequired,
  onLines,
  onMove,
  onRemove,
}: FieldRowProps) {
  const n = index + 1;
  const lines = answerLines(field);
  const fromRecord = isRecordKey(field.key);
  const icon = 'w-8 shrink-0 px-0';

  return (
    <li data-row={index} className="space-y-2.5 rounded-md border border-nw-line bg-nw-paper p-3">
      <div className="flex items-center gap-2">
        <span className="w-4 shrink-0 text-xs font-semibold tabular-nums text-nw-text-3">{n}</span>
        <Input
          data-control="label"
          aria-label={`Question ${n}`}
          value={field.label}
          placeholder="Question, for example Full name"
          onChange={(event) => onLabel(event.target.value)}
          onBlur={onLeaveLabel}
          className="h-8 min-w-0 flex-1 text-sm"
        />
      </div>

      <div className="space-y-1.5 pl-6">
        {fromRecord ? (
          <>
            <Hint>Filled from the client record</Hint>
            <KeySelector
              value={field.key}
              onChange={onRecordKey}
              className="h-8 text-xs"
              placeholder="Fill from the client record"
            />
            <button
              type="button"
              onClick={onTypeInstead}
              className="text-xs font-medium text-nw-violet hover:underline"
            >
              Type the answer instead
            </button>
          </>
        ) : (
          <>
            <label className="flex items-center gap-2">
              <Hint>Answer saved as</Hint>
              <Input
                aria-label={`Answer key for question ${n}`}
                value={field.key ?? ''}
                placeholder={fallbackKey ?? 'Made from the question'}
                onChange={(event) => onKey(cleanKey(event.target.value))}
                className="h-7 min-w-0 flex-1 font-mono text-xs"
              />
            </label>
            <KeySelector
              value=""
              onChange={onRecordKey}
              className="h-8 text-xs"
              placeholder="Fill from the client record"
            />
          </>
        )}
      </div>

      <div className="flex h-7 items-center gap-2 pl-6">
        <label className="flex items-center gap-2 text-xs text-nw-text">
          <input
            type="checkbox"
            checked={lines > 1}
            onChange={(event) => onLines(event.target.checked ? LONG_ANSWER_LINES : undefined)}
            className="h-3.5 w-3.5 accent-nw-violet"
          />
          Long answer
        </label>
        {lines > 1 && (
          <>
            <LinesInput n={n} lines={lines} onLines={onLines} />
            <Hint>lines on paper</Hint>
          </>
        )}
      </div>

      <div className="flex items-center gap-1 pl-6">
        <label className="flex items-center gap-2 text-xs text-nw-text">
          <input
            type="checkbox"
            checked={!!field.required}
            onChange={(event) => onRequired(event.target.checked)}
            className="h-3.5 w-3.5 accent-nw-violet"
          />
          Required
        </label>
        <span className="ml-auto" />
        <DsButton
          size="sm"
          variant="ghost"
          data-control="up"
          className={icon}
          disabled={index === 0}
          onClick={() => onMove(index - 1, 'up')}
          aria-label={`Move question ${n} up`}
        >
          <ChevronUp className="h-4 w-4" aria-hidden="true" />
        </DsButton>
        <DsButton
          size="sm"
          variant="ghost"
          data-control="down"
          className={icon}
          disabled={last}
          onClick={() => onMove(index + 1, 'down')}
          aria-label={`Move question ${n} down`}
        >
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </DsButton>
        <DsButton
          size="sm"
          variant="ghost"
          className={cn(icon, 'text-nw-danger hover:text-nw-danger')}
          onClick={onRemove}
          aria-label={`Remove question ${n}`}
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </DsButton>
      </div>
    </li>
  );
}

/**
 * How many lines a long answer has on paper. What is typed is kept as typed
 * until it is a number of lines, so "12" can be typed through "1"; leaving
 * the box shows the lines the question has.
 */
function LinesInput({
  n,
  lines,
  onLines,
}: {
  n: number;
  lines: number;
  onLines: (lines: number) => void;
}) {
  // "12" is typed through "1", which is not yet a number of lines, so a figure
  // under 2 is left in the box unsaved. Leaving the box on one remounts it,
  // which puts the saved figure back.
  const [round, setRound] = useState(0);
  return (
    <NumberInputField
      key={round}
      aria-label={`Lines for question ${n}`}
      title="Lines of writing space on the printed form"
      value={lines}
      onValueChange={(value) => {
        const next = answerLines({ lines: value });
        if (next > 1 && next !== lines) onLines(next);
      }}
      onBlur={(event) => {
        if (answerLines({ lines: event.currentTarget.value }) !== lines) setRound((r) => r + 1);
      }}
      className="h-7 w-14 shrink-0 px-1.5 text-xs tabular-nums"
    />
  );
}

const Hint = ({ children }: { children: ReactNode }) => (
  <span className="shrink-0 text-xs text-nw-text-3">{children}</span>
);
