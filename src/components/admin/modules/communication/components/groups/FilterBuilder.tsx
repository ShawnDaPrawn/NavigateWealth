import { Plus, Trash2 } from 'lucide-react';
import { Button } from '../../../../../ui/button';
import { NumberInputField } from '../../../../../ui/number-input';
import { CurrencyInputField } from '../../../../../ui/currency-input';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../../../../ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../../ui/select';
import { Badge } from '../../../../../ui/badge';
import { Separator } from '../../../../../ui/separator';
import { GroupFilterConfig } from '../../types';
import { Provider, PRODUCT_CATEGORIES } from '../../../product-management';
import {
  MARITAL_STATUS_OPTIONS,
  EMPLOYMENT_STATUS_OPTIONS,
  GENDER_OPTIONS,
  COUNTRY_OPTIONS,
  OCCUPATION_OPTIONS,
} from './constants';

type RangeRow = { min?: number; max?: number };
type Row = RangeRow | { provider?: string; type?: string };
type RangeField =
  | 'netWorthFilters'
  | 'ageFilters'
  | 'incomeFilters'
  | 'dependantCountFilters'
  | 'retirementAgeFilters';
type RowField = RangeField | 'productFilters';

/** 'all' stands for "Any provider" and "Any type" in the two lists. */
const chosen = (value: string) => (value === 'all' ? undefined : value);

interface FilterBuilderProps {
  filterConfig: GroupFilterConfig;
  onChange: (config: GroupFilterConfig) => void;
  providers: Provider[];
}

