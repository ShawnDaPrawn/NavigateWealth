/**
 * Possible matches raised when everyone is screened against a list. Each one
 * needs a person's decision and a reason: the system never decides a match.
 */
import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../../../../ui/button';
import { Textarea } from '../../../../../ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../ui/dialog';
import { DsButton, DsCount, DsPill, DsState } from '../../../../layout/page';
import {
  LIST_TYPE_LABELS,
  entityIdOfSubject,
  type ScreeningAlert,
  type SubjectKind,
} from '../../../../../../shared/compliance';
import { complianceApi, errorText } from '../../api';
import { formatDate } from '../../format';
import { useComplianceMutation } from '../../hooks';
import type { CompliancePages } from '../../pages';
import { Field } from '../../parts';
import { ConfigCard } from '../config/configParts';
import { nextSteps } from './listHelpers';

type Decision = 'cleared' | 'confirmed';

export function AlertsSection({
  alerts,
  pages,
  canEdit,
  kindOf,
}: {
  alerts: ScreeningAlert[];
  pages: CompliancePages;
  canEdit: boolean;
  /** Whether a person is a client or a staff member, to open the right record. */
  kindOf: (subjectId: string) => SubjectKind;
}) {
  const [deciding, setDeciding] = useState<{ alert: ScreeningAlert; decision: Decision } | null>(
    null,
  );
  const [showDecided, setShowDecided] = useState(false);
  const open = alerts.filter((a) => a.status === 'open');
  const decided = alerts.filter((a) => a.status !== 'open');

  const person = (alert: ScreeningAlert) => (
    <button
      type="button"
      className="text-left font-semibold text-nw-ink underline decoration-nw-line underline-offset-2 hover:decoration-nw-ink"
      onClick={() =>
        pages.openSubject({
          kind: kindOf(alert.subjectId),
          id: entityIdOfSubject(alert.subjectId),
        })
      }
    >
      {alert.subjectName}
    </button>
  );

  return (
    <ConfigCard
      title={
        <span className="flex items-center gap-2">
          Possible matches
          {open.length > 0 && <DsCount attention>{open.length}</DsCount>}
        </span>
      }
      hint="Raised when everyone is screened against a list. A person decides each one, with a reason."
    >
      {open.length === 0 ? (
        <DsState title="No possible matches waiting" className="min-h-0 py-8">
          New ones appear here after you screen everyone against a list.
        </DsState>
      ) : (
        <ul>
          {open.map((alert) => (
            <li
              key={alert.id}
              className="grid gap-3 border-t border-nw-line-soft px-5 py-4 text-sm first:border-t-0 md:grid-cols-[minmax(0,1fr)_auto] md:items-start"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {person(alert)}
                  <DsPill tone={alert.listType === 'sanctions' ? 'bad' : 'warn'}>
                    {LIST_TYPE_LABELS[alert.listType]}
                  </DsPill>
                  <span className="ds-meta">{alert.score}% similar</span>
                </div>
                <p className="mt-1 text-nw-text">
                  Looks like <b className="font-semibold text-nw-ink">{alert.entryName}</b> on{' '}
                  {alert.listName}
                </p>
                {alert.details && (
                  <p className="mt-0.5 break-words text-[13px] text-nw-text-2">{alert.details}</p>
                )}
                <p className="ds-meta mt-0.5">Raised {formatDate(alert.createdAt)}</p>
              </div>
              {canEdit && (
                <div className="flex flex-wrap gap-2">
                  <DsButton
                    size="sm"
                    aria-label={`Not the same person: ${alert.subjectName}`}
                    onClick={() => setDeciding({ alert, decision: 'cleared' })}
                  >
                    Not the same person
                  </DsButton>
                  <DsButton
                    size="sm"
                    variant="danger"
                    aria-label={`Confirmed match: ${alert.subjectName}`}
                    onClick={() => setDeciding({ alert, decision: 'confirmed' })}
                  >
                    Confirmed match
                  </DsButton>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {decided.length > 0 && (
        <div className="border-t border-nw-line-soft">
          <button
            type="button"
            aria-expanded={showDecided}
            onClick={() => setShowDecided(!showDecided)}
            className="flex min-h-[44px] w-full items-center gap-2 px-5 py-2 text-left text-sm font-medium text-nw-text-2 hover:text-nw-ink"
          >
            {showDecided ? (
              <ChevronDown className="size-4" aria-hidden="true" />
            ) : (
              <ChevronRight className="size-4" aria-hidden="true" />
            )}
            Decided matches ({decided.length})
          </button>
          {showDecided && (
            <ul>
              {decided.map((alert) => (
                <li
                  key={alert.id}
                  className="border-t border-nw-line-soft px-5 py-3 text-sm text-nw-text"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    {person(alert)}
                    <DsPill tone={alert.status === 'confirmed' ? 'bad' : 'ok'}>
                      {alert.status === 'confirmed' ? 'Confirmed match' : 'Not the same person'}
                    </DsPill>
                  </div>
                  <p className="mt-1">
                    {alert.entryName} on {alert.listName}, {alert.score}% similar
                  </p>
                  <p className="mt-0.5 break-words text-[13px] text-nw-text-2">
                    {alert.reason || 'No reason recorded'}
                  </p>
                  <p className="ds-meta mt-0.5">
                    Decided by {alert.decidedBy || 'someone'} on {formatDate(alert.updatedAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {deciding && (
        <DecideDialog
          alert={deciding.alert}
          decision={deciding.decision}
          onClose={() => setDeciding(null)}
        />
      )}
    </ConfigCard>
  );
}

function DecideDialog({
  alert,
  decision,
  onClose,
}: {
  alert: ScreeningAlert;
  decision: Decision;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const decide = useComplianceMutation((input: { reason: string }) =>
    complianceApi.decideAlert(alert.id, decision, input.reason),
  );
  const confirmed = decision === 'confirmed';

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {confirmed
              ? `Confirm ${alert.subjectName} as a match?`
              : `${alert.subjectName} is not the same person?`}
          </DialogTitle>
          <DialogDescription>
            Compared with {alert.entryName} on {alert.listName}. Your decision, your reason and your
            name are recorded.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason.trim()) {
              setError('Give a reason.');
              return;
            }
            setError('');
            decide.mutate(
              { reason: reason.trim() },
              {
                onSuccess: () => {
                  toast.success(
                    confirmed ? 'Match confirmed and recorded' : 'Recorded as not the same person',
                  );
                  onClose();
                },
                onError: (err) => setError(errorText(err)),
              },
            );
          }}
        >
          {confirmed && (
            <div
              className={
                alert.listType === 'sanctions'
                  ? 'rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800'
                  : 'rounded border border-amber-200 bg-nw-amber-100 p-3 text-sm text-nw-amber-700'
              }
            >
              <b className="font-semibold">What to do next</b>
              <ul className="mt-1 list-disc pl-5">
                {nextSteps(alert).map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ul>
              <p className="mt-2">
                Confirming records your decision. It does not do any of these for you.
              </p>
            </div>
          )}
          <Field
            label="Reason"
            hint={
              confirmed
                ? 'What shows it is the same person, for example the same date of birth and ID number.'
                : 'What rules them out, for example a different date of birth or nationality.'
            }
            htmlFor="alert-reason"
            error={error}
          >
            <Textarea
              id="alert-reason"
              rows={3}
              maxLength={1000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={decide.isPending}
              className={confirmed ? 'bg-red-600 text-white hover:bg-red-700' : undefined}
            >
              {confirmed ? 'Confirm the match' : 'Record as not the same person'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
