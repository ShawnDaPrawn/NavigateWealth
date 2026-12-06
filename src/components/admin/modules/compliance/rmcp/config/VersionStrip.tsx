/** The strip above the configuration: which version is on screen and what can be done with it. */
import { useState, type ReactNode } from 'react';
import { Button } from '../../../../../ui/button';
import { Checkbox } from '../../../../../ui/checkbox';
import { Textarea } from '../../../../../ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../ui/dialog';
import { DsCard, DsPill } from '../../../../layout/page';
import type { RmcpConfig, RmcpVersionSummary } from '../../../../../../shared/compliance';
import { formatDate } from '../../format';
import { Field } from '../../parts';
import { DownloadProgrammeButton } from './DownloadProgrammeButton';

export function VersionStrip({
  config,
  live,
  isDraft,
  dirty,
  problems,
  versions,
  actions,
}: {
  config: RmcpConfig;
  live: RmcpConfig | null;
  /** The version on screen is a draft (saved or being edited), not the live one. */
  isDraft: boolean;
  dirty: boolean;
  problems: string[];
  /** For the version history in the downloaded document. */
  versions?: RmcpVersionSummary[];
  actions: ReactNode;
}) {
  const status = !isDraft ? (
    <DsPill tone="ok">Live</DsPill>
  ) : live ? (
    <DsPill tone="info">Draft with unapproved changes</DsPill>
  ) : (
    <DsPill tone="warn">Never approved</DsPill>
  );

  const line = !isDraft
    ? `Approved by ${config.approvedBy || 'someone'} on ${formatDate(config.approvedAt)}. New reports are scored under this version.`
    : live
      ? `Version ${live.version}, approved by ${live.approvedBy || 'someone'} on ${formatDate(live.approvedAt)}, stays in force until this draft is approved.`
      : 'Nothing is live yet. This is the starting configuration: review it, change what does not fit the practice, then approve it. Risk reports cannot start until it is approved.';

  return (
    <DsCard aria-label="Version on screen">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 px-5 py-4">
        <div className="min-w-0 flex-1 basis-72">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-semibold text-nw-ink">Version {config.version}</h2>
            {status}
            {dirty && <DsPill tone="warn">Unsaved changes</DsPill>}
          </div>
          <p className="mt-1 text-sm text-nw-text-2">{line}</p>
          {isDraft && problems.length > 0 && (
            <div className="mt-2 text-[13px] text-red-700">
              <span className="font-semibold">Cannot be approved yet:</span>
              <ul className="list-disc pl-5">
                {problems.slice(0, 4).map((p) => (
                  <li key={p}>{p}</li>
                ))}
                {problems.length > 4 && <li>and {problems.length - 4} more</li>}
              </ul>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DownloadProgrammeButton config={config} versions={versions} />
          {actions}
        </div>
      </div>
    </DsCard>
  );
}

/** Asks what changed, explains what approval means, and approves. */
export function ApproveDialog({
  draft,
  live,
  pending,
  error,
  onClose,
  onApprove,
}: {
  draft: RmcpConfig;
  live: RmcpConfig | null;
  pending: boolean;
  error: string;
  onClose: () => void;
  onApprove: (summary: string) => void;
}) {
  const [summary, setSummary] = useState(live ? '' : draft.changeSummary ? 'First version.' : '');
  const [confirmed, setConfirmed] = useState(false);
  const ready = summary.trim().length > 0 && confirmed;

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Approve version {draft.version}?</DialogTitle>
          <DialogDescription>
            Section 42(2B) of the Financial Intelligence Centre Act requires the programme to be
            approved by the highest level of authority in the practice. Your name, the date and the
            full configuration are recorded.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) onApprove(summary.trim());
          }}
        >
          <Field
            label="What changed"
            hint="Shown in the version history. For example: Raised the weight of source of funds."
            htmlFor="approve-summary"
          >
            <Textarea
              id="approve-summary"
              rows={3}
              maxLength={1000}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          </Field>
          <p className="text-[13px] text-nw-text-3">
            {live
              ? `New reports use version ${draft.version} straight away. Version ${live.version} is kept, and finalised reports keep the version they were scored under.`
              : 'This becomes the first live version, and risk reports can start.'}
          </p>
          <label className="flex min-h-[44px] items-start gap-2 text-sm text-nw-ink">
            <Checkbox
              className="mt-0.5"
              checked={confirmed}
              onCheckedChange={(checked) => setConfirmed(checked === true)}
            />
            <span>I have read version {draft.version} of the programme and I approve it.</span>
          </label>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready || pending}>
              {pending ? 'Approving' : `Approve version ${draft.version}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
