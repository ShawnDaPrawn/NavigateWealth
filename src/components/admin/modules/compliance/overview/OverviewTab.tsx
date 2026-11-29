/**
 * Overview: what needs attention today, the recurring duties to each
 * regulator, and adviser file reviews. Which of the three is showing lives in
 * the address (?oview=).
 */
import { DsSegmented, useUrlState } from '../../../layout/page';
import { OVERVIEW_VIEWS, type CompliancePages, type OverviewView } from '../pages';
import { FileReviewsView } from './FileReviewsView';
import { ObligationsView } from './ObligationsView';
import { TodayView } from './TodayView';

const VIEWS: ReadonlyArray<{ value: OverviewView; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'obligations', label: 'Obligations' },
  { value: 'reviews', label: 'File reviews' },
];

export function OverviewTab({ pages }: { pages: CompliancePages }) {
  const [view, setView] = useUrlState<OverviewView>('oview', 'today', OVERVIEW_VIEWS);

  return (
    <div className="flex flex-col gap-5">
      <DsSegmented
        label="Overview views"
        value={view}
        onChange={setView}
        options={VIEWS}
        className="self-start"
      />
      {view === 'today' && <TodayView pages={pages} />}
      {view === 'obligations' && <ObligationsView />}
      {view === 'reviews' && <FileReviewsView pages={pages} />}
    </div>
  );
}
