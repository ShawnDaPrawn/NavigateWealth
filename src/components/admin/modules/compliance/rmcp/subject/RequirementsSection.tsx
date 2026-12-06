/**
 * The due diligence checklist for one person: every requirement their rating
 * carries, its legal basis, whether it is on file and what proves it. Items a
 * risk report proves are read from the report; the rest are recorded by hand.
 * Any item can also hold the documents that back it up.
 */
import { useEffect, useId, useState } from 'react';
import { CircleAlert, CircleCheck, Clock } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../ui/dialog';
import { Input } from '../../../../../ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../../ui/select';
import { Textarea } from '../../../../../ui/textarea';
import { DsButton, DsCard, DsCardHead, DsMeta, DsPill, type DsTone } from '../../../../layout/page';
import {
  RISK_BAND_LABELS,
  type RequirementStatus,
  type RiskBand,
  type RiskReport,
} from '../../../../../../shared/compliance';
import { errorText } from '../../api';
import type { ComplianceAccess } from '../../hooks';
import { formatDate, today } from '../../format';
import type { SubjectRef } from '../../pages';
import { Field } from '../../parts';
import { EvidenceDocuments } from './EvidenceDocuments';
import type { ChecklistRow } from './requirements';
import { STATUS_LABELS, rowAction } from './rowAction';
import { useUpdateSubject } from './useUpdateSubject';

const STATUS_TONE: Record<RequirementStatus, DsTone> = {
  done: 'ok',
  todo: 'warn',
  waiting: 'info',
  expired: 'bad',
};
const STATUS_ORDER: RequirementStatus[] = ['done', 'todo', 'waiting', 'expired'];

function StatusIcon({ status }: { status: RequirementStatus }) {
  if (status === 'done') {
    return <CircleCheck className="mt-0.5 size-4 shrink-0 text-green-700" aria-hidden="true" />;
  }
  if (status === 'waiting') {
    return <Clock className="mt-0.5 size-4 shrink-0 text-nw-text-3" aria-hidden="true" />;
  }
  return (
    <CircleAlert
      className={
        status === 'expired'
          ? 'mt-0.5 size-4 shrink-0 text-red-700'
          : 'mt-0.5 size-4 shrink-0 text-amber-600'
      }
      aria-hidden="true"
    />
  );
}

