/**
 * The Filters page of the Issues screen: rules that drop matching browser
 * reports before they are stored, and how many each has dropped.
 *
 * A rule looks for a piece of text in one part of a report. The matching is
 * `shared/quality/inboundFilters.ts`, which the server runs on every report.
 */
import { useState, type FormEvent } from 'react';
import { ChevronLeft, Filter, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../../../ui/button';
import { Input } from '../../../../ui/input';
import { Label } from '../../../../ui/label';
import { RadioGroup, RadioGroupItem } from '../../../../ui/radio-group';
import { Skeleton } from '../../../../ui/skeleton';
import {
  INBOUND_FILTER_FIELDS,
  MAX_INBOUND_FILTERS,
  MAX_INBOUND_FILTER_NOTE,
  MAX_INBOUND_FILTER_VALUE,
  MIN_INBOUND_FILTER_VALUE,
  type InboundFilter,
  type InboundFilterField,
} from '../../../../../shared/quality/inboundFilters';
import {
  DsCard,
  DsCardBody,
  DsCardHead,
  DsState,
  ErrorState,
  PageHeader,
} from '../../../layout/page';
import { useAddInboundFilter, useInboundFilters, useRemoveInboundFilter } from '../hooks';
import { formatDay, pluralize } from '../issuePresentation';

const fieldLabels: Record<InboundFilterField, string> = {
  message: 'The error message',
  page: 'The page address',
  browser: 'The browser',
};

const fieldHints: Record<InboundFilterField, string> = {
  message: 'For example: Widget bridge is not available',
  page: 'For example: /resources/legacy-form',
  browser: 'For example: HeadlessChrome',
};

/** "The error message contains …", as one line. */
function describeFilter(filter: Pick<InboundFilter, 'field' | 'value'>): string {
  return `${fieldLabels[filter.field]} contains`;
}

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Please try again.';
}

function AddFilterForm({ full }: { full: boolean }) {
  const add = useAddInboundFilter();
  const [field, setField] = useState<InboundFilterField>('message');
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const text = value.trim();
  const tooShort = text.length > 0 && text.length < MIN_INBOUND_FILTER_VALUE;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (text.length < MIN_INBOUND_FILTER_VALUE || full) return;
    add.mutate(
      { field, value: text, ...(note.trim() ? { note: note.trim() } : {}) },
      {
        onSuccess: () => {
          setValue('');
          setNote('');
          toast.success('Filter added');
        },
        onError: (error) =>
          toast.error("Couldn't add the filter", { description: messageOf(error) }),
      },
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label id="filter-field-label">Look in</Label>
        <RadioGroup
          value={field}
          onValueChange={(next) => setField(next as InboundFilterField)}
          aria-labelledby="filter-field-label"
          className="gap-2 sm:grid-cols-3"
        >
          {INBOUND_FILTER_FIELDS.map((option) => (
            <div key={option} className="flex items-center gap-2.5">
              <RadioGroupItem id={`filter-field-${option}`} value={option} />
              <Label htmlFor={`filter-field-${option}`} className="font-normal">
                {fieldLabels[option]}
              </Label>
            </div>
          ))}
        </RadioGroup>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="filter-value">Drop the report when it contains</Label>
          <Input
            id="filter-value"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            maxLength={MAX_INBOUND_FILTER_VALUE}
            placeholder={fieldHints[field]}
            aria-describedby="filter-value-help"
            aria-invalid={tooShort}
          />
          <p id="filter-value-help" className="text-xs text-nw-text-3">
            At least {MIN_INBOUND_FILTER_VALUE} characters. Capital letters make no difference.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="filter-note">Why (optional)</Label>
          <Input
            id="filter-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={MAX_INBOUND_FILTER_NOTE}
            placeholder="A browser extension, not our code"
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          disabled={add.isPending || full || text.length < MIN_INBOUND_FILTER_VALUE}
        >
          {add.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          Add filter
        </Button>
        {full ? (
          <p className="text-sm text-nw-text-3">
            The list holds {MAX_INBOUND_FILTERS} filters. Remove one to add another.
          </p>
        ) : null}
      </div>
    </form>
  );
}

function FilterRow({ filter }: { filter: InboundFilter }) {
  const remove = useRemoveInboundFilter();

  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 space-y-1">
        <p className="text-sm text-nw-ink">
          {describeFilter(filter)}{' '}
          <code className="rounded bg-nw-bg px-1.5 py-0.5 text-xs wrap-anywhere">
            {filter.value}
          </code>
        </p>
        {filter.note ? <p className="text-sm wrap-anywhere text-nw-text-2">{filter.note}</p> : null}
        <p className="text-xs text-nw-text-3">
          {filter.dropped > 0
            ? `${pluralize(filter.dropped, 'report')} dropped, the last on ${formatDay(filter.lastDroppedAt)}`
            : 'Nothing dropped yet'}
          {' · '}added {formatDay(filter.createdAt)}
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-fit shrink-0"
        disabled={remove.isPending}
        aria-label={`Remove the filter for ${filter.value}`}
        onClick={() =>
          remove.mutate(filter.id, {
            onSuccess: () => toast.success('Filter removed'),
            onError: (error) =>
              toast.error("Couldn't remove the filter", { description: messageOf(error) }),
          })
        }
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
        Remove
      </Button>
    </li>
  );
}

export function InboundFiltersPage({ onClose }: { onClose: () => void }) {
  const { data: filters, isLoading, error, refetch } = useInboundFilters();

  return (
    <div className="ds-page">
      <button
        type="button"
        onClick={onClose}
        className="inline-flex w-fit items-center gap-1 rounded text-sm text-nw-text-2 hover:text-nw-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        Back to issues
      </button>
      <PageHeader
        title="Filters"
        description="A browser error report that matches a filter is dropped before it is stored: it becomes neither an issue nor an event. Errors on the server are never filtered."
      />

      <DsCard>
        <DsCardHead title="Add a filter" />
        <DsCardBody>
          <AddFilterForm full={(filters?.length ?? 0) >= MAX_INBOUND_FILTERS} />
        </DsCardBody>
      </DsCard>

      {isLoading ? (
        <DsCard>
          <DsCardBody>
            <Skeleton className="h-16 w-full" />
          </DsCardBody>
        </DsCard>
      ) : error ? (
        <ErrorState
          title="Couldn't load the filters"
          details={messageOf(error)}
          onRetry={() => void refetch()}
        />
      ) : !filters || filters.length === 0 ? (
        <DsCard>
          <DsState icon={<Filter className="h-5 w-5" />} title="No filters">
            Every browser error report is stored, apart from the kinds that are always noise.
          </DsState>
        </DsCard>
      ) : (
        <DsCard>
          <DsCardHead title={pluralize(filters.length, 'filter')} />
          <ul className="divide-y divide-nw-line-2">
            {filters.map((filter) => (
              <FilterRow key={filter.id} filter={filter} />
            ))}
          </ul>
        </DsCard>
      )}
    </div>
  );
}
