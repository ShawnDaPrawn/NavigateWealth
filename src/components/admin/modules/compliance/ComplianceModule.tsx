/**
 * Compliance — how the practice shows it follows FICA, FAIS and POPIA.
 *
 *   Overview      — what needs attention today, recurring obligations and
 *                   adviser file reviews
 *   RMCP          — the Risk Management and Compliance Programme: risk reports
 *                   on clients and staff, the people they cover, the
 *                   configuration that scores them, screening lists and
 *                   automatic reviews
 *   Registers     — every register the practice must keep
 *   Legal         — the firm's legal documents
 *   Forms         — the practice's forms and letters, and the builder
 *
 * One report, person, screening list or register opens as a page of its own:
 * the module header and tabs step aside while it is open. Where you are lives
 * in the address bar (see `pages.ts`).
 */
import { lazy, Suspense, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Tabs, TabsContent } from '../../../ui/tabs';
import {
  NavTabsList,
  NavTabsTrigger,
  PageHeader,
  useBreadcrumbTrail,
  useUrlState,
} from '../../layout/page';
import { registerById } from '../../../../shared/compliance';
import { useOverview } from './hooks';
import { TAB_IDS, useCompliancePages, type Tab } from './pages';
import { PageTitleContext } from './pageTitle';
import { LoadingRows } from './parts';
import { OverviewTab } from './overview/OverviewTab';
import { RmcpTab } from './rmcp/RmcpTab';
import { RegistersTab } from './registers/RegistersTab';

const LegalTab = lazy(() => import('./LegalTab'));
const FormsTab = lazy(() => import('./FormsTab'));

const TABS = [
  { id: 'overview', label: 'Overview', description: 'What needs attention across the practice' },
  { id: 'rmcp', label: 'RMCP', description: 'Risk reports, screening and the programme itself' },
  { id: 'registers', label: 'Registers', description: 'Every register the practice must keep' },
  { id: 'legal', label: 'Legal', description: 'The firm’s legal documents' },
  { id: 'forms', label: 'Forms', description: 'The practice’s forms and letters' },
] as const satisfies readonly { id: Tab; label: string; description: string }[];

export function ComplianceModule() {
  const [chosenTab, setTab] = useUrlState<Tab>('tab', 'overview', TAB_IDS);
  const pages = useCompliancePages();
  // A link that names a record but not its tab still lands on the right screen.
  const tab: Tab =
    pages.reportId || pages.subject || pages.listId
      ? 'rmcp'
      : pages.registerId
        ? 'registers'
        : chosenTab;
  const { data: overview } = useOverview();
  const [pageTitle, setPageTitle] = useState('');

  const tabLabel = TABS.find((t) => t.id === tab)?.label ?? '';
  const [params] = useSearchParams();
  // A form, a form being built or a legal document being edited is a page too:
  // those screens keep their own address parameters from their time in Resources.
  const builderOpen =
    (tab === 'forms' && (params.has('build') || params.has('form'))) ||
    (tab === 'legal' && params.has('legalDoc'));
  const recordOpen = Boolean(pages.reportId || pages.subject || pages.listId || pages.registerId);
  const pageOpen = recordOpen || builderOpen;
  const fallbackTitle = pages.reportId
    ? 'Risk report'
    : pages.subject
      ? 'Compliance record'
      : pages.listId
        ? 'Screening list'
        : pages.registerId
          ? (registerById(pages.registerId)?.name ?? 'Register')
          : '';

  useBreadcrumbTrail(
    recordOpen
      ? [{ label: tabLabel, onClick: pages.close }, { label: pageTitle || fallbackTitle }]
      : [{ label: tabLabel }],
  );

  const rmcpAttention = overview
    ? overview.reports.awaitingApproval + overview.reports.stopped + overview.openAlerts
    : 0;

  return (
    <PageTitleContext.Provider value={setPageTitle}>
      <div className="min-h-screen pb-10">
        <div className="ds-page">
          {!pageOpen && (
            <PageHeader
              title="Compliance"
              description="Risk reports, screening, registers and the documents that keep the practice compliant."
            />
          )}

          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="gap-6">
            {!pageOpen && (
              <NavTabsList aria-label="Compliance sections">
                {TABS.map((t) => (
                  <NavTabsTrigger
                    key={t.id}
                    value={t.id}
                    title={t.description}
                    count={t.id === 'rmcp' && rmcpAttention ? rmcpAttention : undefined}
                  >
                    {t.label}
                  </NavTabsTrigger>
                ))}
              </NavTabsList>
            )}
            <TabsContent value="overview">
              <OverviewTab pages={pages} />
            </TabsContent>
            <TabsContent value="rmcp">
              <RmcpTab pages={pages} />
            </TabsContent>
            <TabsContent value="registers">
              <RegistersTab pages={pages} />
            </TabsContent>
            <TabsContent value="legal">
              <Suspense fallback={<LoadingRows label="Loading legal documents" />}>
                <LegalTab />
              </Suspense>
            </TabsContent>
            <TabsContent value="forms">
              <Suspense fallback={<LoadingRows label="Loading forms" />}>
                <FormsTab />
              </Suspense>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </PageTitleContext.Provider>
  );
}
