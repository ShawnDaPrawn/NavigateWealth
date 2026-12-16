/**
 * The inspector when no block is selected: what to check before the form
 * goes out, the form's kind and a count of what it asks. Category moved here
 * from the top bar.
 */
import { AlertTriangle, Keyboard } from 'lucide-react';
import { DsButton, DsCount } from '../../../../layout/page';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../../ui/select';
import type { FormBlock } from '../types';
import { formCounts } from './blockCatalogue';
import type { FormCheck } from './formChecks';

const CATEGORIES = ['Forms', 'Legal', 'Requests', 'Letters'];

export function FormSummary({
  kind,
  blocks,
  category,
  onCategoryChange,
  onShowShortcuts,
  checks,
  onOpenCheck,
}: {
  /** "Form" or "Letter". */
  kind: string;
  blocks: FormBlock[];
  category: string;
  onCategoryChange: (category: string) => void;
  onShowShortcuts: () => void;
  checks: FormCheck[];
  /** Selects the block a check is about and brings it into view. */
  onOpenCheck: (blockId: string) => void;
}) {
  const counts = formCounts(blocks);
  const rows: [string, number][] = [
    ['Sections', counts.sections],
    ['Questions', counts.questions],
    ['Required', counts.required],
    ['Pages', counts.pages],
    ['Show when rules', counts.rules],
  ];
  return (
    <section className="space-y-4 p-4">
      <h2 className="text-sm font-semibold text-nw-ink">This {kind.toLowerCase()}</h2>
      <section aria-labelledby="nw-form-checks" className="space-y-2">
        <h3
          id="nw-form-checks"
          className="flex items-center gap-2 text-xs font-medium text-nw-text-2"
        >
          Checks
          <DsCount attention={checks.length > 0}>{checks.length}</DsCount>
        </h3>
        {checks.length === 0 ? (
          <p className="text-sm text-nw-text-2">Nothing to fix.</p>
        ) : (
          <ul className="space-y-1.5">
            {checks.map((check) => (
              <li key={check.id}>
                <button
                  type="button"
                  onClick={() => onOpenCheck(check.blockId)}
                  className="flex w-full items-start gap-2 rounded-md border border-nw-warn-line bg-nw-warn-bg px-3 py-2 text-left transition-colors hover:border-nw-warn"
                >
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-nw-warn"
                    aria-hidden="true"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-nw-ink">{check.problem}</span>
                    {check.where && (
                      <span className="block break-words text-xs text-nw-text-2">
                        {check.where}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="space-y-1.5">
        <label htmlFor="nw-form-category" className="text-xs font-medium text-nw-text-2">
          Category
        </label>
        <Select value={category} onValueChange={onCategoryChange}>
          <SelectTrigger id="nw-form-category" className="h-9 text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <dl className="divide-y divide-nw-line rounded-md border border-nw-line">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
            <dt className="text-nw-text-2">{label}</dt>
            <dd className="font-medium tabular-nums text-nw-ink">{value}</dd>
          </div>
        ))}
      </dl>
      <DsButton
        size="sm"
        variant="ghost"
        onClick={onShowShortcuts}
        className="hidden lg:inline-flex"
      >
        <Keyboard className="h-4 w-4" aria-hidden="true" />
        Keyboard shortcuts
      </DsButton>
    </section>
  );
}
