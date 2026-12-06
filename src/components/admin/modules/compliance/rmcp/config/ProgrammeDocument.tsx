/**
 * The RMCP as a document, written out from the configuration on screen so it
 * always says what the system does.
 */
import type { ReactNode } from 'react';
import { Button } from '../../../../../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../ui/dialog';
import {
  NEED_LABELS,
  RISK_BANDS,
  RISK_BAND_LABELS,
  SUBJECT_KIND_LABELS,
  type RmcpConfig,
  type RmcpFramework,
  type RmcpVersionSummary,
} from '../../../../../../shared/compliance';
import { formatDate } from '../../format';
import { bandRange } from './configHelpers';
import { DownloadProgrammeButton } from './DownloadProgrammeButton';

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="mt-6 text-base font-semibold text-nw-ink first:mt-0">{children}</h3>;
}

function DocTable({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full border-collapse text-left text-[13px]">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} className="border-b border-nw-line px-2 py-1.5 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j} className="border-b border-nw-line-soft px-2 py-1.5 align-top">
                  {cell || '–'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FrameworkPart({ framework }: { framework: RmcpFramework }) {
  const name = SUBJECT_KIND_LABELS[framework.kind];
  return (
    <>
      <Heading>How we rate {name.toLowerCase()}</Heading>
      <p className="mt-1">
        Before a relationship starts, and at each review, we complete a risk report. Each answer
        carries points. Points are scaled by the weight of the risk factor to give a score out of
        100.
      </p>
      <DocTable
        head={['Risk factor', 'Weight', 'Questions']}
        rows={framework.factors.map((f) => [f.name, `${f.weight}%`, String(f.questions.length)])}
      />
      {framework.factors.flatMap((f) =>
        f.questions.map((q) => (
          <DocTable
            key={q.id}
            head={[q.text, 'Points']}
            rows={q.answers.map((a) => [
              a.label +
                (a.alwaysHigh ? ' (always High)' : a.atLeastMedium ? ' (at least Medium)' : ''),
              String(a.points),
            ])}
          />
        )),
      )}
      <DocTable
        head={['Rating', 'Score', 'Due diligence', 'Review', 'Signed off by']}
        rows={RISK_BANDS.map((band) => [
          RISK_BAND_LABELS[band],
          bandRange(framework, band),
          framework.bandRules[band].dueDiligence,
          `${framework.bandRules[band].reviewMonths} months`,
          framework.bandRules[band].approver,
        ])}
      />
      <DocTable
        head={['Requirement', 'Basis', 'Low', 'Medium', 'High']}
        rows={framework.requirements.map((r) => [
          r.name,
          r.basis,
          NEED_LABELS[r.low],
          NEED_LABELS[r.medium],
          NEED_LABELS[r.high],
        ])}
      />
      {framework.overrides.length > 0 && (
        <>
          <p className="mt-3 font-medium">Rules that override the score</p>
          <ul className="mt-1 list-disc pl-5">
            {framework.overrides.map((o) => (
              <li key={o.id}>
                {o.when}: {o.outcome} ({o.basis})
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

export function ProgrammeDocument({
  config,
  versions,
  onClose,
}: {
  config: RmcpConfig;
  /** For the version history in the downloaded document. */
  versions?: RmcpVersionSummary[];
  onClose: () => void;
}) {
  const s = config.settings;
  const live = Object.values(config.frameworks).filter((f) => f.status === 'live');
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Risk management and compliance programme</DialogTitle>
          <DialogDescription>
            Financial Intelligence Centre Act 38 of 2001, section 42. Version {config.version}
            {config.approvedAt
              ? `, approved ${formatDate(config.approvedAt)} by ${config.approvedBy}.`
              : ', not approved yet.'}
          </DialogDescription>
        </DialogHeader>
        <div className="text-sm text-nw-text">
          <Heading>Purpose and scope</Heading>
          <p className="mt-1">
            Navigate Wealth is an accountable institution under Schedule 1 of the Act. This
            programme sets out how we identify, assess, monitor, mitigate and manage the risk that
            our services are used for money laundering, terrorist financing or proliferation
            financing. It applies to everyone who works for Navigate Wealth.
          </p>

          <Heading>Who is responsible</Heading>
          <DocTable
            head={['Role', 'Person']}
            rows={[
              ['Approves the programme and high-risk relationships', s.approver],
              ['Compliance officer', s.complianceOfficer],
              ['Stands in for the compliance officer', s.deputy],
            ]}
          />

          <Heading>Our business risk assessment</Heading>
          <DocTable
            head={['Area', 'What we see', 'Before controls', 'Controls', 'After controls']}
            rows={config.businessRisk.map((b) => [
              b.area,
              b.observation,
              RISK_BAND_LABELS[b.inherent],
              b.controls,
              RISK_BAND_LABELS[b.residual],
            ])}
          />

          {live.map((framework) => (
            <FrameworkPart key={framework.kind} framework={framework} />
          ))}

          <Heading>Identity</Heading>
          <p className="mt-1">
            A member of staff looks at each person’s identity document and compares the photograph
            and the names before the relationship starts. If we cannot complete due diligence we do
            not start, or we end, the relationship and consider a report to the Centre (section
            21E).
          </p>

          <Heading>Sanctions and politically exposed persons</Heading>
          <p className="mt-1">
            We screen every client and staff member against the lists loaded under Screening lists
            before the relationship starts, and again when a list is replaced. A name is a possible
            match from {s.matchThreshold}% similarity
            {s.useDateOfBirth
              ? ', and a different year of birth lowers the match without hiding it'
              : ''}
            . A person decides every possible match. On a confirmed sanctions match we do not
            transact, we freeze any property we hold, and the compliance officer files a terrorist
            property report within 5 business days.
          </p>

          <Heading>Reporting</Heading>
          <DocTable
            head={['Report', 'Deadline', 'Basis']}
            rows={[
              ['Suspicious or unusual transaction', '15 business days', 's29'],
              ['Cash over R49 999.99', '3 business days', 's28'],
              ['Terrorist property', '5 business days', 's28A'],
            ]}
          />
          <p className="mt-2">
            Nobody may tell a client, or anyone else, that a report has been or may be made.
            Concerns go only to the compliance officer.
          </p>

          <Heading>Records</Heading>
          <p className="mt-1">
            We keep due diligence records for {s.retentionYears} years after the relationship ends,
            and records of reports for 5 years after they are filed.
          </p>

          <Heading>Staff screening and training</Heading>
          <p className="mt-1">
            Every staff member is screened before appointment and every {s.staffScreeningMonths}{' '}
            months (Directive 8). Everyone receives FICA training every {s.trainingMonths} months.
          </p>

          <Heading>Approval and review</Heading>
          <p className="mt-1">
            This programme is reviewed at least every 12 months and whenever our business risk
            assessment changes. Each version is approved before it takes effect, and earlier
            versions are kept.
          </p>
        </div>
        <DialogFooter>
          <DownloadProgrammeButton config={config} versions={versions} />
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
