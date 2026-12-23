import { AlertTriangle, CheckCircle2, Clock, XCircle } from 'lucide-react';
import { Button } from '../../../../../ui/button';
import type { CampaignSendResult } from '../../types';

interface SendOutcomeProps {
  /** What the server said, or when a scheduled message will go out. */
  outcome: CampaignSendResult | { scheduledFor: string };
  onReset: () => void;
  onRetry: () => void;
  onViewHistory?: () => void;
}

const people = (n: number) => `${n} ${n === 1 ? 'recipient' : 'recipients'}`;

function describe(outcome: SendOutcomeProps['outcome']) {
  if ('scheduledFor' in outcome) {
    return {
      tone: 'success' as const,
      title: 'Message scheduled',
      text: `Your message will be sent on ${outcome.scheduledFor}. You can cancel it in History until then.`,
    };
  }
  const { status, sent, total, failureReason } = outcome;
  const reason = failureReason ? ` Reason: ${failureReason}` : '';
  if (status === 'completed') {
    return {
      tone: 'success' as const,
      title: 'Message sent',
      text: `It was sent to ${people(sent)}.`,
    };
  }
  if (status === 'sending') {
    return {
      tone: 'waiting' as const,
      title: 'Still sending',
      text: 'Your message is on its way. History shows the result when it is done.',
    };
  }
  if (status === 'partial') {
    return {
      tone: 'warning' as const,
      title: 'Some recipients did not get it',
      text: `It was sent to ${sent} of ${people(total ?? sent)}.${reason}`,
    };
  }
  // A send that stopped part-way has no count: some may have received it.
  if (total === null) {
    return {
      tone: 'warning' as const,
      title: 'The send did not finish',
      text: failureReason ?? 'Check History before sending it again.',
    };
  }
  return {
    tone: 'error' as const,
    title: 'Message not sent',
    text: `No email went out to your ${people(total)}.${reason}`,
  };
}

const TONES = {
  success: { Icon: CheckCircle2, className: 'bg-green-100 text-green-600' },
  waiting: { Icon: Clock, className: 'bg-blue-100 text-blue-600' },
  warning: { Icon: AlertTriangle, className: 'bg-amber-100 text-amber-600' },
  error: { Icon: XCircle, className: 'bg-red-100 text-red-600' },
};

/** The end of the wizard: what happened to the message. */
export function SendOutcome({ outcome, onReset, onRetry, onViewHistory }: SendOutcomeProps) {
  const { tone, title, text } = describe(outcome);
  const { Icon, className } = TONES[tone];
  return (
    <div className="flex flex-col items-center justify-center space-y-6 py-16" role="status">
      <div className={`flex h-24 w-24 items-center justify-center rounded-full ${className}`}>
        <Icon className="h-12 w-12" aria-hidden="true" />
      </div>
      <div className="max-w-xl space-y-2 text-center">
        <h2 className="text-3xl font-bold text-gray-900">{title}</h2>
        <p className="text-lg text-muted-foreground">{text}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {onViewHistory && (
          <Button onClick={onViewHistory} variant="outline">
            View in History
          </Button>
        )}
        {tone === 'error' ? (
          <Button onClick={onRetry}>Back to the message</Button>
        ) : (
          <Button onClick={onReset}>Start a new message</Button>
        )}
      </div>
    </div>
  );
}
