/** The programme itself: which version applies, and what s42 says it must cover. */
import { useState } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { DsButton, DsPill } from '../../../../layout/page';
import {
  PROGRAMME_CONTENTS,
  addMonths,
  saDate,
  type RmcpConfig,
  type RmcpVersionSummary,
} from '../../../../../../shared/compliance';
import { formatDate } from '../../format';
import { BasisChip, CardFoot, ConfigCard } from './configParts';
import { ProgrammeDocument } from './ProgrammeDocument';

/** Where each part of the programme is set up. */
export type ProgrammeTarget =
  | { section: 'bra' | 'factors' | 'ratings' | 'overrides' | 'reporting' | 'roles' | 'versions' }
  | { view: 'lists' | 'automation' };

const TARGETS: Record<string, ProgrammeTarget> = {
  'Business risk assessment': { section: 'bra' },
  'Questions and scoring; Ratings and due diligence': { section: 'factors' },
  'Ratings and due diligence': { section: 'ratings' },
  'Override rules': { section: 'overrides' },
  Automation: { view: 'automation' },
  'Screening lists': { view: 'lists' },
  'Reporting and records': { section: 'reporting' },
  'Roles and training': { section: 'roles' },
  'Versions and approval': { section: 'versions' },
};

export function ProgrammeSection({
  config,
  live,
  versions,
  onJump,
}: {
  config: RmcpConfig;
  /** The approved version in force, if there is one. */
  live: RmcpConfig | null;
  /** For the version history in the downloaded document. */
  versions?: RmcpVersionSummary[];
  onJump: (target: ProgrammeTarget) => void;
}) {
  const [documentOpen, setDocumentOpen] = useState(false);
  const approvedOn = live ? saDate(live.approvedAt) : '';
  const facts = [
    { label: 'Version in force', value: live ? live.version : 'None yet' },
    { label: 'Approved', value: live ? formatDate(live.approvedAt) : 'Not approved yet' },
    { label: 'Approved by', value: live?.approvedBy || '–' },
    {
      label: 'Next review due',
      value: approvedOn ? formatDate(addMonths(approvedOn, 12)) : '–',
    },
    { label: 'Compliance officer', value: config.settings.complianceOfficer || 'Not set' },
    { label: 'Approves the programme', value: config.settings.approver || 'Not set' },
  ];

  return (
    <>
      <ConfigCard
        title="Risk management and compliance programme"
        hint="Required by section 42 of the Financial Intelligence Centre Act. This is the document the regulator asks for."
        actions={
          live ? (
            <DsPill tone="ok">Version {live.version} live</DsPill>
          ) : (
            <DsPill tone="warn">Never approved</DsPill>
          )
        }
      >
        <div className="ds-card-b">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-3">
            {facts.map((f) => (
              <div key={f.label} className="min-w-0">
                <dt className="text-xs font-semibold text-nw-text-3">{f.label}</dt>
                <dd className="break-words text-sm text-nw-ink">{f.value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <CardFoot>
          <span>
            Built from the settings on this page, so the document always matches what the system
            does. The programme is reviewed at least every 12 months.
          </span>
          <DsButton size="sm" onClick={() => setDocumentOpen(true)}>
            View the document
          </DsButton>
        </CardFoot>
      </ConfigCard>

      <ConfigCard
        as="h3"
        title="What the law says the programme must cover"
        hint="Each part is set up in the section shown."
        actions={
          <DsPill tone="ok">
            {PROGRAMME_CONTENTS.length} of {PROGRAMME_CONTENTS.length} covered
          </DsPill>
        }
      >
        <ul>
          {PROGRAMME_CONTENTS.map((part) => {
            const target = TARGETS[part.section];
            return (
              <li key={part.topic} className="border-t border-nw-line-soft first:border-t-0">
                <button
                  type="button"
                  disabled={!target}
                  onClick={() => target && onJump(target)}
                  className="flex min-h-[44px] w-full items-start gap-3 px-5 py-3 text-left text-sm hover:bg-nw-paper-2"
                >
                  <Check className="mt-0.5 size-4 shrink-0 text-green-700" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-nw-ink">{part.topic}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-nw-text-3">
                      <BasisChip>FICA {part.basis}</BasisChip>
                      <span>Set up in {part.section}</span>
                    </span>
                  </span>
                  <ChevronRight
                    className="mt-0.5 size-4 shrink-0 text-nw-text-3"
                    aria-hidden="true"
                  />
                </button>
              </li>
            );
          })}
        </ul>
      </ConfigCard>

      {documentOpen && (
        <ProgrammeDocument
          config={config}
          versions={versions}
          onClose={() => setDocumentOpen(false)}
        />
      )}
    </>
  );
}
