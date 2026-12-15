import { Fragment } from 'react';
import { AlertTriangle, ChevronRight } from 'lucide-react';
import { DsPill, ErrorState, useBreadcrumbTrail } from '../../../layout/page';
import type { ProductCategoryId } from '../types';
import { useProductStructures, type StructureRow } from '../hooks/useProductStructures';

const countLabel = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function SavedCell({ row }: { row: StructureRow }) {
  return row.saved ? (
    <span className="text-nw-text-2">{row.saved}</span>
  ) : (
    <DsPill>Built-in, never saved</DsPill>
  );
}

function NameCell({ row, onOpen }: { row: StructureRow; onOpen: (id: ProductCategoryId) => void }) {
  return (
    <>
      <button
        type="button"
        onClick={() => onOpen(row.id)}
        className="text-left font-medium text-nw-ink after:absolute after:inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
      >
        {row.name}
      </button>
      {row.toAdd && <div className="ds-meta">{row.toAdd}</div>}
      {row.retiring && (
        <div className="mt-1 flex items-start gap-1.5 text-[12px] text-amber-800">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {row.retiring}
        </div>
      )}
      {/* Phones: the counts sit under the name instead of in columns. */}
      <div className="ds-meta mt-1 sm:hidden">
        {countLabel(row.fieldCount, 'field', 'fields')} ·{' '}
        {row.providerCount
          ? countLabel(row.providerCount, 'provider', 'providers')
          : 'No providers'}{' '}
        · {row.saved || 'Built-in, never saved'}
      </div>
    </>
  );
}

/**
 * Products: every product structure in one list (design PM-Products). A row
 * opens its structure on a page of its own.
 */
export function ProductStructureList({ onOpen }: { onOpen: (id: ProductCategoryId) => void }) {
  const { groups, isLoading, error, refetch } = useProductStructures();
  useBreadcrumbTrail([{ label: 'Products' }]);

  if (error) {
    return (
      <ErrorState
        title="Unable to load the product structures"
        onRetry={() => void refetch()}
        details={error.message}
      />
    );
  }

  return (
    <section className="ds-card overflow-hidden">
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-b border-nw-line text-left">
            <th scope="col" className="ds-lbl px-4 py-2.5">
              Product structure
            </th>
            <th scope="col" className="ds-lbl hidden w-[90px] px-4 py-2.5 text-right sm:table-cell">
              Fields
            </th>
            <th
              scope="col"
              className="ds-lbl hidden w-[100px] px-4 py-2.5 text-right sm:table-cell"
            >
              Providers
            </th>
            <th scope="col" className="ds-lbl hidden w-[190px] px-4 py-2.5 sm:table-cell">
              Last saved
            </th>
            <th scope="col" className="w-10">
              <span className="sr-only">Open</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            <tr>
              <td colSpan={5} className="h-24 text-center text-nw-text-3">
                Loading the product structures…
              </td>
            </tr>
          ) : (
            groups.map(({ group, rows }) => (
              <Fragment key={group}>
                <tr className="bg-nw-paper">
                  <th
                    scope="colgroup"
                    colSpan={5}
                    className="ds-lbl border-b border-nw-line-soft px-4 py-1.5 text-left"
                  >
                    {group}
                  </th>
                </tr>
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    className="relative border-b border-nw-line-soft last:border-b-0 hover:bg-nw-paper"
                  >
                    <td className="px-4 py-3">
                      <NameCell row={row} onOpen={onOpen} />
                    </td>
                    <td className="hidden px-4 py-3 text-right tabular-nums sm:table-cell">
                      {row.fieldCount}
                    </td>
                    <td className="hidden px-4 py-3 text-right tabular-nums sm:table-cell">
                      {row.providerCount || <span className="text-nw-text-3">None</span>}
                    </td>
                    <td className="hidden px-4 py-3 sm:table-cell">
                      <SavedCell row={row} />
                    </td>
                    <td className="pr-4 text-right text-nw-text-3">
                      <ChevronRight className="ml-auto h-4 w-4" aria-hidden="true" />
                    </td>
                  </tr>
                ))}
              </Fragment>
            ))
          )}
        </tbody>
      </table>
    </section>
  );
}
