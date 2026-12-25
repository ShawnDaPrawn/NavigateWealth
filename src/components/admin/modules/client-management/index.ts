/**
 * client-management module — public API.
 *
 * Pure re-export barrel: the module component lives in ClientManagementModule.tsx.
 * Everything other modules and outside code may use is named here, so the
 * module's internals stay private (see .dependency-cruiser.cjs).
 */
export { ClientManagementModule } from './ClientManagementModule';

// --- public API used by other modules and by code outside admin/modules ---
export { clientApi } from './api';
export { ClientManagementSkeleton } from './components/ClientManagementSkeleton';
export { ClientOverviewTab } from './components/ClientOverviewTab';
export { useClientOverviewData } from './components/clientOverview/useClientOverviewData';
export type { ClientOverviewData } from './components/clientOverview/useClientOverviewData';
// Portal Home reads the overview's facts the way the overview does.
export {
  assessRiskCover,
  extractRetirementResults,
  extractRiskFinalNeeds,
} from './components/clientOverview/fnaExtract';
export { medicalDependantCount, ownCover } from './components/clientOverview/policyFields';
// The portal Home is the client's view of the adviser's Overview: the same
// cards, in the client's words.
export { PositionHero } from './components/overview/PositionHero';
export { AttentionCard } from './components/overview/AttentionCard';
export type { AttentionItem } from './components/overview/AttentionCard';
export { PlanTable, MeasuredRow as PlanMeasuredRow } from './components/overview/PlanTable';
export type { PlanRow } from './components/clientOverview/planRows';
export { PortfolioCard } from './components/overview/PortfolioCard';
export { planRowsFor } from './components/clientOverview/planRows';
export type { Policy as OverviewPolicy } from './components/clientOverview/policyFields';
export { fetchClientList } from './hooks/useClientList';
export { normalizeClientProfileKv } from './normalizeClientProfileKv';
export type { ApiUser, Client } from './types';
