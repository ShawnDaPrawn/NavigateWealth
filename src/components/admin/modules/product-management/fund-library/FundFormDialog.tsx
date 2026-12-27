/**
 * Add or change one fund in the fund library: what it is, its asset mix,
 * offshore share, annual cost and returns, and the date of the fact sheet
 * they come from and where that sheet is published. The same checks run here and in the `funds` function
 * (`parseFundInput`), so what the form accepts the server accepts.
 */
import { useEffect, useRef, useState } from 'react';

import { Button } from '../../../../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/dialog';
import { Input } from '../../../../ui/input';
import { Label } from '../../../../ui/label';
import { NumberInputField } from '../../../../ui/number-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select';
import { FormErrorBanner } from '../../../layout/page';
import {
  ASSET_CLASSES,
  ASSET_CLASS_LABEL,
  MIX_TOLERANCE,
  RETURN_PERIODS,
  RETURN_PERIOD_LABEL,
  parseFundInput,
  type AssetClass,
  type ReturnPeriod,
  type Fund,
  type FundInput,
  type FundInputErrors,
} from '@/shared/funds/fund';
import { dayLabel } from '@/shared/funds/factSheet';
import { needsLook } from './fundFormat';
import { FUND_CURRENCIES, FUND_CURRENCY_LABEL } from '@/shared/funds/identity';
import { FundsApiError, fundsApi } from '@/utils/funds/fundsApi';

type TextField =
  | 'name'
  | 'manager'
  | 'asisaCategory'
  | 'isin'
  | 'shareClass'
  | 'currency'
  | 'inceptionDate'
  | 'offshore'
  | 'annualCost'
  | 'factSheetDate'
  | 'factSheetUrl';
type FormState = Record<TextField | AssetClass | ReturnPeriod, string>;

const EMPTY: FormState = {
  name: '',
  manager: '',
  asisaCategory: '',
  isin: '',
  shareClass: '',
  currency: 'ZAR',
  inceptionDate: '',
  equity: '',
  bonds: '',
  property: '',
  cash: '',
  other: '',
  offshore: '',
  annualCost: '',
  factSheetDate: '',
  factSheetUrl: '',
  y1: '',
  y3: '',
  y5: '',
  y10: '',
  si: '',
};

const str = (value: number | string | null) => (value === null ? '' : String(value));

function stateFromFund(fund: Fund | null): FormState {
  if (!fund) return EMPTY;
  return {
    name: fund.name,
    manager: fund.manager ?? '',
    asisaCategory: fund.asisaCategory ?? '',
    isin: fund.isin ?? '',
    shareClass: fund.shareClass ?? '',
    currency: fund.currency,
    inceptionDate: fund.inceptionDate ?? '',
    equity: str(fund.mix.equity),
    bonds: str(fund.mix.bonds),
    property: str(fund.mix.property),
    cash: str(fund.mix.cash),
    other: str(fund.mix.other),
    offshore: str(fund.offshore),
    annualCost: str(fund.annualCost),
    factSheetDate: fund.factSheetDate ?? '',
    factSheetUrl: fund.factSheetUrl ?? '',
    y1: str(fund.returns.y1),
    y3: str(fund.returns.y3),
    y5: str(fund.returns.y5),
    y10: str(fund.returns.y10),
    si: str(fund.returns.si),
  };
}

/** The form's fields filled from a fund as it would be saved, keeping what the admin typed for the rest. */
function fillFromInput(state: FormState, input: FundInput): FormState {
  return {
    ...state,
    ...Object.fromEntries(ASSET_CLASSES.map((k) => [k, str(input.mix[k])])),
    ...Object.fromEntries(RETURN_PERIODS.map((k) => [k, str(input.returns[k])])),
    offshore: str(input.offshore),
    annualCost: str(input.annualCost),
    factSheetDate: input.factSheetDate ?? '',
    isin: input.isin ?? '',
    shareClass: input.shareClass ?? '',
    inceptionDate: input.inceptionDate ?? '',
  };
}

type SheetState =
  | { kind: 'idle' }
  | { kind: 'reading' }
  | { kind: 'filled'; date: string; notes: string[] }
  | { kind: 'refused'; problems: string[] }
  | { kind: 'failed'; message: string };

