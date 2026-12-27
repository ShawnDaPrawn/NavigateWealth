/**
 * The policy form's input for a `fund_table` field: the date the values are
 * at, then one row per fund with its value and its share of new
 * contributions, and the units held and the unit price when the structure
 * captures them (`units`, a field setting): the value is then units times the
 * price, and can still be typed over. A fund is picked from the fund library; one that is not in
 * the library can still be named, and is shown but left out of the
 * look-through until it is added there. Blank rows are dropped on save
 * (`cleanFundValues`).
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronsUpDown, Plus, X } from 'lucide-react';

import { Button } from '../../ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '../../ui/command';
import { CurrencyInputField } from '../../ui/currency-input';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { NumberInputField } from '../../ui/number-input';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover';
import type { Fund } from '@/shared/funds/fund';
import {
  contributionTotal,
  holdingsTotal,
  parseFundHoldings,
  type FundHolding,
  type FundHoldings,
  unitsValue,
} from '@/shared/funds/holdings';
import { formatCurrencyWhole } from '@/utils/currencyFormatter';
import { fundsApi } from '@/utils/funds/fundsApi';
import { productKeys } from '@/utils/queryKeys';
import { useFundLookup } from './useFundLookup';

const EMPTY_ROW: FundHolding = { fundId: null, name: '', value: null, contribution: null };

interface FundPickerProps {
  id: string;
  holding: FundHolding;
  funds: Fund[];
  loading: boolean;
  /** The library is too big to load whole: search it on the server instead. */
  searchServer: boolean;
  onPick: (fund: { fundId: string | null; name: string }) => void;
}

