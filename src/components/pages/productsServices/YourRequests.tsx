/**
 * Your requests — the change requests the client has sent, and where each is.
 *
 * Shown only when there is at least one. The status is the one the practice
 * sets in the admin Submissions inbox.
 */
import { useQuery } from '@tanstack/react-query';
import { Badge } from '../../ui/badge';
import { policyUpdatedDate } from '../../portal/policyUpdated';
import {
  changeRequestKeys,
  changeRequestStatusLabel,
  listChangeRequests,
  type ClientChangeRequest,
} from './changeRequestApi';

const STATUS_CLASS: Record<string, string> = {
  new: 'border-gray-200 bg-gray-50 text-gray-700',
  pending: 'border-amber-200 bg-amber-50 text-amber-800',
  completed: 'border-green-200 bg-green-50 text-green-800',
  archived: 'border-gray-200 bg-white text-gray-500',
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
    <section
      aria-labelledby="your-requests-title"
      className={`rounded-lg border border-gray-200 bg-white ${className}`}
    >
      <h2
        id="your-requests-title"
        className="border-b border-gray-100 px-5 py-4 text-base font-semibold text-gray-900"
      >
        Your requests
      </h2>
      <ul className="divide-y divide-gray-100">
        {data.map((request) => (
          <li
            key={request.id}
            className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="text-sm font-medium text-gray-900">{request.changeTypeLabel}</p>
              <p className="text-sm text-gray-600">
                {policyLabel(request)}
                {request.policyNumber ? ` · ${request.policyNumber}` : ''}
              </p>
              <p className="text-xs text-gray-500">{sentOn(request.submittedAt)}</p>
            </div>
            <Badge
              variant="outline"
              className={`self-start text-xs font-medium sm:self-center ${STATUS_CLASS[request.status] ?? STATUS_CLASS.new}`}
            >
              {changeRequestStatusLabel(request.status)}
            </Badge>
          </li>
        ))}
      </ul>
    </section>
  );
}
