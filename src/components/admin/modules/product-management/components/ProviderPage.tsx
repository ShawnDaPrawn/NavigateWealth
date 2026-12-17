/**
 * One provider on a page of its own (design PM-Provider), opened from the
 * Providers list (`?tab=providers&provider=…`): its products, how many
 * policies the firm holds for each, and how their data arrives.
 *
 * Below the products, the portal agent's sign-in and runs
 * (`ProviderPortalCard`), the provider's own wording for our fields
 * (`ProviderWordingCard`) and the benefit names its documents use
 * (`ProviderTermsCard`). Uploading, the policy book, changing the sign-in,
 * starting a run and blank handling still happen on the provider's
 * integration page, which the page's buttons open.
 */
import { ChevronLeft } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { productManagementAddress } from '../productManagementAddress';

import { DsButton, PageHeader } from '../../../layout/page';
import { useProviderProducts } from '../hooks/useProviderProducts';
import { ProviderPortalCard } from './ProviderPortalCard';
import { ProviderTermsCard } from './ProviderTermsCard';
import { ProviderWordingCard } from './ProviderWordingCard';
import {
  SOURCE_LABELS,
  arrivedText,
  providerSummary,
  type ProviderProductRow,
} from '../providerPage';
import type { IntegrationSection } from '../integrations/integrationSections';
import type { Provider } from '../types';

function DataFrom({ row }: { row: ProviderProductRow }) {
  if (row.source === null) return <span className="text-nw-text-3">…</span>;
  if (row.source === 'none' && row.policies === 0) {
    return <span className="text-nw-text-3">No policies yet</span>;
  }
  return (
    <span className={row.source === 'none' ? 'text-nw-text-3' : ''}>
      {SOURCE_LABELS[row.source]}
      {row.lastFailed && <span className="ds-pill warn ml-2">Last attempt failed</span>}
    </span>
  );
}

function ProductRow({
  row,
  onOpenBook,
}: {
  row: ProviderProductRow;
  onOpenBook: (categoryId: string) => void;
}) {
  return (
    <tr className="border-b border-nw-line-soft align-top last:border-b-0">
      <td className="px-4 py-3">
        <span className="font-medium text-nw-ink">{row.label}</span>
        {/* On a phone the columns fold into the line under the name. */}
        <p className="ds-meta mt-0.5 sm:hidden">
          {row.policies ?? '–'} {row.policies === 1 ? 'policy' : 'policies'}
          {row.source && row.source !== 'none' ? ` · ${SOURCE_LABELS[row.source]}` : ''}
          {row.lastArrived ? ` · ${arrivedText(row.lastArrived)}` : ''}
        </p>
      </td>
      <td className="hidden px-4 py-3 text-right tabular-nums sm:table-cell">
        {row.policies ?? '–'}
      </td>
      <td className="hidden px-4 py-3 sm:table-cell">
        <DataFrom row={row} />
      </td>
      <td className="hidden px-4 py-3 text-nw-text-2 md:table-cell">{row.when}</td>
      <td className="hidden px-4 py-3 tabular-nums text-nw-text-2 sm:table-cell">
        {arrivedText(row.lastArrived)}
      </td>
      <td className="px-4 py-3 text-right">
        {!!row.policies && (
          <DsButton
            size="sm"
            variant="ghost"
            onClick={() => onOpenBook(row.categoryId)}
            aria-label={`Policy book for ${row.label}`}
          >
            Policy book
          </DsButton>
        )}
      </td>
    </tr>
  );
}

export function ProviderPage({
  provider,
  onBack,
  onEdit,
}: {
  provider: Provider;
  onBack: () => void;
  onEdit: (provider: Provider) => void;
}) {
  const [, setSearchParams] = useSearchParams();
  const { rows, historyFailed, catalogueFailed } = useProviderProducts(provider);

  // The provider's integration page, until its sections move onto this page.
  const openIntegration = (section: IntegrationSection, categoryId?: string) =>
    setSearchParams(() =>
      productManagementAddress({
        tab: 'integrations',
        integration: provider.id,
        section,
        category: categoryId,
      }),
    );

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex w-fit items-center gap-1 rounded text-sm text-nw-text-2 hover:text-nw-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        Providers
      </button>
      <PageHeader
        title={provider.name}
        description={providerSummary(rows)}
        actions={
          <>
            <DsButton onClick={() => openIntegration('review')}>Upload statements</DsButton>
            <DsButton onClick={() => onEdit(provider)}>Edit details</DsButton>
          </>
        }
      />

      <section className="ds-card overflow-hidden" aria-labelledby="provider-products">
        <div className="border-b border-nw-line px-4 py-3">
          <h2 id="provider-products" className="text-sm font-semibold text-nw-ink">
            Products and how their data arrives
          </h2>
          {(catalogueFailed || historyFailed) && (
            <p className="ds-meta mt-0.5 text-amber-800">
              {catalogueFailed
                ? 'Policy counts could not be loaded.'
                : 'Where some data came from could not be loaded.'}
            </p>
          )}
        </div>
        {rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-nw-text-3">
            No products yet. Add the products {provider.name} offers under Edit details.
          </p>
        ) : (
          <table className="w-full text-[14px]">
            <thead>
              <tr className="border-b border-nw-line text-left">
                <th scope="col" className="ds-lbl px-4 py-2.5">
                  Product
                </th>
                <th
                  scope="col"
                  className="ds-lbl hidden w-[90px] px-4 py-2.5 text-right sm:table-cell"
                >
                  Policies
                </th>
                <th scope="col" className="ds-lbl hidden px-4 py-2.5 sm:table-cell">
                  Data from
                </th>
                <th scope="col" className="ds-lbl hidden px-4 py-2.5 md:table-cell">
                  When
                </th>
                <th scope="col" className="ds-lbl hidden w-[150px] px-4 py-2.5 sm:table-cell">
                  Last arrived
                </th>
                <th scope="col" className="w-[130px]">
                  <span className="sr-only">Policy book</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <ProductRow
                  key={row.categoryId}
                  row={row}
                  onOpenBook={(categoryId) => openIntegration('portfolio', categoryId)}
                />
              ))}
            </tbody>
          </table>
        )}
      </section>

      {rows.length > 0 && (
        <>
          <ProviderPortalCard providerId={provider.id} rows={rows} onOpen={openIntegration} />
          <ProviderWordingCard
            providerId={provider.id}
            providerName={provider.name}
            products={rows}
            onOpenMapping={(categoryId) => openIntegration('mapping', categoryId)}
          />
        </>
      )}
      {/* Extraction reads these by provider alone, so they show without products too. */}
      <ProviderTermsCard providerId={provider.id} providerName={provider.name} />
    </div>
  );
}
