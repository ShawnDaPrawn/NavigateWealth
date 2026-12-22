import { Badge } from '../../../../ui/badge';
import type { CommunicationStatus } from '../types';

/** The status of one message, as History shows it. */
export const getStatusBadge = (status: CommunicationStatus | string) => {
  switch (status) {
    case 'completed':
      return <Badge className="bg-green-600 text-white border-transparent">Completed</Badge>;
    case 'sent':
      return <Badge className="bg-green-600 text-white border-transparent">Sent</Badge>;
    case 'partial':
      return (
        <Badge className="bg-amber-500 text-white border-transparent">Partially delivered</Badge>
      );
    case 'rejected':
      // Distinct from Failed on purpose: rejected is terminal (the provider
      // refused the address or the message), so re-sending the same payload
      // will not help — the address has to be fixed first.
      return (
        <Badge variant="outline" className="text-red-700 border-red-600">
          Rejected
        </Badge>
      );
    case 'scheduled':
      return (
        <Badge variant="outline" className="text-blue-600 border-blue-600">
          Scheduled
        </Badge>
      );
    case 'cancelled':
      return <Badge variant="secondary">Cancelled</Badge>;
    case 'draft':
      return <Badge variant="secondary">Draft</Badge>;
    case 'failed':
      return <Badge variant="destructive">Failed</Badge>;
    case 'sending':
      return (
        <Badge className="bg-blue-600 text-white border-transparent animate-pulse">Sending</Badge>
      );
    default:
      return <Badge variant="secondary">{status}</Badge>;
  }
};
