/**
 * The inspector when no block is selected: the form's kind and a count of
 * what it asks. Category moved here from the top bar.
 */
import { Keyboard } from 'lucide-react';
import { DsButton } from '../../../../layout/page';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../../ui/select';
import type { FormBlock } from '../types';
import { formCounts } from './blockCatalogue';

const CATEGORIES = ['Forms', 'Legal', 'Requests', 'Letters'];

export function FormSummary({
  kind,
  blocks,
  category,
  onCategoryChange,
  onShowShortcuts,
}: {
  /** "Form" or "Letter". */
  kind: string;
  blocks: FormBlock[];
  category: string;
  onCategoryChange: (category: string) => void;
  onShowShortcuts: () => void;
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
