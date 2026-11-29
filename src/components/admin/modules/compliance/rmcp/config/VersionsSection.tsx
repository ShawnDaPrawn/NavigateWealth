/** Versions and approval: the draft waiting for approval and every version that was live. */
import { DsButton, DsPill, DsState, Notice } from '../../../../layout/page';
import type { RmcpConfig, RmcpVersionSummary } from '../../../../../../shared/compliance';
import { formatDate, formatDateTime } from '../../format';
import { CardFoot, ConfigCard } from './configParts';

const STATUS_LABEL: Record<RmcpConfig['status'], string> = {
  live: 'Live',
  draft: 'Draft',
  replaced: 'Replaced',
};

export function VersionsSection({
  draft,
  live,
  dirty,
  problems,
  versions,
  canApprove,
  canDiscard,
  onApprove,
  onDiscard,
  onView,
}: {
  /** The draft on screen (saved or being edited), if any. */
  draft: RmcpConfig | null;
  live: RmcpConfig | null;
  dirty: boolean;
  problems: string[];
  versions: RmcpVersionSummary[];
  canApprove: boolean;
  /** A saved draft exists and there is a live version to go back to. */
  canDiscard: boolean;
  onApprove: () => void;
  onDiscard: () => void;
  onView: (version: string) => void;
}) {
  return (
    <>
      {draft && (
        <ConfigCard
          title={`Draft version ${draft.version}`}
          hint={
            dirty
              ? 'You have unsaved changes. Save them to add them to this draft.'
              : draft.updatedAt
                ? `Saved ${formatDateTime(draft.updatedAt)}. Not in use until it is approved.`
                : 'Not in use until it is approved.'
          }
          actions={<DsPill tone="info">Draft</DsPill>}
        >
          <div className="ds-card-b grid gap-4">
            {problems.length > 0 ? (
              <div
                role="alert"
                className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800"
              >
                <b className="font-semibold">
                  Fix {problems.length === 1 ? 'this' : 'these'} before the version can be approved:
                </b>
                <ul className="mt-1 list-disc pl-5">
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-sm text-nw-text">The configuration adds up and can be approved.</p>
            )}
            <Notice
              title={
                live
                  ? `On approval, new reports use version ${draft.version}.`
                  : 'On approval, risk reports can start.'
              }
            >
              Finalised reports keep the version they were scored under. People are scored again at
              their next review.
            </Notice>
          </div>
          <CardFoot>
            {canDiscard ? (
              <DsButton size="sm" variant="danger" onClick={onDiscard}>
                Delete draft
              </DsButton>
            ) : (
              <span />
            )}
            {canApprove ? (
              <DsButton
                size="sm"
                variant="primary"
                disabled={dirty || problems.length > 0}
                onClick={onApprove}
              >
                Approve and make live
              </DsButton>
            ) : (
              <span>Only a person who may approve in Compliance can make this version live.</span>
            )}
          </CardFoot>
        </ConfigCard>
      )}

      <ConfigCard
        title="Version history"
        hint="Every approved version is kept, so you can show which rules applied on any date."
      >
        {versions.length === 0 ? (
          <DsState title="No approved versions yet">
            The first version appears here once it is approved.
          </DsState>
        ) : (
          <ul>
            {versions.map((v) => (
              <li
                key={v.version}
                className="grid gap-x-4 gap-y-1 border-t border-nw-line-soft px-5 py-3 text-sm first:border-t-0 md:grid-cols-[6.5rem_6.5rem_minmax(0,1fr)_minmax(0,1.6fr)_auto] md:items-start"
              >
                <b className="font-semibold text-nw-ink">Version {v.version}</b>
                <span>
                  <DsPill tone={v.status === 'live' ? 'ok' : 'neutral'}>
                    {STATUS_LABEL[v.status]}
                  </DsPill>
                </span>
                <span className="text-nw-text">
                  Approved {formatDate(v.approvedAt)}
                  {v.approvedBy ? ` by ${v.approvedBy}` : ''}
                </span>
                <span className="min-w-0 break-words text-nw-text-2">
                  {v.changeSummary || 'No summary written'}
                </span>
                <DsButton
                  size="sm"
                  variant="ghost"
                  className="justify-self-start md:justify-self-end"
                  aria-label={`View version ${v.version}`}
                  onClick={() => onView(v.version)}
                >
                  View
                </DsButton>
              </li>
            ))}
          </ul>
        )}
      </ConfigCard>
    </>
  );
}
