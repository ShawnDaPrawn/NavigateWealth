/**
 * The RMCP tab: risk reports, the people they cover, the configuration that
 * scores them, the screening lists and the automatic reviews.
 *
 * A report (?report), a person (?subject) or a screening list (?list) opens in
 * place of the tab's own views.
 */
import { useEffect, useRef } from 'react';
import { Tabs, TabsContent } from '../../../../ui/tabs';
import { Notice, SegmentedList, SegmentedTrigger, useUrlState } from '../../../layout/page';
import { isEntityKind } from '../../../../../shared/compliance';
import { complianceApi } from '../api';
import { useComplianceAccess, useComplianceMutation, useReport, useRmcp } from '../hooks';
import { RMCP_VIEWS, type CompliancePages, type RmcpView } from '../pages';
import { BackLink, LoadFailed, LoadingRows } from '../parts';
import { AutomationPage } from './AutomationPage';
import { ConfigPage } from './ConfigPage';
import { EntityPage } from './EntityPage';
import { ListDetail } from './ListDetail';
import { ListsPage } from './ListsPage';
import { PeopleList } from './PeopleList';
import { ReportView } from './ReportView';
import { ReportWizard } from './ReportWizard';
import { ReportsList } from './ReportsList';
import { SubjectPage } from './SubjectPage';

const VIEWS: ReadonlyArray<{ id: RmcpView; label: string }> = [
  { id: 'reports', label: 'Reports' },
  { id: 'people', label: 'People' },
  { id: 'config', label: 'Configuration' },
  { id: 'lists', label: 'Screening lists' },
  { id: 'automation', label: 'Automation' },
];

export function RmcpTab({ pages }: { pages: CompliancePages }) {
  const [view, setView] = useUrlState<RmcpView>('rview', 'reports', RMCP_VIEWS);
  const access = useComplianceAccess();
  const rmcp = useRmcp();

  // Ratings that are about to expire get a draft review. Once per visit: the
  // server skips anyone who already has one.
  const startDue = useComplianceMutation(complianceApi.startDueReviews);
  const asked = useRef(false);
  const hasLive = Boolean(rmcp.data?.live);
  useEffect(() => {
    if (asked.current || !hasLive || !access.canCreate) return;
    asked.current = true;
    startDue.mutate(undefined);
  }, [hasLive, access.canCreate, startDue]);

  if (pages.reportId) return <ReportPage id={pages.reportId} pages={pages} />;
  if (pages.subject) {
    return isEntityKind(pages.subject.kind) ? (
      <EntityPage subject={pages.subject} pages={pages} />
    ) : (
      <SubjectPage subject={pages.subject} pages={pages} />
    );
  }
  if (pages.listId) return <ListDetail listId={pages.listId} pages={pages} />;

  return (
    <Tabs value={view} onValueChange={(v) => setView(v as RmcpView)} className="gap-5">
      <SegmentedList aria-label="RMCP views">
        {VIEWS.map((v) => (
          <SegmentedTrigger key={v.id} value={v.id}>
            {v.label}
          </SegmentedTrigger>
        ))}
      </SegmentedList>

      {rmcp.data && !rmcp.data.live && view !== 'config' && (
        <Notice
          kind="attention"
          title="The RMCP has not been approved yet."
          action={
            <button
              type="button"
              className="text-sm font-semibold underline"
              onClick={() => pages.openRmcp('config')}
            >
              Open the configuration
            </button>
          }
        >
          Risk reports can start once the key individual approves the first version.
        </Notice>
      )}

      <TabsContent value="reports">
        <ReportsList pages={pages} />
      </TabsContent>
      <TabsContent value="people">
        <PeopleList pages={pages} />
      </TabsContent>
      <TabsContent value="config">
        <ConfigPage pages={pages} />
      </TabsContent>
      <TabsContent value="lists">
        <ListsPage pages={pages} />
      </TabsContent>
      <TabsContent value="automation">
        <AutomationPage pages={pages} />
      </TabsContent>
    </Tabs>
  );
}

/** One report: the wizard while it is still a draft, the finished record after. */
function ReportPage({ id, pages }: { id: string; pages: CompliancePages }) {
  const report = useReport(id);
  if (report.isLoading) return <LoadingRows rows={6} label="Loading the report" />;
  if (!report.data) {
    return (
      <div className="grid gap-3">
        <BackLink onClick={pages.close}>Back to reports</BackLink>
        <LoadFailed what="This report" onRetry={() => void report.refetch()} />
      </div>
    );
  }
  return report.data.status === 'draft' ? (
    <ReportWizard report={report.data} pages={pages} />
  ) : (
    <ReportView report={report.data} pages={pages} />
  );
}
