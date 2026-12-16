/**
 * CLIENT OVERVIEW TAB — Financial Health Dashboard
 *
 * Redesigned for clarity and client-friendliness. Surfaces the most
 * important information first, with progressive detail below.
 *
 * Above the fold:
 *  1.  Welcome Banner + Integrated Financial Snapshot + Health Score + Sub-Score Breakdown
 *  2.  Five Pillar Cards (Risk Planning, Medical Aid, Retirement Annuity, Investment Planning, Estate Planning)
 *      — each shows current cover with a thin health strip as the single status signal
 *  3.  Action Items (derived from pillar health — what needs attention)
 *
 * Below the fold (accordion — expandable detail sections):
 *  5.  KPI Dashboard & Charts (KPI table, asset allocation, coverage, cashflow)
 *  6.  Policies (full portfolio overview)
 *  7.  Net Worth & Balance Sheet + History (Phase 4 trend chart)
 *  8.  Financial Reviews (FNA status cards)
 *  9.  Documents & Compliance (checklist)
 *  10. Dependants & Family
 *  11. Recent Activity Timeline
 *
 * Each detail panel has an inline summary visible in its collapsed header,
 * allowing users to scan key metrics without expanding. Panels are
 * independently expandable (Radix Accordion, type="multiple").
 *
 * Phase C — `mode` prop ('adviser' | 'client'):
 *  - Adviser mode (default): full admin context, internal jargon, compliance items
 *  - Client mode: softer language, hides compliance/security items, reframes CTAs
 *  - Welcome Banner: "Welcome back, {first}" vs full name + status badge
 *  - Action items: client-friendly titles/detail, compliance category hidden
 *  - FNA cards: "Complete"/"In Progress" vs "Published"/"Draft"
 *  - Activity timeline: security events filtered out
 *  - Category labels: "Analysis" vs "FNA"
 *  - Accordion headers: "My Policies", "My Net Worth", etc.
 *  - Print footer: informational vs advisory
 *
 * Data-fetching, derived calculations, and PDF generation are unchanged.
 */

import { Button } from '../../../../ui/button';
import type { Client } from '../types';
import type { DashboardMode } from './clientOverviewConstants';
import { Separator } from '../../../../ui/separator';
import { Badge } from '../../../../ui/badge';
import { Skeleton } from '../../../../ui/skeleton';
import { useEffect, type ReactNode } from 'react';
import { ErrorState } from '../../../layout/page';
import { OverviewPanel, OverviewPanels } from './overview/OverviewPanel';

