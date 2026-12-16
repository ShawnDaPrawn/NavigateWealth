/**
 * "<Provider>'s wording" on a provider's page (design PM-Provider): for each
 * field of a product, what the provider's portal calls it and the column its
 * spreadsheet puts it in. One product at a time, because the provider's
 * mapping is kept per product. Editing changes only the words and columns;
 * blank handling and selector overrides stay on the integration page, which
 * "Blank handling and selectors" opens. Model in `providerWording.ts`.
 */
import { useState } from 'react';

import { Input } from '../../../../ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select';
import { DsButton } from '../../../layout/page';
import { useProviderWording } from '../hooks/useProviderWording';
import {
  duplicateColumns,
  withWording,
  type WordingEdit,
  type WordingRow,
} from '../providerWording';

/** Rows shown before "Show all". */
const FIRST_ROWS = 8;

function editsFrom(rows: WordingRow[]): Record<string, WordingEdit> {
  return Object.fromEntries(
    rows.map((row) => [row.fieldId, { labels: row.labels.join(', '), column: row.column }]),
  );
}

export function ProviderWordingCard({
  providerId,
  providerName,
  products,
  onOpenMapping,
}: {
  providerId: string;
  providerName: string;
  products: Array<{ categoryId: string; label: string }>;
  /** The integration page's mapping section, on this product. */
  onOpenMapping: (categoryId: string) => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const categoryId =
    picked && products.some((p) => p.categoryId === picked)
      ? picked
      : (products[0]?.categoryId ?? '');
  const { rows, fields, config, loading, failed, save, saving } = useProviderWording(
    providerId,
    categoryId,
  );
  const [edits, setEdits] = useState<Record<string, WordingEdit> | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const editing = edits !== null;
  const shown = rows && (showAll ? rows : rows.slice(0, FIRST_ROWS));
  const callsIt = `${providerName} calls it`;

  const pick = (next: string) => {
    setPicked(next);
    setEdits(null);
    setProblem(null);
  };

  const onSave = async () => {
    if (!edits) return;
    const clash = duplicateColumns(withWording(fields, config, edits));
    if (clash.length) {
      setProblem(
        `More than one field is read from the column ${clash.map((c) => `"${c}"`).join(', ')}. Give each field its own column.`,
      );
      return;
    }
    try {
      await save(edits);
    } catch {
      return; // The toast says why; the edits stay so nothing typed is lost.
    }
    setEdits(null);
    setProblem(null);
  };

  return (
    <section className="ds-card overflow-hidden" aria-labelledby="provider-wording">
      <div className="flex flex-wrap items-center gap-3 border-b border-nw-line px-4 py-3">
        <div className="min-w-[200px] flex-1">
          <h2 id="provider-wording" className="text-sm font-semibold text-nw-ink">
            {providerName}'s wording
          </h2>
          <p className="ds-meta mt-0.5">Used by the portal agent and spreadsheet uploads</p>
        </div>
        {products.length > 1 && (
          <Select value={categoryId} onValueChange={pick} disabled={editing}>
            <SelectTrigger
              className="h-8 w-full text-[13px] sm:w-auto sm:min-w-[200px]"
              aria-label="Product"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {products.map((product) => (
                <SelectItem key={product.categoryId} value={product.categoryId}>
                  {product.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {rows && !editing && (
          <DsButton size="sm" onClick={() => setEdits(editsFrom(rows))}>
            Edit wording
          </DsButton>
        )}
      </div>

      {loading ? (
        <p className="px-4 py-6 text-sm text-nw-text-3">Loading the wording…</p>
      ) : failed || !rows ? (
        <p className="px-4 py-6 text-sm text-amber-800">
          The wording could not be loaded. Reload the page to try again.
        </p>
      ) : rows.length === 0 ? (
        <p className="px-4 py-6 text-sm text-nw-text-3">
          This product's structure has no fields yet.
        </p>
      ) : (
        <>
          {edits ? (
            // Editing: one block per field, its two inputs side by side from sm up.
            <div className="divide-y divide-nw-line-soft">
              <div className="hidden px-4 py-2.5 sm:grid sm:grid-cols-[180px_1fr_220px] sm:gap-4">
                <span className="ds-lbl">Our field</span>
                <span className="ds-lbl">{callsIt}</span>
                <span className="ds-lbl">Spreadsheet column</span>
              </div>
              {rows.map((row) => {
                const edit = edits[row.fieldId] ?? { labels: '', column: row.column };
                const change = (patch: Partial<WordingEdit>) =>
                  setEdits({ ...edits, [row.fieldId]: { ...edit, ...patch } });
                return (
                  <div
                    key={row.fieldId}
                    className="grid gap-2 px-4 py-3 sm:grid-cols-[180px_1fr_220px] sm:items-center sm:gap-4"
                  >
                    <span className="text-[14px] font-medium text-nw-ink">{row.field}</span>
                    <div>
                      <span className="ds-meta mb-1 block sm:hidden" aria-hidden="true">
                        {callsIt}
                      </span>
                      <Input
                        aria-label={`${callsIt}: ${row.field}`}
                        value={edit.labels}
                        placeholder="Words on the portal, separated by commas"
                        onChange={(e) => change({ labels: e.target.value })}
                        className="h-8 text-[13px]"
                      />
                    </div>
                    <div>
                      <span className="ds-meta mb-1 block sm:hidden" aria-hidden="true">
                        Spreadsheet column
                      </span>
                      <Input
                        aria-label={`Spreadsheet column: ${row.field}`}
                        value={edit.column}
                        onChange={(e) => change({ column: e.target.value })}
                        className="h-8 text-[13px]"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <table className="w-full text-[14px]">
              <thead>
                <tr className="border-b border-nw-line text-left">
                  <th scope="col" className="ds-lbl px-4 py-2.5">
                    Our field
                  </th>
                  <th scope="col" className="ds-lbl px-4 py-2.5">
                    {callsIt}
                  </th>
                  <th scope="col" className="ds-lbl hidden px-4 py-2.5 sm:table-cell">
                    Spreadsheet column
                  </th>
                  <th scope="col" className="ds-lbl hidden px-4 py-2.5 md:table-cell">
                    Learned from
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown?.map((row) => (
                  <tr
                    key={row.fieldId}
                    className="border-b border-nw-line-soft align-top last:border-b-0"
                  >
                    <td className="px-4 py-3 font-medium text-nw-ink">{row.field}</td>
                    <td className="px-4 py-3">
                      {row.labels.length ? (
                        <span className="text-nw-ink">{row.labels.join(' · ')}</span>
                      ) : (
                        <span className="text-nw-text-3">Not set</span>
                      )}
                      {/* On a phone the column folds under the words. */}
                      <p className="ds-meta mt-0.5 sm:hidden">Column: {row.column}</p>
                    </td>
                    <td className="hidden px-4 py-3 text-nw-text-2 sm:table-cell">{row.column}</td>
                    <td className="hidden px-4 py-3 text-nw-text-2 md:table-cell">
                      {row.learnedFrom}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="flex flex-wrap items-center gap-2 border-t border-nw-line-soft px-4 py-3">
            {editing ? (
              <>
                <DsButton variant="primary" onClick={() => void onSave()} disabled={saving}>
                  {saving ? 'Saving' : 'Save wording'}
                </DsButton>
                <DsButton
                  onClick={() => {
                    setEdits(null);
                    setProblem(null);
                  }}
                  disabled={saving}
                >
                  Cancel
                </DsButton>
                {problem && (
                  <p role="alert" className="w-full text-sm text-red-700">
                    {problem}
                  </p>
                )}
              </>
            ) : (
              <>
                {rows.length > FIRST_ROWS && (
                  <DsButton size="sm" variant="ghost" onClick={() => setShowAll(!showAll)}>
                    {showAll ? 'Show fewer fields' : `Show all ${rows.length} fields`}
                  </DsButton>
                )}
                <DsButton size="sm" variant="ghost" onClick={() => onOpenMapping(categoryId)}>
                  Blank handling and selectors
                </DsButton>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
