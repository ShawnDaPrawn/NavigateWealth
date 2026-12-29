/**
 * The business relationship with a client: why it exists and what the firm
 * expects to see (FICA s21A), whether it is watched more closely, and the
 * record made when it is declined or ended (FICA s21E).
 */
import { useId, useState } from 'react';
import { toast } from 'sonner';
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
import { Switch } from '../../../../../ui/switch';
import { Textarea } from '../../../../../ui/textarea';
import { useUnfinishedWork } from '../../../../../shared/unsaved-changes';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  Notice,
  useConfirm,
} from '../../../../layout/page';
import type { SubjectRecord } from '../../../../../../shared/compliance';
import { errorText } from '../../api';
import type { ComplianceAccess } from '../../hooks';
import { formatDate } from '../../format';
import type { SubjectRef } from '../../pages';
import { Facts, Field } from '../../parts';
import { END_REASONS, PAYMENT_OPTIONS, VALUE_OPTIONS } from './relationshipOptions';
import { useUpdateSubject } from './useUpdateSubject';

const NOT_SET = '__none__';

type Purpose = Pick<SubjectRecord, 'purpose' | 'expectedPayments' | 'expectedValue'>;

function Choice({
  id,
  value,
  options,
  onChange,
  disabled,
}: {
  id: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  // A value saved before the options changed is still shown.
  const all = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <Select
      value={value || NOT_SET}
      onValueChange={(v) => onChange(v === NOT_SET ? '' : v)}
      disabled={disabled}
    >
      <SelectTrigger id={id}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NOT_SET}>Not recorded</SelectItem>
        {all.map((o) => (
          <SelectItem key={o} value={o}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function RelationshipSection({
  subject,
  record,
  firstName,
  access,
}: {
  subject: SubjectRef;
  record: SubjectRecord;
  firstName: string;
  access: ComplianceAccess;
}) {
  const id = useId();
  // Only what was changed here: the rest always shows what is stored.
  const [changed, setChanged] = useState<Partial<Purpose>>({});
  const { purpose, expectedPayments, expectedValue } = { ...record, ...changed };
  const change = (fields: Partial<Purpose>) => setChanged((now) => ({ ...now, ...fields }));

  const save = useUpdateSubject(subject);
  const monitor = useUpdateSubject(subject);
  const ended = Boolean(record.endedAt);
  const locked = !access.canEdit || ended;
  const dirty =
    purpose !== record.purpose ||
    expectedPayments !== record.expectedPayments ||
    expectedValue !== record.expectedValue;

  /** Whether it was stored. */
  const store = async () => {
    try {
      await save.mutateAsync({ purpose: purpose.trim(), expectedPayments, expectedValue });
    } catch (error) {
      toast.error(errorText(error));
      return false;
    }
    toast.success('Saved');
    setChanged((now) => (now === changed ? {} : now));
    return true;
  };
  const { leaveDialog } = useUnfinishedWork({
    unfinished: dirty && !locked,
    message: 'What you changed about this relationship is not saved yet.',
    onSave: store,
  });

  return (
    <>
      <DsCard>
        <DsCardHead title="Purpose of the relationship" />
        <DsCardBody className="grid gap-4">
          <p className="text-[13px] text-nw-text-3">
            What {firstName} wants from us and what we expect to see. FICA s21A asks for the nature
            and intended purpose of the relationship, so that anything out of pattern stands out
            later.
          </p>
          {locked ? (
            <Facts
              items={[
                { label: 'Why they came to us', value: record.purpose || 'Not recorded' },
                { label: 'Expected payments', value: record.expectedPayments || 'Not recorded' },
                { label: 'Expected yearly value', value: record.expectedValue || 'Not recorded' },
              ]}
            />
          ) : (
            <>
              <Field
                label="Why they came to us"
                htmlFor={`${id}-purpose`}
                hint="The nature and intended purpose of the relationship, in a sentence or two."
              >
                <Textarea
                  id={`${id}-purpose`}
                  rows={2}
                  maxLength={1000}
                  value={purpose}
                  onChange={(e) => change({ purpose: e.target.value })}
                  placeholder="For example, retirement planning and life cover"
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Expected payments" htmlFor={`${id}-payments`}>
                  <Choice
                    id={`${id}-payments`}
                    value={expectedPayments}
                    options={PAYMENT_OPTIONS}
                    onChange={(next) => change({ expectedPayments: next })}
                    disabled={false}
                  />
                </Field>
                <Field label="Expected yearly value" htmlFor={`${id}-value`}>
                  <Choice
                    id={`${id}-value`}
                    value={expectedValue}
                    options={VALUE_OPTIONS}
                    onChange={(next) => change({ expectedValue: next })}
                    disabled={false}
                  />
                </Field>
              </div>
              <div className="flex justify-end">
                <DsButton
                  variant="primary"
                  disabled={!dirty || save.isPending}
                  onClick={() => void store()}
                >
                  {save.isPending ? 'Saving' : 'Save'}
                </DsButton>
              </div>
            </>
          )}
        </DsCardBody>
      </DsCard>

      <DsCard>
        <DsCardHead title="Keeping watch" />
        <DsCardBody className="grid gap-3">
          <div className="flex min-h-[44px] items-start justify-between gap-4">
            <label htmlFor={`${id}-monitor`} className="text-sm text-nw-ink">
              Watch this relationship more closely
              <span className="block text-[13px] text-nw-text-3">
                Marks the record so advisers know to tell the compliance officer about every new
                product or payment. Nothing is sent automatically. Required for a high rating (FICA
                s21C).
              </span>
            </label>
            <Switch
              id={`${id}-monitor`}
              checked={record.closeMonitoring}
              disabled={locked || monitor.isPending}
              onCheckedChange={(checked) =>
                monitor.mutate(
                  { closeMonitoring: checked },
                  {
                    onSuccess: () =>
                      toast.success(
                        checked
                          ? 'Closer monitoring switched on'
                          : 'Closer monitoring switched off',
                      ),
                    onError: (e) => toast.error(errorText(e)),
                  },
                )
              }
            />
          </div>
        </DsCardBody>
      </DsCard>
      {leaveDialog}
    </>
  );
}

/** Decline or end the relationship: the record FICA s21E asks for. */
export function EndRelationshipSection({
  subject,
  record,
  name,
  retentionYears,
  access,
}: {
  subject: SubjectRef;
  record: SubjectRecord;
  name: string;
  retentionYears: number;
  access: ComplianceAccess;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState<string>(END_REASONS[0]);
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const { confirm, confirmDialog } = useConfirm();
  const end = useUpdateSubject(subject);

  const start = () => {
    setWhy(END_REASONS[0]);
    setNote('');
    setTried(false);
    setOpen(true);
  };
  const submit = async () => {
    setTried(true);
    if (!note.trim()) return;
    const ok = await confirm({
      title: `End the relationship with ${name}?`,
      description:
        'This is recorded with your name and today’s date and cannot be undone here. New business for this person must stop.',
      confirmLabel: 'End relationship',
      destructive: true,
    });
    if (!ok) return;
    end.mutate(
      { ended: { reason: `${why}: ${note.trim()}` } },
      {
        onSuccess: () => {
          toast.success('Recorded. Tell the compliance officer so they can consider a report.');
          setOpen(false);
        },
        onError: (e) => toast.error(errorText(e)),
      },
    );
  };

  if (record.endedAt) {
    return (
      <DsCard>
        <DsCardHead title="Relationship ended" />
        <DsCardBody className="grid gap-3">
          <Facts
            items={[
              { label: 'Declined or ended on', value: formatDate(record.endedAt) },
              { label: 'Reason', value: record.endedReason || 'Not recorded' },
            ]}
          />
          <p className="text-[13px] text-nw-text-3">
            No new business may be done for {name}. Their records are kept for at least{' '}
            {retentionYears} years from this date (FICA s23).
          </p>
        </DsCardBody>
      </DsCard>
    );
  }

  return (
    <DsCard>
      <DsCardHead title="Cannot complete the checks?" />
      <DsCardBody className="grid gap-3">
        <p className="text-sm text-nw-text-2">
          If due diligence cannot be finished, the relationship must not start, or must end (FICA
          s21E). Record that here so there is evidence of when and why.
        </p>
        {access.canEdit ? (
          <div>
            <DsButton variant="danger" onClick={start}>
              Decline or end the relationship
            </DsButton>
          </div>
        ) : (
          <p className="text-[13px] text-nw-text-3">
            You do not have permission to record this. Ask the compliance officer.
          </p>
        )}
      </DsCardBody>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Decline or end the relationship?</DialogTitle>
            <DialogDescription>{name} · FICA s21E</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Reason" htmlFor={`${id}-why`}>
              <Select value={why} onValueChange={setWhy}>
                <SelectTrigger id={`${id}-why`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {END_REASONS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field
              label="What happened"
              htmlFor={`${id}-note`}
              error={tried && !note.trim() ? 'Describe what happened.' : undefined}
            >
              <Textarea
                id={`${id}-note`}
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                aria-required="true"
              />
            </Field>
            <Notice title="What this does.">
              New business must stop and the record is kept for at least {retentionYears} years. The
              compliance officer must consider whether a report to the Financial Intelligence Centre
              is needed. Do not tell the person that a report may be made.
            </Notice>
          </div>
          <DialogFooter>
            <DsButton onClick={() => setOpen(false)}>Cancel</DsButton>
            <DsButton variant="danger" onClick={() => void submit()} disabled={end.isPending}>
              {end.isPending ? 'Recording' : 'End relationship'}
            </DsButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </DsCard>
  );
}
