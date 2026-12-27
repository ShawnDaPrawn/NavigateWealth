/**
 * The rating so far, beside the wizard on a desktop and as a bar that opens on
 * a phone. It moves as answers change, and says so when something other than
 * the score sets the rating.
 */
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../../../../ui/utils';
import { DsCard, DsMeta } from '../../../../layout/page';
import {
  RISK_BAND_LABELS,
  currentRating,
  entityHasForeignPep,
  pepCategoryOf,
  scoreAnswers,
  type FactorScore,
  type ComplianceEntity,
  type RiskReport,
  type RmcpFramework,
} from '../../../../../../shared/compliance';
import { BandPill } from '../../parts';

/** The 0 to 100 scale, split where Medium and High begin. */
export function ScaleBar({ framework, score }: { framework: RmcpFramework; score: number }) {
  const { mediumFrom, highFrom } = framework;
  return (
    <div aria-hidden="true">
      <div className="relative flex h-2 overflow-hidden rounded-full">
        <span className="bg-green-500" style={{ flex: mediumFrom }} />
        <span className="bg-amber-400" style={{ flex: highFrom - mediumFrom }} />
        <span className="bg-red-500" style={{ flex: 100 - highFrom }} />
        <span
          className="absolute top-0 h-2 w-0.5 bg-nw-ink"
          style={{ left: `${Math.max(0, Math.min(100, score))}%` }}
        />
      </div>
      <div className="relative mt-1 h-4 text-[11px] text-nw-text-3">
        <span className="absolute left-0">0</span>
        <span className="absolute -translate-x-1/2" style={{ left: `${mediumFrom}%` }}>
          {mediumFrom}
        </span>
        <span className="absolute -translate-x-1/2" style={{ left: `${highFrom}%` }}>
          {highFrom}
        </span>
        <span className="absolute right-0">100</span>
      </div>
    </div>
  );
}

/** How much each risk factor adds to the score. */
export function FactorBreakdown({ factors }: { factors: FactorScore[] }) {
  return (
    <ul className="grid gap-2">
      {factors.map((f) => (
        <li key={f.id}>
          <div className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="text-nw-text-2">{f.name}</span>
            <span className="shrink-0 font-mono text-nw-ink">
              {f.score.toFixed(1)} / {f.weight}
            </span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-nw-paper-3" aria-hidden="true">
            <span
              className="block h-full rounded-full bg-nw-violet"
              style={{ width: `${f.weight ? (f.score / f.weight) * 100 : 0}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ScorePanel({
  report,
  framework,
  entity,
}: {
  report: RiskReport;
  framework: RmcpFramework;
  /** Company and trust reports: a politically exposed person behind the entity sets a floor. */
  entity?: ComplianceEntity | null;
}) {
  const [open, setOpen] = useState(false);
  const score = scoreAnswers(framework, report.answers);
  const rating = currentRating(report, framework, entity);
  const relevantMedia = report.adverseMedia.findings.some((f) => f.decision === 'relevant');

  return (
    <DsCard aria-label="Risk score so far" className="lg:sticky lg:top-4">
      <div className="grid gap-3 p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-nw-text-3">Risk score so far</p>
            <p className="flex items-baseline gap-1.5">
              <span className="text-2xl font-semibold tabular-nums text-nw-ink">
                {rating.score}
              </span>
              <DsMeta>of 100</DsMeta>
            </p>
          </div>
          <span className="flex items-center gap-1.5">
            <BandPill band={rating.band} />
            <DsMeta>Provisional</DsMeta>
          </span>
          <button
            type="button"
            aria-expanded={open}
            aria-controls="wizard-score-detail"
            onClick={() => setOpen((v) => !v)}
            className="inline-flex min-h-[44px] items-center gap-1 text-sm font-medium text-nw-text-2 lg:hidden"
          >
            {open ? 'Hide detail' : 'Show detail'}
            <ChevronDown
              className={cn('size-4 transition-transform', open && 'rotate-180')}
              aria-hidden="true"
            />
          </button>
        </div>

        <div id="wizard-score-detail" className={cn('gap-3', open ? 'grid' : 'hidden', 'lg:grid')}>
          <ScaleBar framework={framework} score={rating.score} />
          <FactorBreakdown factors={score.factors} />
          {score.alwaysHigh.length > 0 && (
            <p className="rounded-[4px] border border-amber-200 bg-nw-amber-100 px-3 py-2 text-[13px] text-nw-amber-700">
              Rated High whatever the score: {score.alwaysHigh.join('; ').toLowerCase()}.
            </p>
          )}
          {score.alwaysHigh.length === 0 && score.atLeastMedium.length > 0 && (
            <p className="rounded-[4px] border border-amber-200 bg-nw-amber-100 px-3 py-2 text-[13px] text-nw-amber-700">
              Rated at least Medium whatever the score:{' '}
              {score.atLeastMedium.join('; ').toLowerCase()}.
            </p>
          )}
          {score.band === 'low' && !relevantMedia && pepCategoryOf(report, framework, entity) && (
            <p className="rounded-[4px] border border-amber-200 bg-nw-amber-100 px-3 py-2 text-[13px] text-nw-amber-700">
              Rated {entityHasForeignPep(entity) ? 'High' : 'at least Medium'} whatever the score: a
              politically exposed person is confirmed.
            </p>
          )}
          {relevantMedia && (
            <p className="rounded-[4px] border border-amber-200 bg-nw-amber-100 px-3 py-2 text-[13px] text-nw-amber-700">
              Rated High: an adverse media result was marked relevant.
            </p>
          )}
          {report.manualBand && (
            <p className="text-[13px] text-nw-text-3">
              Raised by hand to {RISK_BAND_LABELS[report.manualBand]}. The score alone gives{' '}
              {RISK_BAND_LABELS[rating.scoreBand]}.
            </p>
          )}
        </div>
        <DsMeta>
          {score.answered} of {score.questions} questions answered
        </DsMeta>
      </div>
    </DsCard>
  );
}