function rawFromState(state: FormState) {
  const blankToNull = (v: string) => (v.trim() === '' ? null : v);
  return {
    name: state.name,
    manager: state.manager,
    asisaCategory: state.asisaCategory,
    isin: blankToNull(state.isin),
    shareClass: blankToNull(state.shareClass),
    currency: state.currency,
    inceptionDate: blankToNull(state.inceptionDate),
    mix: Object.fromEntries(ASSET_CLASSES.map((k) => [k, blankToNull(state[k])])),
    offshore: blankToNull(state.offshore),
    annualCost: blankToNull(state.annualCost),
    factSheetDate: blankToNull(state.factSheetDate),
    factSheetUrl: blankToNull(state.factSheetUrl),
    returns: Object.fromEntries(RETURN_PERIODS.map((k) => [k, blankToNull(state[k])])),
  };
}

/** The asset classes typed so far, added up; null while none is. */
function typedTotal(state: FormState): number | null {
  const given = ASSET_CLASSES.map((k) => state[k]).filter((v) => v.trim() !== '');
  if (given.length === 0) return null;
  return Math.round(given.reduce((sum, v) => sum + Number(v), 0) * 100) / 100;
}

export interface FundFormDialogProps {
  open: boolean;
  /** The fund being changed; null to add one. */
  fund: Fund | null;
  isSaving: boolean;
  onClose: () => void;
  onSave: (input: FundInput, archived: boolean) => Promise<void>;
}

