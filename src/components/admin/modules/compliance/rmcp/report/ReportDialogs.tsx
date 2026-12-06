/** The two decisions an approver takes on a report that is waiting: approve it, or send it back. */
import { useEffect, useId, useState } from 'react';
import { toast } from 'sonner';
import { Checkbox } from '../../../../../ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../../ui/select';
import { Textarea } from '../../../../../ui/textarea';
import { DsButton } from '../../../../layout/page';
import {
  RISK_BANDS,
  RISK_BAND_LABELS,
  isRaise,
  type RiskBand,
  type RiskReport,
} from '../../../../../../shared/compliance';
import { complianceApi, errorText } from '../../api';
import { useReportMutation } from '../../hooks';
import { Field } from '../../parts';
import type { ReportModel } from './reportModel';

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  model: ReportModel;
}

export function ApproveDialog({ open, onOpenChange, model }: DialogProps) {
  const { report } = model;
  const id = useId();
  const [note, setNote] = useState('');
  const [band, setBand] = useState<RiskBand>(model.band);
  const [read, setRead] = useState(false);
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (!open) return;
    setNote('');
    setBand(model.band);
    setRead(false);
    setTried(false);
  }, [open, model.band]);

  const approve = useReportMutation((input: { note: string; band?: RiskBand }) =>
    complianceApi.approve(report.id, input.note, input.band),
  );
  const submit = () => {
    setTried(true);
    if (!note.trim() || !read) return;
    approve.mutate(
      { note: note.trim(), band: band === model.band ? undefined : band },
      {
        onSuccess: () => {
          toast.success('Approved. The rating is saved to the profile.');
          onOpenChange(false);
        },
        onError: (e) => toast.error(errorText(e)),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Approve this report?</DialogTitle>
          <DialogDescription>
            {model.name} · score {model.score} · {RISK_BAND_LABELS[model.band]}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <p className="text-sm text-nw-text-2">
            You are approving this {model.staff ? 'appointment' : 'relationship'} as the key
            individual or compliance officer. The rating takes effect today and the next review is
            set from today.
          </p>
          <Field
            label="Why you are satisfied"
            htmlFor={`${id}-note`}
            error={tried && !note.trim() ? 'Say why you are satisfied.' : undefined}
          >
            <Textarea
              id={`${id}-note`}
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="For example, source of wealth confirmed from audited accounts"
              aria-required="true"
            />
          </Field>
          <Field
            label="Final rating"
            htmlFor={`${id}-band`}
            hint={
              model.lowestAllowed === 'high'
                ? 'The RMCP rates this person High whatever the score, so the rating cannot be lowered.'
                : model.lowestAllowed === 'medium'
                  ? 'The RMCP rates this person at least Medium, so Low is not offered. A change is recorded in the history with your reason.'
                  : 'Leave it as it is unless you have a reason to change it. A change is recorded in the history with your reason.'
            }
          >
            <Select value={band} onValueChange={(v) => setBand(v as RiskBand)}>
              <SelectTrigger id={`${id}-band`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RISK_BANDS.filter(
                  (b) => !model.lowestAllowed || !isRaise(b, model.lowestAllowed),
                ).map((b) => (
                  <SelectItem key={b} value={b}>
                    {RISK_BAND_LABELS[b]}
                    {b === model.band ? ' (as on the report)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="grid gap-1">
            <label className="flex min-h-[44px] items-start gap-2.5 text-sm text-nw-ink sm:min-h-0">
              <Checkbox
                className="mt-0.5"
                checked={read}
                onCheckedChange={(v) => setRead(v === true)}
              />
              <span>I have read all four parts of the report and the evidence it refers to.</span>
            </label>
            {tried && !read && (
              <p role="alert" className="text-[13px] text-red-700">
                Tick the box to confirm you have read the report.
              </p>
            )}
          </div>
        </div>
        <DialogFooter>
          <DsButton onClick={() => onOpenChange(false)}>Cancel</DsButton>
          <DsButton variant="primary" onClick={submit} disabled={approve.isPending}>
            {approve.isPending ? 'Approving…' : 'Approve'}
          </DsButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SendBackDialog({
  open,
  onOpenChange,
  model,
  onSent,
}: DialogProps & { onSent: (report: RiskReport) => void }) {
  const { report } = model;
  const id = useId();
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (!open) return;
    setNote('');
    setTried(false);
  }, [open]);

  const sendBack = useReportMutation((text: string) => complianceApi.sendBack(report.id, text));
  const who = report.finalisedBy || report.createdByName || 'the adviser';
  const submit = () => {
    setTried(true);
    if (!note.trim()) return;
    sendBack.mutate(note.trim(), {
      onSuccess: (next) => {
        toast.success(`Sent back to ${who}.`);
        onOpenChange(false);
        onSent(next);
      },
      onError: (e) => toast.error(errorText(e)),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Send this report back?</DialogTitle>
          <DialogDescription>It returns to {who} as a draft with your note.</DialogDescription>
        </DialogHeader>
        <Field
          label="What needs to change"
          htmlFor={`${id}-note`}
          error={tried && !note.trim() ? 'Say what needs to change.' : undefined}
        >
          <Textarea
            id={`${id}-note`}
            rows={4}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="For example, source of wealth evidence is missing"
            aria-required="true"
          />
        </Field>
        <DialogFooter>
          <DsButton onClick={() => onOpenChange(false)}>Cancel</DsButton>
          <DsButton variant="primary" onClick={submit} disabled={sendBack.isPending}>
            {sendBack.isPending ? 'Sending…' : 'Send back'}
          </DsButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
