/**
 * Your instructions — the changes the client has asked for on their policies,
 * and where each is, on the Policies rail.
 *
 * The status is the one the practice sets in the admin Submissions inbox.
 * With none sent yet, the card says what an instruction is for.
 */
import { useQuery } from '@tanstack/react-query';
import { cn } from '../../ui/utils';
import { policyUpdatedDate } from '../../portal/policyUpdated';
import {
  changeRequestKeys,
  changeRequestStatusLabel,
  listChangeRequests,
  type ClientChangeRequest,
} from './changeRequestApi';

const STATUS_TONE: Record<string, string> = {
  new: 'info',
  pending: 'warn',
  completed: 'ok',
  archived: '',
};

function policyLabel(request: ClientChangeRequest): string {
  return [request.provider, request.productName].filter(Boolean).join(' ') || request.serviceLabel;
}

function sentOn(value: string): string {
  const date = policyUpdatedDate(value);
  return date ? `Sent ${date}` : '';
}

export function YourRequests({ onNew }: { onNew?: () => void }) {
  const { data = [] } = useQuery({
    queryKey: changeRequestKeys.mine,
    queryFn: listChangeRequests,
    staleTime: 60 * 1000,
  });
  const open = data.filter((r) => r.status === 'new' || r.status === 'pending').length;

  return (
    <section aria-labelledby="your-requests-title" className="ds-card min-w-0 overflow-hidden">
      <div className="ds-card-h">
        <div className="min-w-0">
          <h2 id="your-requests-title" className="ds-h2">
            Your instructions
          </h2>
          <p className="ds-meta">
            {data.length === 0
              ? 'None sent yet'
              : open > 0
                ? `${open} in progress`
                : 'All dealt with'}
          </p>
        </div>
        {onNew && (
          <button
            type="button"
            onClick={onNew}
            className="-mr-2 inline-flex min-h-[44px] shrink-0 items-center rounded-md px-2 text-[13px] font-semibold text-nw-violet hover:bg-nw-violet-tint"
          >
            Give an instruction
          </button>
        )}
      </div>
      {data.length === 0 ? (
        <p className="ds-meta px-5 py-4">
          Ask us to change one of your policies. Each instruction shows here until we have dealt
          with it.
        </p>
      ) : (
        <ul>
          {data.map((request) => (
            <li
              key={request.id}
              className="flex items-start justify-between gap-3 border-t border-nw-line-soft px-5 py-3 first:border-t-0"
            >
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-nw-ink">{request.changeTypeLabel}</p>
                <p className="text-[13px] text-nw-text">{policyLabel(request)}</p>
                <p className="ds-meta">
                  {[request.policyNumber, sentOn(request.submittedAt)].filter(Boolean).join(' · ')}
                </p>
              </div>
              <span
                className={cn(
                  'ds-pill shrink-0 whitespace-nowrap',
                  STATUS_TONE[request.status] ?? 'info',
                )}
              >
                {changeRequestStatusLabel(request.status)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
