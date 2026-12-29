/**
 * The Overview tab of a client's file: loads the client's figures, hands
 * Refresh and Download PDF up to the page header, and shows the record
 * (`overview/RecordOverview.tsx`). What the client sees of the same figures is
 * the portal's own Home (`src/components/portal/home/HomeSummary.tsx`).
 */
import { useEffect } from 'react';
import type { Client } from '../types';
import { ErrorState } from '../../../layout/page';
import type { ActionItem } from './clientOverview/actionItems';
import { useClientOverviewData } from './clientOverview/useClientOverviewData';
import { OverviewSkeleton } from './overview/OverviewSkeleton';
import { RecordOverview } from './overview/RecordOverview';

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
  /** Refresh and Download PDF live in the page header; the Overview hands them up. */
  onRegisterActions: (actions: OverviewActions | null) => void;
  /** Opens another tab of the client page (the direct action on an item). */
  onOpenTab?: (tab: OverviewTarget) => void;
}

export function ClientOverviewTab({
  client,
  onRegisterActions,
  onOpenTab,
}: ClientOverviewTabProps) {
  const overview = useClientOverviewData(client);
  const {
    loadError,
    allPolicies,
    error,
    generatingPDF,
    handleDownloadPDF,
    loadingPolicies,
    loadingProfile,
    profile,
    refreshAll,
  } = overview;

  // Hand the actions up only once the figures the PDF is built from have
  // loaded: a Download PDF clicked from another tab waits for them, instead
  // of exporting an empty profile and zero balances.
  const isLoading = loadingProfile || loadingPolicies;
  useEffect(() => {
    onRegisterActions(
      isLoading
        ? null
        : {
            refresh: refreshAll,
            downloadPdf: handleDownloadPDF,
            generatingPdf: generatingPDF,
          },
    );
  }, [onRegisterActions, isLoading, refreshAll, handleDownloadPDF, generatingPDF]);
  useEffect(() => () => onRegisterActions(null), [onRegisterActions]);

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

  return (
    <div className="space-y-4 animate-in fade-in duration-500 print:space-y-6" id="client-overview">
      <RecordOverview
        overview={overview}
        clientId={client.id}
        actionFor={actionFor}
        onOpenTab={onOpenTab}
      />
      <div className="hidden print:block print:mt-8 border-t pt-4">
        <p className="text-[10px] text-gray-400 text-center">
          This report is generated from Navigate Wealth's client management system and is intended
          for advisory purposes only. The information contained herein is based on data captured as
          at the date of generation and should be independently verified. Navigate Wealth is a
          licensed Financial Services Provider.
        </p>
      </div>
    </div>
  );
}
