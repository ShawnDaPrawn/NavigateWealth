/**
 * NavigatorFundsPage — /our-funds, the funds the practice offers.
 *
 * The layout is the "Our Funds" design canvas. It lists every fund on offer; a
 * fund's figures join it once a super admin approves them. All of it is read
 * from the `funds` function's public list (docs/architecture/fund-library.md,
 * "The website").
 */
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { SEO, createWebPageSchema } from '../../components/seo/SEO';
import { getSEOData } from '../../components/seo/seo-config';
import type { PublicFund } from '../../shared/funds/website';
import { fetchPublicFunds } from '../../utils/funds/fundsApi';
import { publicFundKeys } from '../../utils/queryKeys';
import { GENERAL_INFORMATION_LINE } from '../sections/CalculatorHero';
import { FundsHero } from '../sections/FundsHero';
import { FundsToolbar, ManagerTiles } from '../sections/FundsFilters';
import {
  countText,
  fundManagers,
  fundsText,
  hasFigures,
  matchingFunds,
  NO_FILTERS,
  regionCounts,
  shownFunds,
  type FundFilters,
  type FundSort,
} from '../sections/fundsModel';
import { FundsTable } from '../sections/FundsTable';
import '../styles/navigator.css';
import '../styles/sections.css';
import '../styles/funds.css';

const NONE: PublicFund[] = [];

function FundNotes({ figures }: { figures: boolean }) {
  return (
    <div className="nwfn-notes">
      <p>
        We invest in these funds through the investment platforms and asset managers we work with.
        Not every fund is open to every product or to new investors, so we confirm what is available
        to you before you decide. Ask us for the latest fact sheet of any fund.
      </p>
      {figures && (
        <p>
          Returns are after the fund’s own fees, up to the month shown on each fact sheet. Returns
          over more than one year are an average for each year. The annual fee is the fund’s total
          investment charge, or its total expense ratio where the manager gives only that, and
          leaves out platform and adviser fees. A dash means we have not added the figure yet, or
          the fund is too new to have one.
        </p>
      )}
      <p>
        Onshore funds are priced in rand and can still invest overseas. Offshore funds are priced in
        a foreign currency{figures && ', and their returns are in that currency'}.
      </p>
      <p>
        {figures && 'Past performance is not necessarily a guide to future performance. '}
        {GENERAL_INFORMATION_LINE}
      </p>
    </div>
  );
}

function FundList({ funds }: { funds: readonly PublicFund[] }) {
  const [filters, setFilters] = useState<FundFilters>(NO_FILTERS);
  const [sort, setSort] = useState<FundSort | null>(null);
  const managers = useMemo(() => fundManagers(funds), [funds]);
  const figures = useMemo(() => funds.some(hasFigures), [funds]);
  const matching = useMemo(() => matchingFunds(funds, filters), [funds, filters]);
  const shown = useMemo(() => shownFunds(funds, filters, sort), [funds, filters, sort]);
  const change = (next: Partial<FundFilters>) => setFilters((now) => ({ ...now, ...next }));

  return (
    <>
      <ManagerTiles
        managers={managers}
        selected={filters.manager}
        onSelect={(manager) => change({ manager })}
      />
      <section className="nw-wrap nwfn-list" aria-label="Funds">
        <FundsToolbar
          filters={filters}
          counts={regionCounts(matching)}
          managers={managers}
          figures={figures}
          sort={sort}
          countLine={
            shown.length === funds.length
              ? fundsText(funds.length)
              : `${countText(shown.length)} of ${fundsText(funds.length)}`
          }
          onFilter={change}
          onSort={setSort}
        />
        {shown.length > 0 ? (
          <FundsTable funds={shown} figures={figures} sort={sort} onSort={setSort} />
        ) : (
          <div className="nwfn-none">
            <p>No funds match those filters</p>
            <button type="button" className="nw-outline" onClick={() => setFilters(NO_FILTERS)}>
              Clear filters
            </button>
          </div>
        )}
        <FundNotes figures={figures} />
      </section>
    </>
  );
}

export function NavigatorFundsPage() {
  const seo = getSEOData('our-funds');
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: publicFundKeys.list(),
    queryFn: ({ signal }) => fetchPublicFunds(signal),
    staleTime: 5 * 60 * 1000,
  });
  const funds = data?.funds ?? NONE;
  const offshore = funds.filter((fund) => fund.offshore).length;

  return (
    <div className="nw-site nw-base nwfn">
      <SEO
        {...seo}
        // Nothing to find here until the first funds are on the page.
        robotsContent={data && funds.length === 0 ? 'noindex, follow' : undefined}
        structuredData={createWebPageSchema(seo.title, seo.description, seo.canonicalUrl)}
      />
      <FundsHero
        counts={
          funds.length === 0
            ? []
            : [
                { value: funds.length, label: funds.length === 1 ? 'fund' : 'funds' },
                { value: fundManagers(funds).length, label: 'asset managers' },
                ...(offshore > 0 ? [{ value: offshore, label: 'offshore funds' }] : []),
              ]
        }
      />
      {funds.length > 0 ? (
        <FundList funds={funds} />
      ) : (
        <section className="nw-wrap nwfn-list" aria-label="Funds" aria-busy={isPending}>
          <div className="nwfn-none" role="status">
            {isPending ? (
              <p>Loading funds</p>
            ) : isError ? (
              <>
                <p>The fund list did not load</p>
                <button type="button" className="nw-outline" onClick={() => void refetch()}>
                  Try again
                </button>
              </>
            ) : (
              <p>Our fund list will be here soon</p>
            )}
          </div>
        </section>
      )}
      <section className="nwfn-cta" aria-labelledby="nwfn-cta-title">
        <div className="nw-wrap nwfn-cta-inner">
          <div>
            <h2 id="nwfn-cta-title">Which of these belong in your plan?</h2>
            <p>
              An adviser can show you how a fund fits your retirement annuity, living annuity,
              tax-free savings or investment account.
            </p>
          </div>
          <Link className="nw-btn nw-btn--lg" to="/schedule-consultation">
            Schedule Free Consultation
          </Link>
        </div>
      </section>
    </div>
  );
}

export default NavigatorFundsPage;