export function FundFormDialog({ open, fund, isSaving, onClose, onSave }: FundFormDialogProps) {
  const [state, setState] = useState<FormState>(EMPTY);
  const [errors, setErrors] = useState<FundInputErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetState>({ kind: 'idle' });
  /**
   * Counts the form's lives: it moves on when the dialog closes or opens on
   * another fund, so a fact sheet answer for the fund it was showing is dropped.
   */
  const generation = useRef(0);

  useEffect(() => {
    generation.current += 1;
    if (!open) return;
    setState(stateFromFund(fund));
    setErrors({});
    setFailure(null);
    setSheet({ kind: 'idle' });
  }, [open, fund]);

  /** Reads the saved link's fact sheet and fills the figures; the admin still saves. */
  const readSheet = async () => {
    if (!fund) return;
    const asked = ++generation.current;
    setSheet({ kind: 'reading' });
    try {
      const answer = await fundsApi.readFactSheet(fund.id);
      if (asked !== generation.current) return;
      if (!answer.input) {
        setSheet({ kind: 'refused', problems: answer.problems });
        return;
      }
      const input = answer.input;
      setState((current) => {
        const filled = fillFromInput(current, input);
        // The sheet describes the saved link. Keep later edits to individual fields.
        for (const key of Object.keys(current) as (keyof FormState)[]) {
          if (current[key] !== state[key]) filled[key] = current[key];
        }
        return filled;
      });
      setErrors({});
      setSheet({ kind: 'filled', date: input.factSheetDate ?? '', notes: answer.notes ?? [] });
    } catch (error) {
      if (asked !== generation.current) return;
      setSheet({
        kind: 'failed',
        message: error instanceof Error ? error.message : 'The fact sheet could not be read',
      });
    }
  };

  const set = (key: keyof FormState, value: string) => {
    setState((prev) => ({ ...prev, [key]: value }));
    // Typing in a field clears its message; typing in a class clears the total's too.
    setErrors((prev) => {
      const next = { ...prev };
      delete next[key];
      if ((ASSET_CLASSES as readonly string[]).includes(key)) delete next.mix;
      return next;
    });
  };

  const submit = async (archived: boolean) => {
    setFailure(null);
    const parsed = parseFundInput(rawFromState(state));
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    try {
      await onSave(parsed.value, archived);
    } catch (error) {
      if (error instanceof FundsApiError && error.code === 'DUPLICATE_FUND') {
        setErrors({ name: 'Another fund in the library already has this name' });
      } else if (error instanceof FundsApiError && error.code === 'DUPLICATE_ISIN') {
        setErrors({ isin: 'Another fund in the library already has this ISIN' });
      } else if (error instanceof FundsApiError && error.fields) {
        setErrors(error.fields);
      } else {
        setFailure(error instanceof Error ? error.message : 'The fund was not saved');
      }
    }
  };

  const total = typedTotal(state);
  const totalOff = total !== null && Math.abs(total - 100) > MIX_TOLERANCE;
  const errorCount = Object.keys(errors).length;
  const editing = fund !== null;

  const text = (
    key: 'name' | 'manager' | 'asisaCategory' | 'isin' | 'shareClass',
    label: string,
    placeholder: string,
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`fund-${key}`}>{label}</Label>
      <Input
        id={`fund-${key}`}
        value={state[key]}
        placeholder={placeholder}
        onChange={(e) => set(key, e.target.value)}
        aria-invalid={errors[key] ? true : undefined}
        aria-describedby={errors[key] ? `fund-${key}-error` : undefined}
      />
      {errors[key] && (
        <p id={`fund-${key}-error`} className="text-xs text-red-700">
          {errors[key]}
        </p>
      )}
    </div>
  );

  const percent = (
    key: AssetClass | ReturnPeriod | 'offshore' | 'annualCost',
    label: string,
    decimals = 2,
    allowNegative = false,
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`fund-${key}`}>{label}</Label>
      <div className="relative">
        <NumberInputField
          id={`fund-${key}`}
          decimals={decimals}
          allowNegative={allowNegative}
          value={state[key]}
          onChange={(e) => set(key, e.target.value)}
          className="pr-7 text-right tabular-nums"
          aria-invalid={errors[key] ? true : undefined}
          aria-describedby={errors[key] ? `fund-${key}-error` : undefined}
        />
        <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-sm text-nw-text-3">
          %
        </span>
      </div>
      {errors[key] && (
        <p id={`fund-${key}-error`} className="text-xs text-red-700">
          {errors[key]}
        </p>
      )}
    </div>
  );

  const date = (key: 'factSheetDate' | 'inceptionDate', label: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`fund-${key}`}>{label}</Label>
      <Input
        id={`fund-${key}`}
        type="date"
        value={state[key]}
        onChange={(e) => set(key, e.target.value)}
        aria-invalid={errors[key] ? true : undefined}
        aria-describedby={errors[key] ? `fund-${key}-error` : undefined}
      />
      {errors[key] && (
        <p id={`fund-${key}-error`} className="text-xs text-red-700">
          {errors[key]}
        </p>
      )}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit fund' : 'Add fund'}</DialogTitle>
          <DialogDescription>
            From the fund&rsquo;s latest fact sheet. Policies that hold the fund read its mix and
            cost from here.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(fund?.archived ?? false);
          }}
          noValidate
        >
          <FormErrorBanner count={errorCount} action="save the fund" />
          {failure && (
            <p role="alert" className="text-sm text-red-700">
              {failure}
            </p>
          )}

          <div className="space-y-3">
            {text('name', 'Fund name', 'e.g. Allan Gray Balanced Fund')}
            <div className="grid gap-3 sm:grid-cols-2">
              {text('manager', 'Manager', 'e.g. Allan Gray')}
              {text('asisaCategory', 'ASISA category', 'e.g. SA Multi-Asset High Equity')}
            </div>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.4fr)]">
              {text('isin', 'ISIN', 'e.g. ZAE000000000')}
              {text('shareClass', 'Share class', 'e.g. A')}
              <div className="space-y-1.5">
                <Label htmlFor="fund-currency">Priced in</Label>
                <Select value={state.currency} onValueChange={(value) => set('currency', value)}>
                  <SelectTrigger id="fund-currency" className="data-[size=default]:h-[35px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FUND_CURRENCIES.map((code) => (
                      <SelectItem key={code} value={code}>
                        {FUND_CURRENCY_LABEL[code]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.currency && <p className="text-xs text-red-700">{errors.currency}</p>}
              </div>
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className="ds-lbl">Asset mix</legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {ASSET_CLASSES.map((key) => (
                <div key={key}>{percent(key, ASSET_CLASS_LABEL[key])}</div>
              ))}
            </div>
            <p
              className={`text-xs tabular-nums ${totalOff || errors.mix ? 'text-red-700' : 'text-nw-text-3'}`}
              aria-live="polite"
            >
              {errors.mix ?? (total === null ? 'Should add up to 100%.' : `Adds up to ${total}%.`)}
            </p>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-3">
            {percent('offshore', 'Held offshore')}
            {percent('annualCost', 'Annual cost (TIC)', 3)}
            {date('factSheetDate', 'Fact sheet date')}
          </div>

          <fieldset className="space-y-2">
            <legend className="ds-lbl">Returns at the fact sheet date</legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {RETURN_PERIODS.map((key) => (
                <div key={key}>{percent(key, RETURN_PERIOD_LABEL[key], 2, true)}</div>
              ))}
              {date('inceptionDate', 'Inception date')}
            </div>
            <p className="text-xs text-nw-text-3">
              After fees. Beyond one year, a year on average, as the fact sheet gives them.
            </p>
          </fieldset>

          <div className="space-y-1.5">
            <Label htmlFor="fund-factSheetUrl">Fact sheet link</Label>
            <Input
              id="fund-factSheetUrl"
              type="url"
              inputMode="url"
              value={state.factSheetUrl}
              placeholder="https://"
              onChange={(e) => set('factSheetUrl', e.target.value)}
              aria-invalid={errors.factSheetUrl ? true : undefined}
              aria-describedby={errors.factSheetUrl ? 'fund-factSheetUrl-error' : undefined}
            />
            {errors.factSheetUrl ? (
              <p id="fund-factSheetUrl-error" className="text-xs text-red-700">
                {errors.factSheetUrl}
              </p>
            ) : (
              <p className="text-xs text-nw-text-3">
                Where the manager publishes this fund&rsquo;s fact sheet.
              </p>
            )}
          </div>

          {fund?.factSheetUrl && (
            <div className="space-y-2 rounded-md border border-nw-line-soft p-3">
              {fund.factSheetCheck && (
                <p
                  className={`text-xs ${needsLook(fund.factSheetCheck) ? 'text-amber-800' : 'text-nw-text-3'}`}
                >
                  {`Monthly check, ${dayLabel(fund.factSheetCheck.at.slice(0, 10))}: ${fund.factSheetCheck.note}`}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={
                    sheet.kind === 'reading' || isSaving || state.factSheetUrl !== fund.factSheetUrl
                  }
                  onClick={() => void readSheet()}
                >
                  Read from fact sheet
                </Button>
                <span className="text-xs text-nw-text-3" aria-live="polite">
                  {state.factSheetUrl !== fund.factSheetUrl
                    ? 'Save the new link first.'
                    : sheet.kind === 'reading'
                      ? 'Reading the fact sheet…'
                      : 'Fills the figures from the saved link. Nothing is saved until you save.'}
                </span>
              </div>
              {sheet.kind === 'filled' && (
                <p role="status" className="text-xs text-nw-ink">
                  {`Filled from the fact sheet dated ${sheet.date ? dayLabel(sheet.date) : 'unknown'}. Check the figures, then save.`}
                </p>
              )}
              {sheet.kind === 'filled' &&
                sheet.notes.map((note) => (
                  <p key={note} role="alert" className="text-xs text-amber-800">
                    {note}
                  </p>
                ))}
              {sheet.kind === 'refused' && (
                <div role="alert" className="text-amber-800">
                  <p className="text-xs">The fact sheet was read, but its figures were not used:</p>
                  <ul className="mt-1 list-disc pl-4 text-xs">
                    {sheet.problems.map((problem) => (
                      <li key={problem}>{problem}</li>
                    ))}
                  </ul>
                </div>
              )}
              {sheet.kind === 'failed' && (
                <p role="alert" className="text-xs text-red-700">
                  {sheet.message}
                </p>
              )}
            </div>
          )}

          <DialogFooter className="gap-2 sm:justify-between">
            {editing ? (
              <Button
                type="button"
                variant="ghost"
                disabled={isSaving}
                onClick={() => void submit(!fund.archived)}
              >
                {fund.archived ? 'Bring back' : 'Archive'}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSaving}>
                {isSaving ? 'Saving' : editing ? 'Save fund' : 'Add fund'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
