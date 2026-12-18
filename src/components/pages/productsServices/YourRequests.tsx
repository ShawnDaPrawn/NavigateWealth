/**
 * Your requests — the change requests the client has sent, and where each is.
 *
 * Shown only when there is at least one. The status is the one the practice
 * sets in the admin Submissions inbox.
 */
import { useQuery } from '@tanstack/react-query';
import { policyUpdatedDate } from '../../portal/policyUpdated';
import { CARD, CARD_H, H2, META, PILL, STRONG, type Tone } from '../../portal/ui/nw';
import {
  changeRequestKeys,
  changeRequestStatusLabel,
  listChangeRequests,
  type ClientChangeRequest,
} from './changeRequestApi';

const STATUS_TONE: Record<string, Tone> = {
  new: 'info',
  pending: 'warn',
  completed: 'ok',
  archived: 'plain',
};

function policyLabel(request: ClientChangeRequest): string {
  return [request.provider, request.productName].filter(Boolean).join(' ') || request.serviceLabel;
}

function sentOn(value: string): string {
  const date = policyUpdatedDate(value);
  return date ? `Sent ${date}` : '';
}

export function YourRequests({ className = '' }: { className?: string }) {
  const { data } = useQuery({
    queryKey: changeRequestKeys.mine,
    queryFn: listChangeRequests,
    staleTime: 60 * 1000,
  });

  if (!data || data.length === 0) return null;

  return (
    <section aria-labelledby="your-requests-title" className={`${CARD} ${className}`}>
      <div className={CARD_H}>
        <h2 id="your-requests-title" className={H2}>
          Your requests
        </h2>
      </div>
      <ul className="divide-y divide-[#ece7de]">
        {data.map((request) => (
          <li
            key={request.id}
            className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
          >
            <div className="min-w-0">
              <p className={STRONG}>{request.changeTypeLabel}</p>
              <p className="text-[14px] text-[#3d4556]">
                {policyLabel(request)}
                {request.policyNumber ? ` · ${request.policyNumber}` : ''}
              </p>
              <p className={META}>{sentOn(request.submittedAt)}</p>
            </div>
            <span
              className={`self-start sm:self-center ${PILL[STATUS_TONE[request.status] ?? 'info']}`}
            >
              {changeRequestStatusLabel(request.status)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
