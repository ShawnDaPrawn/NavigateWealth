/**
 * Raise a concern. Any member of staff can: it lands in the Reports to the FIC
 * register, which only the compliance officer can open (FICA s29: nobody may
 * tip off the person a report is about).
 */
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '../../../../ui/button';
import { Input } from '../../../../ui/input';
import { Textarea } from '../../../../ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/dialog';
import { Notice } from '../../../layout/page';
import { addBusinessDays, FIC_DEADLINE_DAYS } from '../../../../../shared/compliance';
import { complianceApi, errorText, type ConcernType } from '../api';
import { useComplianceMutation } from '../hooks';
import { formatDate, today } from '../format';
import { Field } from '../parts';
import { SelectBox } from './controls';

const TYPES: ReadonlyArray<{ value: ConcernType; label: string; help: string }> = [
  {
    value: 'Suspicious transaction',
    label: 'Something suspicious or unusual',
    help: 'A transaction or instruction that makes no sense for this person, funds from an unexplained source, or false or withheld information.',
  },
  {
    value: 'Cash over R49 999.99',
    label: 'Cash of more than R49 999.99',
    help: 'Cash paid to or by the practice above the reporting threshold.',
  },
  {
    value: 'Terrorist property',
    label: 'A sanctions match or terrorist property',
    help: 'The person, or property they control, appears on a sanctions list.',
  },
];

export function ConcernDialog({ onClose }: { onClose: () => void }) {
  const [subject, setSubject] = useState('');
  const [type, setType] = useState<ConcernType>('Suspicious transaction');
  const [what, setWhat] = useState('');
  const [found, setFound] = useState(today());
  const [tried, setTried] = useState(false);
  const [error, setError] = useState('');
  const send = useComplianceMutation(complianceApi.raiseConcern);

  const days = FIC_DEADLINE_DAYS[type];
  const deadline = found ? addBusinessDays(found, days) : '';
  const missing = {
    subject: !subject.trim() ? 'Say who it is about.' : '',
    what: !what.trim() ? 'Say what you saw.' : '',
    found: !/^\d{4}-\d{2}-\d{2}$/.test(found) ? 'Choose the date you noticed it.' : '',
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Raise a concern</DialogTitle>
          <DialogDescription>
            This goes only to the compliance officer. Nothing appears on the person’s profile, and
            you will not be able to see it again after sending.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setTried(true);
            setError('');
            if (missing.subject || missing.what || missing.found) return;
            send.mutate(
              { subject: subject.trim(), type, what: what.trim(), found },
              {
                onSuccess: () => {
                  toast.success(
                    'Sent to the compliance officer. They decide whether a report is filed.',
                  );
                  onClose();
                },
                onError: (err) => setError(errorText(err)),
              },
            );
          }}
        >
          <Notice kind="attention" title="Do not tell the person, or anyone else.">
            Telling someone that a report was or may be made about them is a criminal offence (FICA
            section 29). Carry on as normal unless the compliance officer tells you otherwise.
          </Notice>

          <Field
            label="Who is it about?"
            htmlFor="concern-subject"
            error={tried ? missing.subject : ''}
          >
            <Input
              id="concern-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Name of the client, staff member or other party"
              maxLength={200}
              autoComplete="off"
            />
          </Field>

          <Field
            label="What kind of concern?"
            htmlFor="concern-type"
            hint={TYPES.find((t) => t.value === type)?.help}
          >
            <SelectBox
              id="concern-type"
              value={type}
              onChange={(v) => setType(v as ConcernType)}
              options={TYPES.map((t) => ({ value: t.value, label: t.label }))}
            />
          </Field>

          <Field
            label="What did you see?"
            htmlFor="concern-what"
            hint="Dates, amounts, what was said and by whom."
            error={tried ? missing.what : ''}
          >
            <Textarea
              id="concern-what"
              rows={4}
              value={what}
              onChange={(e) => setWhat(e.target.value)}
              maxLength={4000}
            />
          </Field>

          <Field
            label="When did you notice it?"
            htmlFor="concern-found"
            error={tried ? missing.found : ''}
          >
            <Input
              id="concern-found"
              type="date"
              value={found}
              max={today()}
              onChange={(e) => setFound(e.target.value)}
              className="sm:w-48"
            />
          </Field>

          <div className="rounded-[4px] border border-nw-line bg-nw-paper-2 px-4 py-3 text-sm text-nw-text-2">
            <p className="font-semibold text-nw-ink">
              {deadline
                ? `The compliance officer has ${days} business days: until ${formatDate(deadline)}.`
                : `The compliance officer has ${days} business days from the date you noticed it.`}
            </p>
            <ul className="mt-1.5 grid gap-0.5 text-[13px]">
              {TYPES.map((t) => (
                <li key={t.value}>
                  {t.label}: {FIC_DEADLINE_DAYS[t.value]} business days
                </li>
              ))}
            </ul>
          </div>

          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={send.isPending}>
              {send.isPending ? 'Sending…' : 'Send to the compliance officer'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
