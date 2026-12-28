/**
 * "Ask my adviser to look at this" — shown under each of Vasco's answers in
 * the client portal.
 *
 * Vasco explains; a person advises. This is the step between the two: one
 * press sends the answer and the question behind it to the client's adviser,
 * with a note if they want to add one, and the answer then says who it went to
 * and when.
 */

import { useId, useState } from 'react';
import { CheckCircle2, Loader2, UserRoundCheck } from 'lucide-react';
import { Button } from '../../ui/button';
import { Textarea } from '../../ui/textarea';
import {
  ADVISER_NOTE_MAX,
  ADVISER_TEAM_LABEL,
  type AdviserRequestSummary,
} from '../../../shared/vasco-adviser-request';

export interface AskAdviserActionProps {
  /** The request already raised on this answer, if there is one. */
  sent: AdviserRequestSummary | null;
  /** Send it. A rejection's message is shown to the client as it is. */
  onSend: (note: string) => Promise<unknown>;
}

function sentAt(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const day = date.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });
  const time = date.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' });
  return ` on ${day} at ${time}`;
}

/** "your adviser, Thabo" when one is assigned; the team when nobody is. */
function recipient(sentTo: string): string {
  return sentTo === ADVISER_TEAM_LABEL ? sentTo : `your adviser, ${sentTo}`;
}

export function AskAdviserAction({ sent, onSend }: AskAdviserActionProps) {
  const noteId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [note, setNote] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (sent) {
    return (
      <p
        role="status"
        className="flex items-start gap-1.5 pl-1 text-xs leading-relaxed text-emerald-700"
      >
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
        <span>
          Sent to {recipient(sent.sentTo)}
          {sentAt(sent.createdAt)}. They will come back to you.
        </span>
      </p>
    );
  }

  if (!isOpen) {
    return (
      <div className="pl-1">
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-purple-100 bg-purple-50 px-2.5 py-1.5 text-xs font-medium text-[#6d28d9] transition-colors hover:border-purple-200 hover:bg-purple-100"
        >
          <UserRoundCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Ask my adviser to look at this
        </button>
      </div>
    );
  }

  const handleSend = async () => {
    setIsSending(true);
    setError(null);
    try {
      await onSend(note);
      setIsOpen(false);
      setNote('');
    } catch (err: unknown) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'We could not send that to your adviser. Please try again.',
      );
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-purple-100 bg-white p-3.5 shadow-xs">
      <div>
        <p className="text-xs font-semibold text-gray-900">Send this to your adviser</p>
        <p className="mt-0.5 text-xs leading-relaxed text-gray-500">
          They will see your question and this answer, and come back to you.
        </p>
      </div>
      <div>
        <label htmlFor={noteId} className="sr-only">
          A note for your adviser (optional)
        </label>
        <Textarea
          id={noteId}
          value={note}
          onChange={(event) => setNote(event.target.value.slice(0, ADVISER_NOTE_MAX))}
          placeholder="Add a note for your adviser (optional): what you would like them to check, or when to call."
          className="min-h-[72px] resize-y text-xs"
          disabled={isSending}
        />
      </div>
      {error && (
        <p role="alert" className="text-xs leading-relaxed text-red-600">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() => void handleSend()}
          disabled={isSending}
          className="bg-[#6d28d9] text-white hover:bg-[#5b21b6]"
        >
          {isSending ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <UserRoundCheck className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          )}
          {isSending ? 'Sending' : 'Send to my adviser'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => {
            setIsOpen(false);
            setError(null);
          }}
          disabled={isSending}
          className="text-gray-600"
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
