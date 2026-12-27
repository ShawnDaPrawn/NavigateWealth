import { toast } from 'sonner';

/** Say what became of a document that was sent. A refused email used to pass for a sent one. */
export function announceSent(refused: string[] = []): void {
  if (refused.length === 0) toast.success('Document sent for signature!');
  else
    toast.error(
      `The document is sent, but no email could be sent to ${refused.join(', ')}. Send a reminder to try again.`,
    );
}

/** The same for one document of a bulk send: how its row in the list ends. */
export const bulkOutcome = (refused: string[] = []) =>
  refused.length === 0
    ? { status: 'sent' as const }
    : {
        status: 'failed' as const,
        errorMessage: 'The email was refused. Open the envelope and send a reminder.',
      };
