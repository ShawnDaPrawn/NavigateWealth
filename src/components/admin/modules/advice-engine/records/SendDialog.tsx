/** Who gets the record to sign, and at which address. */
import { useState } from 'react';
import { toast } from 'sonner';
import { isEmailAddress } from '../../../../../shared/email/emailAddress';
import { signersOf, signingOrder } from '../../../../../shared/advice-records/signing';
import {
  adviceRecordsApi,
  AdviceRecordsApiError,
  type ShownRecord,
} from '../../../../../utils/advice-records/adviceRecordsApi';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/dialog';
import { Input } from '../../../../ui/input';
import { Label } from '../../../../ui/label';
import { DsButton } from '../../../layout/page';
import { sendForSignature } from './sendForSignature';

export function SendDialog({
  shown,
  onShown,
  onClose,
}: {
  shown: ShownRecord;
  onShown: (shown: ShownRecord) => void;
  onClose: () => void;
}) {
  const [signers, setSigners] = useState(() => signersOf(shown.record.content));
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const inTurn = signingOrder(shown.places, signers) === 'sequential';
  const choice = shown.places.some(({ kind }) => kind === 'choice');

  const send = async () => {
    setTried(true);
    if (!signers.every(({ email }) => isEmailAddress(email.trim()))) return;
    setSending(true);
    try {
      const refused = await sendForSignature(shown, signers, onShown);
      if (refused.length === 0) toast.success('Sent for signature');
      else
        toast.error(
          `The record is out for signature, but no email could be sent to ${refused.join(', ')}. Send a reminder from E-Signature.`,
        );
      onShown(await adviceRecordsApi.get(shown.record.id));
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'That did not work. Try again.');
      if (error instanceof AdviceRecordsApiError && error.code === 'RECORD_SENT') {
        // Somebody else sent it: show how far that is.
        onShown(await adviceRecordsApi.get(shown.record.id).catch(() => shown));
        onClose();
      } else setSending(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !sending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Send for signature</DialogTitle>
          <DialogDescription>
            {inTurn
              ? 'They sign in this order. Each one gets an email when the one before has signed.'
              : 'Each of them gets an email with a link to read and sign the record.'}
            {choice && ` ${signers[0].name} also chooses whether to go ahead.`}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          {signers.map(({ role, name, email }, at) => {
            const wrong = tried && !isEmailAddress(email.trim());
            return (
              <div key={role} className="grid gap-1.5">
                <Label htmlFor={`sign-${role}`}>
                  {name || 'Adviser'}
                  <span className="font-normal text-nw-text-3">
                    {role === 'adviser' ? 'Adviser' : 'Client'}
                  </span>
                </Label>
                <Input
                  id={`sign-${role}`}
                  type="email"
                  autoComplete="off"
                  disabled={sending}
                  value={email}
                  aria-invalid={wrong}
                  aria-describedby={wrong ? `sign-${role}-wrong` : undefined}
                  onChange={(event) =>
                    setSigners((now) =>
                      now.map((one, i) => (i === at ? { ...one, email: event.target.value } : one)),
                    )
                  }
                />
                {wrong && (
                  <p id={`sign-${role}-wrong`} className="m-0 text-[13px] text-red-700">
                    Add an email address to send it to.
                  </p>
                )}
              </div>
            );
          })}
        </div>
        <DialogFooter>
          <DsButton disabled={sending} onClick={onClose}>
            Cancel
          </DsButton>
          <DsButton variant="primary" disabled={sending} onClick={() => void send()}>
            {sending ? 'Sending' : 'Send'}
          </DsButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
