/**
 * The policy form's input for a `beneficiary_table` field: one row per
 * beneficiary, with a name, a relationship and a share of the benefit, and
 * an ID number when the structure captures one (`idNumber`, a field setting).
 *
 * Rows are kept as typed while the form is open, blank ones included, and
 * cleaned when the policy is saved (`cleanBeneficiaryValues`). A policy whose
 * beneficiaries were written as text shows that text until rows replace it.
 */
import { Plus, X } from 'lucide-react';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { NumberInputField } from '../../ui/number-input';
import { Label } from '../../ui/label';
import {
  formatShare,
  parseBeneficiaries,
  totalShare,
  type BeneficiaryRow,
} from '@/shared/beneficiaries';

interface BeneficiaryTableInputProps {
  id: string;
  label: string;
  required?: boolean;
  value: unknown;
  error?: string;
  onChange: (rows: BeneficiaryRow[]) => void;
  /** Capture each beneficiary's ID number. */
  idNumber?: boolean;
}

const BLANK: BeneficiaryRow = { name: '', relationship: '', share: null };

/** The rows as typed, blank ones included, so a new row stays on screen. */
function rowsOf(value: unknown): BeneficiaryRow[] {
  if (!Array.isArray(value)) return parseBeneficiaries(value).rows;
  return value.map((item) => {
    const record = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const share = record.share;
    const row: BeneficiaryRow = {
      name: typeof record.name === 'string' ? record.name : '',
      relationship: typeof record.relationship === 'string' ? record.relationship : '',
      share: typeof share === 'number' && Number.isFinite(share) ? share : null,
    };
    if (typeof record.idNumber === 'string') row.idNumber = record.idNumber;
    return row;
  });
}

export function BeneficiaryTableInput({
  id,
  label,
  required,
  value,
  error,
  onChange,
  idNumber = false,
}: BeneficiaryTableInputProps) {
  const rows = rowsOf(value);
  // A row that already has an ID number keeps showing it, setting or not.
  const withId = idNumber || rows.some((row) => !!row.idNumber);
  const columns = withId
    ? 'sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_6rem_2rem]'
    : 'sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_6rem_2rem]';
  const text = Array.isArray(value) ? '' : parseBeneficiaries(value).text;
  const total = totalShare(rows);

  const update = (index: number, patch: Partial<BeneficiaryRow>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <div role="group" aria-labelledby={`${id}-label`} className="space-y-2 md:col-span-2">
      <Label id={`${id}-label`} htmlFor={rows.length > 0 ? `${id}-name-0` : undefined}>
        {label}
        {required && <span className="ml-1 text-red-500">*</span>}
      </Label>

      {text && (
        <div className="rounded-md border border-nw-line bg-nw-paper px-3 py-2 text-sm">
          <p className="ds-lbl mb-1">Written as text</p>
          <p className="whitespace-pre-line break-words text-nw-text">{text}</p>
          <p className="ds-meta mt-1">Adding a beneficiary below replaces this text.</p>
        </div>
      )}

      {rows.length > 0 && (
        <div className="space-y-2">
          <div className={`hidden gap-2 sm:grid ${columns}`}>
            <span className="ds-lbl">Name</span>
            {withId && <span className="ds-lbl">ID number</span>}
            <span className="ds-lbl">Relationship</span>
            <span className="ds-lbl">Share (%)</span>
          </div>
          {rows.map((row, index) => (
            <div
              key={index}
              className={`grid grid-cols-[minmax(0,1fr)_6rem_2rem] gap-2 rounded-md border border-nw-line-soft p-2 sm:border-0 sm:p-0 ${columns}`}
            >
              <Input
                id={`${id}-name-${index}`}
                aria-label={`Beneficiary ${index + 1} name`}
                value={row.name}
                placeholder="Full name"
                onChange={(e) => update(index, { name: e.target.value })}
                className="col-span-3 sm:col-span-1"
              />
              {withId && (
                <Input
                  aria-label={`Beneficiary ${index + 1} ID number`}
                  value={row.idNumber ?? ''}
                  placeholder="ID or passport number"
                  onChange={(e) => update(index, { idNumber: e.target.value })}
                  className="col-span-3 sm:col-span-1"
                />
              )}
              <Input
                aria-label={`Beneficiary ${index + 1} relationship`}
                value={row.relationship}
                placeholder="Relationship"
                onChange={(e) => update(index, { relationship: e.target.value })}
              />
              <NumberInputField
                aria-label={`Beneficiary ${index + 1} share`}
                decimals={2}
                value={row.share === null ? '' : String(row.share)}
                placeholder="%"
                onChange={(e) =>
                  update(index, {
                    share: e.target.value === '' ? null : Number(e.target.value),
                  })
                }
                className="text-right tabular-nums"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove beneficiary ${index + 1}`}
                onClick={() => onChange(rows.filter((_, i) => i !== index))}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange([...rows, { ...BLANK }])}
        >
          <Plus className="mr-1 h-4 w-4" />
          Add beneficiary
        </Button>
        {total !== null && (
          <span
            className={`text-sm tabular-nums ${total === 100 ? 'text-nw-text-2' : 'font-semibold text-amber-700'}`}
          >
            {total === 100 ? 'Shares total 100%' : `Shares total ${formatShare(total)}, not 100%`}
          </span>
        )}
      </div>
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  );
}