import type { ActionItem } from './clientOverview/actionItems';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table';
import {
  Scale,
  FileText,
  AlertCircle,
  AlertTriangle,
  Users,
  Activity,
  ClipboardCheck,
  Clock,
  FileCheck,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { INITIAL_ACTIVITY_COUNT } from './clientOverview/activity';
import { calcAge, fmt, fmtRelative } from './clientOverview/format';
import { PolicyOverviewTab } from '../../../../admin/profile-sections/PolicyOverviewTab';
import { KPISummaryTable } from './overview/KPISummaryTable';
import {
  AssetAllocationChart,
  InsuranceCoverageChart,
  CashflowWaterfallChart,
} from './overview/OverviewCharts';
import { DocumentsChecklist } from './overview/DocumentsChecklist';
import { CategoryPolicyKPIs } from './overview/CategoryPolicyKPIs';
import { NetWorthHistory } from './overview/NetWorthHistory';
import { FNA_MODULES } from './clientOverviewConstants';
import { WelcomeBanner } from './overview/WelcomeBanner';
import { PillarGrid } from './overview/PillarCard';
import { UnifiedActionItems } from './overview/ActionItems';
import { FinancialHealthCard, NeedsDoingCard, PillarTiles } from './overview/RecordOverviewParts';
import { FNAStatusCard } from './overview/FNAStatusCard';
import { TimelineEvent, EmptyBox, StatusDot } from './overview/TimelineHelpers';
import { OverviewSkeleton } from './overview/OverviewSkeleton';
import { useClientOverviewData } from './clientOverview/useClientOverviewData';
import type { ClientOverviewData } from './clientOverview/useClientOverviewData';

/** What the client page header needs from the Overview (Refresh, Download PDF). */
export interface OverviewActions {
  refresh: () => void;
  downloadPdf: () => Promise<void>;
  generatingPdf: boolean;
}

/** Client page tabs an Overview action item can open. */
export type OverviewTarget = 'personal' | 'policies' | 'documents' | 'compliance';

interface ClientOverviewTabProps {
  client: Client;
  /**
   * On the adviser's client page, Refresh and Download PDF live in the page
   * header; the Overview hands them up instead of showing its own buttons.
   */
  onRegisterActions?: (actions: OverviewActions | null) => void;
  /** Opens another tab of the client page (the direct action on an item). */
  onOpenTab?: (tab: OverviewTarget) => void;
  /** Display mode: 'adviser' (default) shows full admin context;
   *  'client' uses softer language, hides internal items, and reframes CTAs. */
  mode?: DashboardMode;
  /**
   * Replaces the welcome banner and pillar cards with the caller's own summary
   * of the same figures (the client's Home). The detail panels stay.
   */
  summary?: (overview: ClientOverviewData) => ReactNode;
}

// ── Component ───────────────────────────────────────────────────────────

export function ClientOverviewTab({
  client,
  mode = 'adviser',
  onRegisterActions,
  onOpenTab,
  summary,
}: ClientOverviewTabProps) {
  const overview = useClientOverviewData(client, mode);
  const {
    loadError,
    actionDistribution,
    actionItems,
    activityExpanded,
    age,
    allPolicies,
    assetAllocationData,
    cashflowData,
    categoryKPIs,
    dependants,
    documentChecklist,
    enrichedActivityEvents,
    error,
    fnaInProgress,
    fnaOverdue,
    fnaPublished,
    fnaStatuses,
    generatingPDF,
    grossMonthly,
    handleDownloadPDF,
    healthColor,
    healthLabel,
    healthScore,
    healthStroke,
    insuranceCoverageItems,
    investmentCurrentValue,
    kpiValues,
    loadingActivity,
    loadingPolicies,
    loadingProfile,
    netWorth,
    p,
    pillars,
    premiumToIncomeRatio,
    profile,
    refreshAll,
    retirementCurrentValue,
    setActivityExpanded,
    subScores,
    totalAllPremiums,
    totalAssets,
    totalLiabilities,
    totalMonthlyDebt,
    visibleEvents,
  } = overview;
  const isClient = mode === 'client';
  const inRecordPage = !!onRegisterActions;

  // Hand the actions up only once the figures the PDF is built from have
  // loaded: a Download PDF clicked from another tab waits for them, instead
  // of exporting an empty profile and zero balances.
  const pdfDataReady = !loadingProfile && !loadingPolicies;
  useEffect(() => {
    if (!onRegisterActions) return;
    if (!pdfDataReady) {
      onRegisterActions(null);
      return;
    }
    onRegisterActions({
      refresh: refreshAll,
      downloadPdf: handleDownloadPDF,
      generatingPdf: generatingPDF,
    });
  }, [onRegisterActions, pdfDataReady, refreshAll, handleDownloadPDF, generatingPDF]);
  useEffect(() => {
    if (!onRegisterActions) return;
    return () => onRegisterActions(null);
  }, [onRegisterActions]);

  // The direct action offered on each "What needs doing" item.
  const actionFor = onOpenTab
    ? (item: ActionItem) => {
        switch (item.category) {
          case 'fna':
          case 'coverage':
          case 'renewal':
            return { label: 'Open policy details', run: () => onOpenTab('policies') };
          case 'profile':
            return { label: 'Open personal details', run: () => onOpenTab('personal') };
          case 'compliance':
            return { label: 'Open documents', run: () => onOpenTab('documents') };
          default:
            return undefined;
        }
      }
    : undefined;

  // ── Loading state ─────────────────────────────────────────────────────

  const isLoading = loadingProfile || loadingPolicies;

  if (isLoading) {
    return <OverviewSkeleton />;
  }

  if (loadError || (error && allPolicies.length === 0 && !profile)) {
    return (
      <ErrorState
        title="Couldn't load the overview"
        description="This client's figures could not be loaded, so none are shown rather than zeros."
        onRetry={refreshAll}
        details={
          loadError instanceof Error ? loadError.message : (error ?? String(loadError ?? ''))
        }
      />
    );
  }

  // ── Render ────────────────────────────────────────────────────────────

  return (
    <div className="space-y-4 animate-in fade-in duration-500 print:space-y-6" id="client-overview">
      {/* ═══════════════════════════════════════════════════════════════ */}
      {/* ABOVE THE FOLD — What matters at a glance                     */}
      {/* ═══════════════════════════════════════════════════════════════ */}

      {/* ─── 1. Welcome Banner + Financial Snapshot + Health Score ─────── */}
      {summary
        ? summary(overview)
        : !inRecordPage && (
            <WelcomeBanner
              client={client}
              profile={p}
              age={age}
              healthScore={healthScore}
              healthLabel={healthLabel}
              healthColor={healthColor}
              healthStroke={healthStroke}
              subScores={subScores}
              totalPremiums={totalAllPremiums}
              netWorth={netWorth}
              totalAssets={totalAssets}
              totalLiabilities={totalLiabilities}
              portfolioValue={retirementCurrentValue + investmentCurrentValue}
              retirementValue={retirementCurrentValue}
              investmentValue={investmentCurrentValue}
              premiumToIncomeRatio={grossMonthly > 0 ? premiumToIncomeRatio : null}
              policyCount={allPolicies.length}
              onRefresh={refreshAll}
              onDownloadPDF={handleDownloadPDF}
              generatingPDF={generatingPDF}
              mode={mode}
            />
          )}

      {inRecordPage ? (
        // CM-Overview: compact pillar tiles, then "What needs doing" beside
        // "Financial health".
        <>
          <PillarTiles
            pillars={pillars}
            subScores={subScores}
            onOpen={onOpenTab ? () => onOpenTab('policies') : undefined}
          />
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start">
            <NeedsDoingCard items={actionItems} actionFor={actionFor} />
            <FinancialHealthCard score={healthScore} subScores={subScores} />
          </div>
        </>
      ) : (
        <>
          {/* ─── 2. Health Pillar Cards ──────────────────────────────────── */}
          {!summary && <PillarGrid pillars={pillars} />}

          {/* ─── 3. Action Items — what needs attention ───────────────────── */}
          <UnifiedActionItems
            items={actionItems}
            mode={mode}
            actionDistribution={actionDistribution}
            actionFor={actionFor}
          />
        </>
      )}

      {/* ═══════════════════════════════════════════════════════════════ */}
      {/* BELOW THE FOLD — Individual collapsible detail panels          */}
      {/* ═══════════════════════════════════════════════════════════════ */}

      <OverviewPanels asCards={!isClient}>
        {/* ─── KPI Dashboard & Charts ─────────────────────────────────── */}
        <OverviewPanel
          value="kpi-charts"
          asCard={!isClient}
          wide
          header={
            <>
              <div className="flex items-center justify-center h-8 w-8 rounded-md bg-gray-100 flex-shrink-0">
                <Activity className="h-4 w-4 text-gray-500" />
              </div>
              <span className="text-sm font-semibold text-gray-800">
                {isClient
                  ? 'My Financial Health Details'
                  : inRecordPage
                    ? 'Health indicators & charts'
                    : 'Financial health'}
              </span>
              <span className="text-xs text-gray-400 ml-auto mr-2 hidden sm:inline truncate">
                {isClient
                  ? 'Detailed breakdown of your financial health'
                  : 'Health indicators, asset allocation, cashflow & coverage'}
              </span>
            </>
          }
        >
          <div className="px-5 py-4 space-y-5">
            {/* Data source note — the client portal's adviser view only */}
            {!isClient && !inRecordPage && (
              <div className="flex items-start gap-2 p-3 bg-blue-50/60 rounded-lg border border-blue-100 text-xs text-blue-700">
                <AlertCircle className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
                <div>
                  <span className="font-medium">Data sources: </span>
                  <span className="text-blue-600">
                    Emergency Fund = liquid assets (savings, cash, deposits from balance sheet) ÷
                    estimated monthly expenses. Asset Allocation = profile balance sheet assets +
                    retirement/investment policy values. Insurance Coverage = published Risk
                    Planning FNA finalNeeds (existing vs recommended). Cashflow = income, premiums
                    &amp; debt from profile + policies.
                  </span>
                </div>
              </div>
            )}
            {inRecordPage && (
              <div>
                {/* The score and its breakdown sit in the Financial health card above. */}
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    ['Net worth', fmt(netWorth)],
                    ['Monthly premiums', fmt(totalAllPremiums)],
                    ['Portfolio value', fmt(retirementCurrentValue + investmentCurrentValue)],
                    [
                      'Premiums / income',
                      grossMonthly > 0 ? `${premiumToIncomeRatio.toFixed(1)}%` : '—',
                    ],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-gray-50 px-3 py-2">
                      <dt className="text-xs text-nw-text-3">{k}</dt>
                      <dd className="mt-0.5 text-[15px] font-semibold text-nw-ink">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
            <KPISummaryTable kpis={kpiValues} mode={mode} />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <AssetAllocationChart data={assetAllocationData} mode={mode} />
              <InsuranceCoverageChart items={insuranceCoverageItems} mode={mode} />
            </div>
            <CashflowWaterfallChart data={cashflowData} mode={mode} />
            <CategoryPolicyKPIs categories={categoryKPIs} mode={mode} />
          </div>
        </OverviewPanel>

        {/* ─── Policies ───────────────────────────────────────────────── */}
        <OverviewPanel
          value="policies"
          asCard={!isClient}
          wide
          header={
            <>
              <div className="flex items-center justify-center h-8 w-8 rounded-md bg-gray-100 flex-shrink-0">
                <FileText className="h-4 w-4 text-gray-500" />
              </div>
              <span className="text-sm font-semibold text-gray-800">
                {isClient ? 'My Policies' : 'Portfolio summary'}
              </span>
              {allPolicies.length > 0 && (
                <Badge variant="secondary" className="text-xs px-1.5 py-0 h-5">
                  {allPolicies.length}
                </Badge>
              )}
              <span className="text-xs text-gray-400 ml-auto mr-2 hidden sm:inline truncate">
                {allPolicies.length > 0
                  ? `${allPolicies.length} ${allPolicies.length === 1 ? 'policy' : 'policies'} · ${fmt(totalAllPremiums)}/m`
                  : 'No policies on record'}
              </span>
            </>
          }
        >
          <div className="p-4">
            {allPolicies.length === 0 ? (
              <EmptyBox
                message={
                  isClient
                    ? 'No policies on record yet. Speak to your adviser to get started.'
                    : 'No policies on record. Add policies via the Policy Details tab.'
                }
              />
            ) : (
              <PolicyOverviewTab
                clientId={client.id}
                clientDisplayName={
                  [client.firstName, client.lastName].filter(Boolean).join(' ').trim() || undefined
                }
                variant="embedded"
              />
            )}
          </div>
        </OverviewPanel>

        {/* ─── Net Worth & Balance Sheet ───────────────────────────────── */}
        <OverviewPanel
          value="net-worth"
          asCard={!isClient}
          wide
          header={
            <>
              <div className="flex items-center justify-center h-8 w-8 rounded-md bg-gray-100 flex-shrink-0">
                <Scale className="h-4 w-4 text-gray-500" />
              </div>
              <span className="text-sm font-semibold text-gray-800">
                {isClient ? 'My Net Worth' : 'Net worth & balance sheet'}
              </span>
              <span className="text-xs text-gray-400 ml-auto mr-2 hidden sm:inline truncate">
                {fmt(totalAssets)} assets · {fmt(totalLiabilities)} liabilities · {fmt(netWorth)}{' '}
                net
              </span>
            </>
          }
        >
          <div className="px-5 py-4 space-y-5">
            {/* Summary bar */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="text-center p-3 bg-gray-50 rounded-lg">
                <p className="text-xs font-medium text-gray-600 uppercase tracking-wider">
                  Total Assets
                </p>
                <p className="text-lg font-bold text-gray-900 mt-1">{fmt(totalAssets)}</p>
              </div>
              <div className="text-center p-3 bg-gray-50 rounded-lg">
                <p className="text-xs font-medium text-gray-600 uppercase tracking-wider">
                  Total Liabilities
                </p>
                <p className="text-lg font-bold text-gray-900 mt-1">{fmt(totalLiabilities)}</p>
              </div>
              <div className="text-center p-3 rounded-lg bg-gray-50">
                <p className="text-xs font-medium uppercase tracking-wider text-gray-600">
                  Net Worth
                </p>
                <p className="text-lg font-bold mt-1 text-gray-900">{fmt(netWorth)}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Assets */}
              <div>
                <h4 className="text-sm font-semibold text-gray-700 mb-3">Assets</h4>
                {(p?.assets || []).length === 0 ? (
                  <EmptyBox message="No assets recorded." small />
                ) : (
                  <div className="space-y-2">
                    {(p?.assets || []).map(
                      (a: {
                        id: string;
                        name?: string;
                        type?: string;
                        description?: string;
                        value?: number;
                      }) => (
                        <div
                          key={a.id}
                          className="flex items-center justify-between py-2 px-3 bg-gray-50 rounded-md"
                        >
                          <div>
                            <p className="text-sm font-medium text-gray-800">{a.name || a.type}</p>
                            {a.description && (
                              <p className="text-xs text-gray-500">{a.description}</p>
                            )}
                          </div>
                          <span className="text-sm font-semibold text-gray-900">
                            {fmt(a.value)}
                          </span>
                        </div>
                      ),
                    )}
                  </div>
                )}
              </div>

              {/* Liabilities */}
              <div>
                <h4 className="text-sm font-semibold text-gray-700 mb-3">Liabilities</h4>
                {(p?.liabilities || []).length === 0 ? (
                  <EmptyBox message="No liabilities recorded." small />
                ) : (
                  <div className="space-y-2">
                    {(p?.liabilities || []).map(
                      (l: {
                        id: string;
                        name?: string;
                        type?: string;
                        outstandingBalance?: number;
                        monthlyPayment?: number;
                        interestRate?: number;
                      }) => (
                        <div
                          key={l.id}
                          className="flex items-center justify-between py-2 px-3 bg-gray-50 rounded-md"
                        >
                          <div>
                            <p className="text-sm font-medium text-gray-800">{l.name || l.type}</p>
                            {(l.monthlyPayment || 0) > 0 && (
                              <p className="text-xs text-gray-500">
                                {fmt(l.monthlyPayment)}/m
                                {(l.interestRate || 0) > 0 ? ` · ${l.interestRate}% interest` : ''}
                              </p>
                            )}
                          </div>
                          <span className="text-sm font-semibold text-gray-900">
                            {fmt(l.outstandingBalance)}
                          </span>
                        </div>
                      ),
                    )}
                  </div>
                )}
              </div>
            </div>

            {totalMonthlyDebt > 0 && (
              <div className="contents">
                <Separator className="my-1" />
                <div className="flex items-center justify-between px-3">
                  <p className="text-sm text-gray-500">Total monthly debt obligations</p>
                  <span className="text-sm font-semibold text-gray-700">
                    {fmt(totalMonthlyDebt)}/m
                  </span>
                </div>
              </div>
            )}

            {/* Net Worth History */}
            <div className="pt-2">
              <NetWorthHistory
                clientId={client.id}
                currentTotalAssets={totalAssets}
                currentTotalLiabilities={totalLiabilities}
                currentNetWorth={netWorth}
                currentPolicyCount={allPolicies.length}
                currentMonthlyPremiums={totalAllPremiums}
                currentRetirementValue={retirementCurrentValue}
                currentInvestmentValue={investmentCurrentValue}
                assetBreakdown={(p?.assets || []).map((a: { type?: string; value?: number }) => ({
                  type: a.type || 'Other',
                  value: Number(a.value) || 0,
                }))}
                liabilityBreakdown={(p?.liabilities || []).map(
                  (l: { type?: string; outstandingBalance?: number }) => ({
                    type: l.type || 'Other',
                    balance: Number(l.outstandingBalance) || 0,
                  }),
                )}
                mode={mode}
              />
            </div>
          </div>
        </OverviewPanel>

        {/* ─── Financial Reviews ───────────────────────────────────────── */}
        {!isClient && (
          <OverviewPanel
            value="reviews"
            asCard={!isClient}
            wide
            header={
              <>
                <div className="flex items-center justify-center h-8 w-8 rounded-md bg-gray-100 flex-shrink-0">
                  <ClipboardCheck className="h-4 w-4 text-gray-500" />
                </div>
                <span className="text-sm font-semibold text-gray-800">
                  {isClient ? 'My Financial Reviews' : 'Financial reviews'}
                </span>
                {fnaOverdue > 0 && (
                  <Badge
                    variant="outline"
                    className="text-xs px-1.5 py-0 h-5 border-red-200 text-red-600 bg-red-50"
                  >
                    {fnaOverdue} {isClient ? 'due' : 'overdue'}
                  </Badge>
                )}
                <span className="text-xs text-gray-400 ml-auto mr-2 hidden sm:inline truncate">
                  {fnaPublished > 0 && `${fnaPublished} published`}
                  {fnaPublished > 0 && fnaInProgress > 0 && ' · '}
                  {fnaInProgress > 0 && `${fnaInProgress} in progress`}
                  {fnaPublished === 0 &&
                    fnaInProgress === 0 &&
                    (isClient ? 'Start a financial discovery' : 'No reviews conducted')}
                </span>
              </>
            }
          >
            <div className="px-5 py-4">
              <div className="flex items-center gap-4 mb-5 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <div className="h-2.5 w-2.5 rounded-full bg-green-500" />
                  <span className="text-sm text-gray-600">
                    {fnaPublished} {isClient ? 'Complete' : 'Published'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                  <span className="text-sm text-gray-600">{fnaInProgress} In Progress</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="h-2.5 w-2.5 rounded-full bg-gray-300" />
                  <span className="text-sm text-gray-600">
                    {FNA_MODULES.length - fnaPublished - fnaInProgress} Not Started
                  </span>
                </div>
                {fnaOverdue > 0 && (
                  <div className="flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 text-red-500" />
                    <span className="text-sm text-red-600 font-medium">
                      {fnaOverdue} {isClient ? 'review due' : 'overdue for review'}
                    </span>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {fnaStatuses.map((fna) => (
                  <FNAStatusCard key={fna.key} fna={fna} mode={mode} />
                ))}
              </div>
            </div>
          </OverviewPanel>
        )}

        {/* ─── Documents & Compliance ─────────────────────────────────── */}
        <OverviewPanel
          value="documents"
          asCard={!isClient}
          header={
            <>
              <div className="flex items-center justify-center h-8 w-8 rounded-md bg-gray-100 flex-shrink-0">
                <FileCheck className="h-4 w-4 text-gray-500" />
              </div>
              <span className="text-sm font-semibold text-gray-800">
                {isClient ? 'My Documents' : 'Documents & compliance'}
              </span>
              {(() => {
                const applicable = documentChecklist.filter((d) => d.status !== 'not-applicable');
                const available = applicable.filter((d) => d.status === 'available').length;
                const total = applicable.length;
                return total > 0 ? (
                  <span className="text-xs text-gray-400 ml-auto mr-2 hidden sm:inline">
                    {available}/{total} on file
                  </span>
                ) : null;
              })()}
            </>
          }
        >
          <div className="px-5 py-4">
            <DocumentsChecklist documents={documentChecklist} mode={mode} />
          </div>
        </OverviewPanel>

        {/* ─── 7. Dependants & Family ─────────────────────────────────── */}
        <OverviewPanel
          value="dependants"
          asCard={!isClient}
          header={
            <>
              <div className="flex items-center justify-center h-8 w-8 rounded-md bg-gray-100 flex-shrink-0">
                <Users className="h-4 w-4 text-gray-500" />
              </div>
              <span className="text-sm font-semibold text-gray-800">
                {isClient ? 'My Family' : 'Dependants & family'}
              </span>
              {(p?.familyMembers || []).length > 0 && (
                <Badge variant="secondary" className="text-xs px-1.5 py-0 h-5">
                  {(p?.familyMembers || []).length}
                </Badge>
              )}
              <span className="text-xs text-gray-400 ml-auto mr-2 hidden sm:inline truncate">
                {(p?.familyMembers || []).length > 0
                  ? `${(p?.familyMembers || []).length} ${(p?.familyMembers || []).length === 1 ? 'member' : 'members'}${dependants.length > 0 ? ` · ${dependants.length} dependent` : ''}`
                  : 'No family members recorded'}
              </span>
            </>
          }
        >
          <div className="px-5 py-4">
            {(p?.familyMembers || []).length === 0 ? (
              <EmptyBox
                message={
                  isClient
                    ? 'No family members on file. Contact your adviser to update your records.'
                    : 'No family members recorded. Add dependants in the Personal Details tab.'
                }
              />
            ) : (
              <div className="overflow-x-auto -mx-5">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-gray-50/80">
                      <TableHead className="text-xs font-semibold text-gray-600 pl-5">
                        Name
                      </TableHead>
                      <TableHead className="text-xs font-semibold text-gray-600">
                        Relationship
                      </TableHead>
                      <TableHead className="text-xs font-semibold text-gray-600">Age</TableHead>
                      <TableHead className="text-xs font-semibold text-gray-600 text-center hidden sm:table-cell">
                        Financially Dependent
                      </TableHead>
                      <TableHead className="text-xs font-semibold text-gray-600 text-center pr-5 hidden sm:table-cell">
                        Estate Planning
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(p?.familyMembers || []).map(
                      (m: {
                        id: string;
                        fullName: string;
                        relationship?: string;
                        dateOfBirth?: string;
                        isFinanciallyDependent?: boolean;
                        isIncludedInEstatePlanning?: boolean;
                      }) => {
                        const memberAge = calcAge(m.dateOfBirth);
                        return (
                          <TableRow key={m.id} className="hover:bg-gray-50/50">
                            <TableCell className="text-xs text-gray-900 font-medium pl-5">
                              {m.fullName}
                            </TableCell>
                            <TableCell className="text-xs text-gray-600">
                              {m.relationship || '-'}
                            </TableCell>
                            <TableCell className="text-xs text-gray-600">
                              {memberAge !== null ? `${memberAge} yrs` : '-'}
                            </TableCell>
                            <TableCell className="text-center hidden sm:table-cell">
                              <StatusDot active={!!m.isFinanciallyDependent} />
                            </TableCell>
                            <TableCell className="text-center pr-5 hidden sm:table-cell">
                              <StatusDot active={!!m.isIncludedInEstatePlanning} />
                            </TableCell>
                          </TableRow>
                        );
                      },
                    )}
                  </TableBody>
                </Table>
              </div>
            )}
            {dependants.length > 0 && (
              <p className="text-sm text-gray-500 mt-3 px-1">
                {dependants.length} financially dependent{' '}
                {dependants.length === 1 ? 'member' : 'members'} —
                {isClient
                  ? ' this is factored into your life cover and income protection needs.'
                  : ' this impacts life cover and income protection recommendations.'}
              </p>
            )}
          </div>
        </OverviewPanel>

        {/* ─── 8. Recent Activity ─────────────────────────────────────── */}
        <OverviewPanel
          value="activity"
          asCard={!isClient}
          header={
            <>
              <div className="flex items-center justify-center h-8 w-8 rounded-md bg-gray-100 flex-shrink-0">
                <Clock className="h-4 w-4 text-gray-500" />
              </div>
              <span className="text-sm font-semibold text-gray-800">
                {isClient ? 'My Activity' : 'Recent activity'}
              </span>
              {enrichedActivityEvents.length > 0 && (
                <Badge variant="secondary" className="text-xs px-1.5 py-0 h-5">
                  {enrichedActivityEvents.length}
                </Badge>
              )}
              <span className="text-xs text-gray-400 ml-auto mr-2 hidden sm:inline truncate">
                {enrichedActivityEvents.length > 0
                  ? `${enrichedActivityEvents.length} events · last: ${fmtRelative(enrichedActivityEvents[0]?.timestamp || '')}`
                  : 'No activity recorded'}
              </span>
            </>
          }
        >
          <div className="px-5 py-4">
            {loadingActivity ? (
              <div className="space-y-3">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <Skeleton className="h-8 w-8 rounded-full" />
                    <div className="flex-1 space-y-1.5">
                      <Skeleton className="h-3.5 w-48" />
                      <Skeleton className="h-3 w-24" />
                    </div>
                  </div>
                ))}
              </div>
            ) : enrichedActivityEvents.length === 0 ? (
              <EmptyBox message="No activity recorded yet." />
            ) : (
              <div className="contents">
                <div className="relative">
                  <div className="absolute left-4 top-4 bottom-4 w-px bg-gray-200 print:hidden" />
                  <div className="space-y-0">
                    {visibleEvents.map((evt, idx) => (
                      <TimelineEvent
                        key={evt.id}
                        event={evt}
                        isLast={idx === visibleEvents.length - 1}
                      />
                    ))}
                  </div>
                </div>
                {enrichedActivityEvents.length > INITIAL_ACTIVITY_COUNT && (
                  <div className="mt-4 text-center print:hidden">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-xs text-gray-500"
                      onClick={() => setActivityExpanded(!activityExpanded)}
                    >
                      {activityExpanded ? (
                        <div className="contents">
                          <ChevronUp className="h-3.5 w-3.5 mr-1" /> Show less
                        </div>
                      ) : (
                        <div className="contents">
                          <ChevronDown className="h-3.5 w-3.5 mr-1" /> Show all{' '}
                          {enrichedActivityEvents.length} events
                        </div>
                      )}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </OverviewPanel>
      </OverviewPanels>

      {/* ─── Print Footer ────────────────────────────────────────────── */}
      <div className="hidden print:block print:mt-8 border-t pt-4">
        <p className="text-[10px] text-gray-400 text-center">
          {isClient
            ? 'This report is generated by Navigate Wealth and is intended for informational purposes only. The information contained herein is based on data captured as at the date of generation and should be reviewed with your financial adviser. Navigate Wealth is a licensed Financial Services Provider.'
            : "This report is generated from Navigate Wealth's client management system and is intended for advisory purposes only. The information contained herein is based on data captured as at the date of generation and should be independently verified. Navigate Wealth is a licensed Financial Services Provider."}
        </p>
      </div>
    </div>
  );
}