export function FilterBuilder({ filterConfig, onChange, providers }: FilterBuilderProps) {
  // Helper to get categories for a selected provider
  const getCategoriesForProvider = (providerId?: string) => {
    if (!providerId || providerId === 'all') return PRODUCT_CATEGORIES;
    const provider = providers.find((p) => p.id === providerId || p.name === providerId);
    if (!provider) return PRODUCT_CATEGORIES;
    return PRODUCT_CATEGORIES.filter((c) => provider.categoryIds.includes(c.id));
  };

  const setRows = (field: RowField, rows: Row[]) => onChange({ ...filterConfig, [field]: rows });
  const addRow = (field: RowField) => setRows(field, [...(filterConfig[field] ?? []), {}]);

  /**
   * Change one row, or drop it once nothing is left in it. The rows are copied:
   * the ones that came in still belong to the group as it was saved.
   */
  const changeRow = (field: RowField, index: number, change: Row) => {
    const rows = (filterConfig[field] ?? []).map((row, i) =>
      i === index ? { ...row, ...change } : row,
    );
    const isEmpty = Object.values(rows[index]).every((value) => value === undefined);
    setRows(field, isEmpty ? rows.filter((_, i) => i !== index) : rows);
  };
  const removeRow = (field: RowField, index: number) =>
    setRows(
      field,
      (filterConfig[field] ?? []).filter((_, i) => i !== index),
    );

  const rangeProps = (field: RangeField) => ({
    rows: filterConfig[field] ?? [],
    onAdd: () => addRow(field),
    onChange: (index: number, change: RangeRow) => changeRow(field, index, change),
    onRemove: (index: number) => removeRow(field, index),
  });

  // --- Status Filters ---
  const toggleStatusFilter = (
    field:
      | 'maritalStatusFilters'
      | 'employmentStatusFilters'
      | 'genderFilters'
      | 'countryFilters'
      | 'occupationFilters',
    value: string,
  ) => {
    const current = filterConfig[field] || [];
    let updated;
    if (current.includes(value)) {
      updated = current.filter((v) => v !== value);
    } else {
      updated = [...current, value];
    }
    onChange({ ...filterConfig, [field]: updated });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Filter rules</CardTitle>
        <CardDescription>
          Clients matching these rules will be automatically included.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-8">
        {/* Product Filters */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-medium">Product requirements</h4>
            <Button variant="outline" size="sm" onClick={() => addRow('productFilters')}>
              <Plus className="h-3 w-3 mr-1" /> Add rule
            </Button>
          </div>

          {(filterConfig.productFilters || []).length === 0 && (
            <p className="text-sm text-muted-foreground italic bg-muted/10 p-2 rounded border border-dashed">
              No product filters applied. (Clients with ANY products included)
            </p>
          )}

          {(filterConfig.productFilters || []).map((filter, index) => (
            <div key={index} className="flex gap-3 items-end p-3 border rounded-md bg-muted/20">
              <div className="flex-1 space-y-1">
                <label className="text-xs font-medium">Provider</label>
                <Select
                  value={filter.provider || 'all'}
                  onValueChange={(val) =>
                    changeRow('productFilters', index, { provider: chosen(val) })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Any provider" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Any provider</SelectItem>
                    {providers.map((p) => (
                      <SelectItem key={p.id} value={p.name}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex-1 space-y-1">
                <label className="text-xs font-medium">Product type</label>
                <Select
                  value={filter.type || 'all'}
                  onValueChange={(val) => changeRow('productFilters', index, { type: chosen(val) })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Any type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Any type</SelectItem>
                    {getCategoriesForProvider(filter.provider).map((cat) => (
                      <SelectItem key={cat.id} value={cat.id}>
                        {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => removeRow('productFilters', index)}
                aria-label="Remove product filter"
              >
                <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
              </Button>
            </div>
          ))}
        </div>

        <Separator />

        <RangeRules
          title="Net worth range"
          name="net worth"
          label={(end) => `${end} (R)`}
          placeholder={(end) => `${end} (R)`}
          input="money"
          allowNegative
          {...rangeProps('netWorthFilters')}
        />

        <Separator />

        <RangeRules
          title="Age range"
          name="age"
          label={(end) => `${end} age`}
          {...rangeProps('ageFilters')}
        />

        <Separator />

        {/* Additional Demographics */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-3">
            <h4 className="text-sm font-medium">Marital status</h4>
            <div className="flex flex-wrap gap-2">
              {MARITAL_STATUS_OPTIONS.map((status) => (
                <Badge
                  key={status}
                  variant={
                    filterConfig.maritalStatusFilters?.includes(status) ? 'default' : 'outline'
                  }
                  className="cursor-pointer hover:bg-primary/90 hover:text-primary-foreground"
                  onClick={() => toggleStatusFilter('maritalStatusFilters', status)}
                >
                  {status}
                </Badge>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <h4 className="text-sm font-medium">Employment status</h4>
            <div className="flex flex-wrap gap-2">
              {EMPLOYMENT_STATUS_OPTIONS.map((status) => (
                <Badge
                  key={status}
                  variant={
                    filterConfig.employmentStatusFilters?.includes(status) ? 'default' : 'outline'
                  }
                  className="cursor-pointer hover:bg-primary/90 hover:text-primary-foreground"
                  onClick={() => toggleStatusFilter('employmentStatusFilters', status)}
                >
                  {status}
                </Badge>
              ))}
            </div>
          </div>
        </div>

        <Separator />

        <RangeRules
          title="Monthly income range"
          name="income"
          label={(end) => `${end} (R)`}
          placeholder={(end) => `${end} income`}
          input="money"
          {...rangeProps('incomeFilters')}
        />

        <Separator />

        {/* Gender and Country Filters */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-3">
            <h4 className="text-sm font-medium">Gender</h4>
            <div className="flex flex-wrap gap-2">
              {GENDER_OPTIONS.map((gender) => (
                <Badge
                  key={gender}
                  variant={filterConfig.genderFilters?.includes(gender) ? 'default' : 'outline'}
                  className="cursor-pointer hover:bg-primary/90 hover:text-primary-foreground"
                  onClick={() => toggleStatusFilter('genderFilters', gender)}
                >
                  {gender}
                </Badge>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <h4 className="text-sm font-medium">Country</h4>
            <div className="flex flex-wrap gap-2">
              {COUNTRY_OPTIONS.map((country) => (
                <Badge
                  key={country}
                  variant={filterConfig.countryFilters?.includes(country) ? 'default' : 'outline'}
                  className="cursor-pointer hover:bg-primary/90 hover:text-primary-foreground"
                  onClick={() => toggleStatusFilter('countryFilters', country)}
                >
                  {country}
                </Badge>
              ))}
            </div>
          </div>
        </div>

        <Separator />

        {/* Occupation Filter */}
        <div className="space-y-3">
          <h4 className="text-sm font-medium">Occupation</h4>
          <div className="flex flex-wrap gap-2">
            {OCCUPATION_OPTIONS.map((occupation) => (
              <Badge
                key={occupation}
                variant={
                  filterConfig.occupationFilters?.includes(occupation) ? 'default' : 'outline'
                }
                className="cursor-pointer hover:bg-primary/90 hover:text-primary-foreground"
                onClick={() => toggleStatusFilter('occupationFilters', occupation)}
              >
                {occupation}
              </Badge>
            ))}
          </div>
        </div>

        <Separator />

        <RangeRules
          title="Number of dependants"
          name="dependant count"
          label={(end) => `${end} count`}
          placeholder={(end) => end}
          {...rangeProps('dependantCountFilters')}
        />

        <Separator />

        <RangeRules
          title="Expected retirement age"
          name="retirement age"
          label={(end) => `${end} age`}
          placeholder={(end) => end}
          {...rangeProps('retirementAgeFilters')}
        />
      </CardContent>
    </Card>
  );
}

interface RangeRulesProps {
  title: string;
  /** What the range is about, inside a sentence. */
  name: string;
  rows: RangeRow[];
  label: (end: 'Min' | 'Max') => string;
  placeholder?: (end: 'Min' | 'Max') => string;
  input?: 'number' | 'money';
  allowNegative?: boolean;
  onAdd: () => void;
  onChange: (index: number, change: RangeRow) => void;
  onRemove: (index: number) => void;
}

/** Ranges of one number, such as an age. A client in any one of them matches. */
function RangeRules({
  title,
  name,
  rows,
  input = 'number',
  allowNegative,
  ...props
}: RangeRulesProps) {
  const field = (end: 'Min' | 'Max', value: number | undefined, change: (v?: number) => void) => {
    const common = {
      value: value ?? '',
      placeholder: props.placeholder?.(end),
      onValueChange: change,
    };
    return (
      <div className="flex-1">
        <label className="text-xs font-medium">{props.label(end)}</label>
        {input === 'money' ? (
          <CurrencyInputField allowNegative={allowNegative} {...common} />
        ) : (
          <NumberInputField {...common} />
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-medium">{title} (OR logic)</h4>
        <Button variant="outline" size="sm" onClick={props.onAdd}>
          <Plus className="h-3 w-3 mr-1" /> Add range
        </Button>
      </div>

      {rows.length === 0 && (
        <p className="text-sm text-muted-foreground italic bg-muted/10 p-2 rounded border border-dashed">
          No {name} filters applied.
        </p>
      )}

      {rows.map((row, index) => (
        <div key={index} className="flex items-center gap-4 p-3 border rounded-md bg-muted/20">
          {field('Min', row.min, (min) => props.onChange(index, { min }))}
          {field('Max', row.max, (max) => props.onChange(index, { max }))}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => props.onRemove(index)}
            className="mt-4"
            aria-label={`Remove ${name} filter`}
          >
            <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
          </Button>
        </div>
      ))}
    </div>
  );
}
