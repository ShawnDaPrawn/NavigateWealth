/** The Submissions screen while it loads: its header, four figures, filters and rows. */
import { Skeleton } from '../../../../ui/skeleton';
import { DsCard, DsPage, DsStats } from '../../../layout/page';

/** Everything under the header, while the submissions load. */
export function InboxSkeleton() {
  return (
    <div role="status" aria-label="Loading submissions" className="space-y-5">
      <span className="sr-only">Loading submissions</span>
      <DsStats>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[92px] rounded-lg" />
        ))}
      </DsStats>
      <div className="flex flex-wrap justify-between gap-2">
        <Skeleton className="h-10 w-52" />
        <Skeleton className="h-10 w-64" />
      </div>
      <DsCard>
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="border-b border-nw-line-2 px-4 py-3 last:border-0">
            <Skeleton className="h-11" />
          </div>
        ))}
      </DsCard>
    </div>
  );
}

export function SubmissionsSkeleton() {
  return (
    <DsPage>
      <div className="space-y-2">
        <Skeleton className="h-9 w-52" />
        <Skeleton className="h-5 w-full max-w-xl" />
      </div>
      <InboxSkeleton />
    </DsPage>
  );
}