export function RequirementsSection({
  subject,
  staff,
  band,
  version,
  rows,
  latest,
  ended,
  access,
  onOpenReport,
  onStartReport,
  onOpenRelationship,
}: {
  subject: SubjectRef;
  staff: boolean;
  band: RiskBand | null;
  version: string;
  rows: ChecklistRow[];
  latest: RiskReport | null;
  ended: boolean;
  access: ComplianceAccess;
  onOpenReport: (id: string) => void;
  /** Absent when a report cannot be started from here. */
  onStartReport?: () => void;
  onOpenRelationship: () => void;
}) {
  const [editing, setEditing] = useState<ChecklistRow | null>(null);
  const outstanding = rows.filter((r) => r.need === 'required' && r.status !== 'done').length;

  return (
    <DsCard>
      <DsCardHead
        title={staff ? 'Screening requirements' : 'Due diligence requirements'}
        actions={
          rows.length === 0 ? null : outstanding ? (
            <DsPill tone="warn">{outstanding} outstanding</DsPill>
          ) : (
            <DsPill tone="ok">Complete</DsPill>
          )
        }
      />
      <p className="px-[18px] pb-3 text-[13px] text-nw-text-3">
        {band
          ? `What a ${RISK_BAND_LABELS[band].toLowerCase()} rating requires under RMCP version ${version}.`
          : `The minimum for every rating under RMCP version ${version}. More may be needed once the risk report is done.`}{' '}
        {staff
          ? 'FIC Directive 8 requires staff to be screened for competence and integrity before they start and at set intervals after.'
          : 'Each item shows the section of FICA, or the firm’s own rule, that asks for it.'}
      </p>

      {rows.length === 0 ? (
        <p className="px-[18px] pb-4 text-sm text-nw-text-2">
          The RMCP has no requirements set for this kind of person yet.
        </p>
      ) : (
        <ul className="m-0 list-none p-0">
          {rows.map((row) => {
            const action = rowAction(row, access, ended);
            return (
              <li key={row.id} className="ds-todo-row !items-start flex-wrap sm:flex-nowrap">
                <StatusIcon status={row.status} />
                <div className="grow">
                  <b className={row.status === 'done' ? undefined : '!font-semibold'}>
                    {row.name}
                    {row.need === 'optional' && (
                      <span className="font-normal text-nw-text-3"> · optional</span>
                    )}
                  </b>
                  <DsMeta className="block break-words">
                    {row.status === 'done'
                      ? row.evidence || 'On file'
                      : row.status === 'waiting'
                        ? row.evidence || 'Waiting'
                        : row.status === 'expired'
                          ? `Out of date${row.evidence ? ': ' + row.evidence : ''}`
                          : 'Not done yet'}
                    {row.recordedAt ? ` · ${formatDate(row.recordedAt)}` : ''}
                    {row.recordedBy ? ` · ${row.recordedBy}` : ''}
                  </DsMeta>
                  <DsMeta className="mt-0.5 block">
                    {row.basis} · {row.need === 'required' ? 'Required' : 'Optional'}
                    {action.type === 'locked' ? ` · ${action.note}` : ''}
                  </DsMeta>
                  <EvidenceDocuments
                    subject={subject}
                    row={row}
                    canChange={access.canEdit && (row.id !== 'approve' || access.canApprove)}
                  />
                </div>
                <div className="flex shrink-0 items-center gap-2 max-sm:w-full max-sm:pl-7">
                  <DsPill
                    tone={
                      row.need === 'optional' && row.status === 'todo'
                        ? 'neutral'
                        : STATUS_TONE[row.status]
                    }
                  >
                    {STATUS_LABELS[row.status]}
                  </DsPill>
                  {action.type === 'record' && (
                    <DsButton
                      size="sm"
                      className="min-h-[44px] sm:min-h-0"
                      aria-label={`${action.label}: ${row.name}`}
                      onClick={() => setEditing(row)}
                    >
                      {action.label}
                    </DsButton>
                  )}
                  {action.type === 'relationship' && access.canEdit && (
                    <DsButton
                      size="sm"
                      className="min-h-[44px] sm:min-h-0"
                      aria-label={`${action.label}: ${row.name}`}
                      onClick={onOpenRelationship}
                    >
                      {action.label}
                    </DsButton>
                  )}
                  {action.type === 'report' &&
                    (onStartReport ? (
                      <DsButton
                        size="sm"
                        className="min-h-[44px] sm:min-h-0"
                        aria-label={`Start a report: ${row.name}`}
                        onClick={onStartReport}
                      >
                        Start a report
                      </DsButton>
                    ) : (
                      <DsMeta>{action.label}</DsMeta>
                    ))}
                  {action.type === 'locked' && row.source === 'report' && latest && (
                    <DsButton
                      size="sm"
                      variant="ghost"
                      className="min-h-[44px] sm:min-h-0"
                      aria-label={`Open report ${latest.number}: ${row.name}`}
                      onClick={() => onOpenReport(latest.id)}
                    >
                      View
                    </DsButton>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <RequirementDialog subject={subject} row={editing} onClose={() => setEditing(null)} />
    </DsCard>
  );
}

function RequirementDialog({
  subject,
  row,
  onClose,
}: {
  subject: SubjectRef;
  row: ChecklistRow | null;
  onClose: () => void;
}) {
  const id = useId();
  const approval = row?.id === 'approve';
  const [status, setStatus] = useState<RequirementStatus>('done');
  const [evidence, setEvidence] = useState('');
  const [date, setDate] = useState(today());
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (!row) return;
    setStatus(row.source === 'manual' ? row.status : 'done');
    setEvidence(row.source === 'manual' ? row.evidence : '');
    setDate(row.source === 'manual' && row.recordedAt ? row.recordedAt : today());
    setTried(false);
  }, [row]);

  const save = useUpdateSubject(subject);
  const needsEvidence = status === 'done' || status === 'expired';
  const submit = () => {
    if (!row) return;
    setTried(true);
    if (needsEvidence && !evidence.trim()) return;
    save.mutate(
      {
        requirement: {
          id: row.id,
          // The server records who saved it.
          state: { status, evidence: evidence.trim(), recordedBy: '', recordedAt: date },
        },
      },
      {
        onSuccess: () => {
          toast.success('Recorded');
          onClose();
        },
        onError: (e) => toast.error(errorText(e)),
      },
    );
  };

  return (
    <Dialog open={row !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{row?.name}</DialogTitle>
          <DialogDescription>
            {row?.basis}
            {approval
              ? '. You are approving as key individual or compliance officer, having seen the risk report and the evidence.'
              : '. Record what was done so there is evidence on file.'}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Field label="Status" htmlFor={`${id}-status`}>
            <Select value={status} onValueChange={(v) => setStatus(v as RequirementStatus)}>
              <SelectTrigger id={`${id}-status`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUS_ORDER.map((s) => (
                  <SelectItem key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field
            label={approval ? 'Why you are satisfied' : 'Evidence'}
            htmlFor={`${id}-evidence`}
            hint={
              approval
                ? undefined
                : 'What you found or received. Attach the document itself from the list, after saving.'
            }
            error={
              tried && needsEvidence && !evidence.trim()
                ? 'Add a short note so there is a record.'
                : undefined
            }
          >
            <Textarea
              id={`${id}-evidence`}
              rows={3}
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
              placeholder={
                approval
                  ? 'For example, source of wealth confirmed from audited accounts'
                  : 'For example, municipal account dated 3 Oct 2026, saved under Documents'
              }
            />
          </Field>
          <Field
            label="Date"
            htmlFor={`${id}-date`}
            hint="The date on the document or of the check."
          >
            <Input
              id={`${id}-date`}
              type="date"
              value={date}
              max={today()}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
        </div>
        <DialogFooter>
          <DsButton onClick={onClose}>Cancel</DsButton>
          <DsButton variant="primary" onClick={submit} disabled={save.isPending}>
            {save.isPending ? 'Saving…' : approval && status === 'done' ? 'Approve' : 'Save'}
          </DsButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