function FundPicker({ id, holding, funds, loading, searchServer, onPick }: FundPickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const typed = search.trim();
  const remote = useQuery({
    queryKey: productKeys.fundSearch(typed.toLowerCase()),
    queryFn: () => fundsApi.list({ q: typed }),
    staleTime: 60 * 1000,
    enabled: searchServer && typed.length >= 2,
  });
  const found =
    searchServer && typed.length >= 2
      ? (remote.data?.funds ?? []).filter((fund) => !fund.archived)
      : funds;
  const searching = loading || (searchServer && typed.length >= 2 && remote.isLoading);
  const exact = found.some(
    (fund) => fund.name.toLowerCase() === typed.toLowerCase() || fund.isin === typed.toUpperCase(),
  );

  const pick = (fund: { fundId: string | null; name: string }) => {
    onPick(fund);
    setSearch('');
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="h-auto min-h-9 w-full justify-between whitespace-normal py-1.5 text-left font-normal"
        >
          <span
            className={`min-w-0 break-words ${holding.name ? 'text-nw-ink' : 'text-nw-text-3'}`}
          >
            {holding.name || 'Choose a fund'}
            {holding.name && !holding.fundId && (
              <span className="ds-meta block">Not in the fund library</span>
            )}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(420px,calc(100vw-2rem))] p-0" align="start">
        <Command>
          <CommandInput
            placeholder="Search the fund library"
            value={search}
            onValueChange={setSearch}
          />
          <CommandList>
            <CommandEmpty>
              {searching ? 'Loading the fund library…' : 'No fund in the library matches.'}
            </CommandEmpty>
            <CommandGroup className="max-h-[260px] overflow-auto">
              {found.map((fund) => (
                <CommandItem
                  key={fund.id}
                  value={`${fund.name} ${fund.manager ?? ''} ${fund.asisaCategory ?? ''} ${fund.isin ?? ''}`}
                  onSelect={() => pick({ fundId: fund.id, name: fund.name })}
                >
                  <Check
                    className={`mr-2 h-4 w-4 shrink-0 ${holding.fundId === fund.id ? 'opacity-100' : 'opacity-0'}`}
                    aria-hidden="true"
                  />
                  <span className="min-w-0">
                    <span className="block">{fund.name}</span>
                    {fund.asisaCategory && (
                      <span className="ds-meta block">{fund.asisaCategory}</span>
                    )}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
            {typed && !exact && (
              <CommandGroup heading="Not in the library">
                <CommandItem
                  value={`__typed__ ${typed}`}
                  onSelect={() => pick({ fundId: null, name: typed })}
                >
                  Use &ldquo;{typed}&rdquo;
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export interface FundTableInputProps {
  id: string;
  label: string;
  required?: boolean;
  value: unknown;
  error?: string;
  onChange: (value: FundHoldings) => void;
  /** Capture the units held in each fund and the unit price. */
  units?: boolean;
}

function numberOrNull(text: string): number | null {
  return text === '' ? null : Number(text);
}

export function FundTableInput({
  id,
  label,
  required,
  value,
  error,
  onChange,
  units = false,
}: FundTableInputProps) {
  const parsed = parseFundHoldings(value);
  const [rows, setRows] = useState<FundHolding[]>(() =>
    parsed.holdings.length > 0 ? parsed.holdings : [],
  );
  const [asAt, setAsAt] = useState<string>(parsed.asAt ?? '');
  const { active, truncated, isLoading, failed } = useFundLookup();

  const emit = (nextRows: FundHolding[], nextAsAt = asAt) => {
    setRows(nextRows);
    setAsAt(nextAsAt);
    onChange({ asAt: nextAsAt || null, holdings: nextRows });
  };
  const update = (index: number, patch: Partial<FundHolding>) =>
    emit(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  // A change to the units or the price works the value out again.
  const updateUnits = (index: number, patch: Pick<FundHolding, 'units' | 'unitPrice'>) => {
    const value = unitsValue({ ...rows[index], ...patch });
    update(index, value === null ? patch : { ...patch, value });
  };
  // A row that already has units keeps showing them, setting or not.
  const withUnits = units || rows.some((row) => row.units != null || row.unitPrice != null);
  const columns = withUnits
    ? 'md:grid-cols-[minmax(0,1fr)_100px_110px_140px_100px_36px]'
    : 'md:grid-cols-[minmax(0,1fr)_150px_110px_36px]';

  const total = holdingsTotal(rows);
  const contributions = contributionTotal(rows);
  const labelId = `${id}-label`;

  return (
    <div role="group" aria-labelledby={labelId} className="space-y-2 md:col-span-2">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Label id={labelId}>
          {label}
          {required && <span className="ml-1 text-red-500">*</span>}
        </Label>
        <div className="flex items-center gap-2">
          <Label htmlFor={`${id}-as-at`} className="text-xs font-normal text-nw-text-2">
            Values at
          </Label>
          <Input
            id={`${id}-as-at`}
            type="date"
            value={asAt}
            onChange={(e) => emit(rows, e.target.value)}
            className="h-8 w-[150px]"
          />
        </div>
      </div>

      {failed && (
        <p className="text-xs text-amber-800">
          The fund library could not be loaded. Funds can still be named, and will be matched once
          it is back.
        </p>
      )}

      {rows.length > 0 && (
        <div className="space-y-2">
          <div className={`hidden gap-2 text-xs font-semibold text-nw-text-2 md:grid ${columns}`}>
            <span>Fund</span>
            {withUnits && <span className="text-right">Units</span>}
            {withUnits && <span className="text-right">Unit price</span>}
            <span className="text-right">Value</span>
            <span className="text-right">New contributions</span>
            <span />
          </div>
          {rows.map((row, index) => (
            <div
              key={index}
              className={`grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_36px] gap-2 border-b border-nw-line-soft pb-2 md:border-b-0 md:pb-0 ${columns}`}
            >
              <div className="col-span-3 md:col-span-1">
                <FundPicker
                  id={`${id}-fund-${index}`}
                  holding={row}
                  funds={active}
                  loading={isLoading}
                  searchServer={truncated}
                  onPick={(fund) => update(index, fund)}
                />
              </div>
              {withUnits && (
                <div className="col-span-3 grid grid-cols-2 gap-2 md:contents">
                  <NumberInputField
                    aria-label={`Fund ${index + 1} units`}
                    decimals={4}
                    value={row.units == null ? '' : String(row.units)}
                    placeholder="Units"
                    onChange={(e) => updateUnits(index, { units: numberOrNull(e.target.value) })}
                    className="text-right tabular-nums"
                  />
                  <div className="relative">
                    <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-sm text-nw-text-3">
                      R
                    </span>
                    <NumberInputField
                      aria-label={`Fund ${index + 1} unit price`}
                      decimals={4}
                      value={row.unitPrice == null ? '' : String(row.unitPrice)}
                      placeholder="Unit price"
                      onChange={(e) =>
                        updateUnits(index, { unitPrice: numberOrNull(e.target.value) })
                      }
                      className="pl-6 text-right tabular-nums"
                    />
                  </div>
                </div>
              )}
              <CurrencyInputField
                aria-label={`Fund ${index + 1} value`}
                value={row.value === null ? '' : String(row.value)}
                placeholder="Value"
                onValueChange={(v) => update(index, { value: v ?? null })}
                className="text-right tabular-nums"
              />
              <div className="relative">
                <NumberInputField
                  aria-label={`Fund ${index + 1} share of new contributions`}
                  decimals={2}
                  value={row.contribution === null ? '' : String(row.contribution)}
                  placeholder="–"
                  onChange={(e) => update(index, { contribution: numberOrNull(e.target.value) })}
                  className="pr-7 text-right tabular-nums"
                />
                <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-sm text-nw-text-3">
                  %
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove fund ${index + 1}`}
                onClick={() => emit(rows.filter((_, i) => i !== index))}
              >
                <X className="h-4 w-4" aria-hidden="true" />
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
          onClick={() => emit([...rows, EMPTY_ROW])}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add fund
        </Button>
        {rows.length > 0 && (
          <p className="ds-meta tabular-nums" aria-live="polite">
            {total !== null ? `Total ${formatCurrencyWhole(total)}` : 'No values yet'}
            {contributions !== null && (
              <span className={Math.abs(contributions - 100) > 0.5 ? ' text-amber-800' : ''}>
                {` · New contributions ${contributions}%`}
                {Math.abs(contributions - 100) > 0.5 ? ', not 100%' : ''}
              </span>
            )}
          </p>
        )}
      </div>
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  );
}
