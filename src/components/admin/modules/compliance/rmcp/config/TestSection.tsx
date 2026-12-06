/** Test a profile: try answers against the settings on screen. Nothing is recorded. */
import { useState } from 'react';
import { Check } from 'lucide-react';
import { DsButton, DsCard, Notice } from '../../../../layout/page';
import {
  requirementsForBand,
  scoreAnswers,
  type RmcpAnswers,
} from '../../../../../../shared/compliance';
import { useReports } from '../../hooks';
import { BandPill, Field } from '../../parts';
import { Choice, ConfigCard, ScaleBar, type FrameworkSectionProps } from './configParts';

type Props = Pick<FrameworkSectionProps, 'config' | 'kind'>;

export function TestSection({ config, kind }: Props) {
  const fw = config.frameworks[kind];
  const [answers, setAnswers] = useState<RmcpAnswers>({});
  const [from, setFrom] = useState('');
  const reports = useReports();
  const past = (reports.data ?? []).filter(
    (r) => r.subjectKind === kind && r.status === 'finalised',
  );

  const score = scoreAnswers(fw, answers);
  const rule = fw.bandRules[score.band];
  const needs = requirementsForBand(fw, score.band);

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <ConfigCard
        title="Test a profile"
        hint="Try answers against the settings as they stand now, including changes you have not saved. Nothing is recorded."
        actions={
          score.answered > 0 && (
            <DsButton
              size="sm"
              variant="ghost"
              onClick={() => {
                setAnswers({});
                setFrom('');
              }}
            >
              Clear answers
            </DsButton>
          )
        }
      >
        <div className="ds-card-b grid gap-4">
          {past.length > 0 && (
            <Field label="Start from a finalised report" htmlFor="test-from">
              <Choice
                id="test-from"
                value={from}
                options={[
                  { value: '', label: 'Blank' },
                  ...past.map((r) => ({ value: r.id, label: `${r.subjectName} · ${r.number}` })),
                ]}
                onChange={(id) => {
                  setFrom(id);
                  setAnswers({ ...(past.find((r) => r.id === id)?.answers ?? {}) });
                }}
              />
            </Field>
          )}
          {fw.factors.length === 0 && (
            <p className="text-sm text-nw-text-2">
              There are no questions to answer yet. Add them under Questions and scoring.
            </p>
          )}
          {fw.factors.map((factor) => (
            <fieldset key={factor.id} className="grid gap-3">
              <legend className="mb-1 text-xs font-semibold text-nw-text-3">
                {factor.name} · {factor.weight}%
              </legend>
              {factor.questions.map((q) => (
                <Field key={q.id} label={q.text} htmlFor={`test-${q.id}`}>
                  <Choice
                    id={`test-${q.id}`}
                    value={answers[q.id] === undefined ? '' : String(answers[q.id])}
                    options={[
                      { value: '', label: 'Not answered' },
                      ...q.answers.map((a, i) => ({
                        value: String(i),
                        label: `${a.label} (${a.points})`,
                      })),
                    ]}
                    onChange={(value) =>
                      setAnswers((current) => {
                        const next = { ...current };
                        if (value === '') delete next[q.id];
                        else next[q.id] = Number(value);
                        return next;
                      })
                    }
                  />
                </Field>
              ))}
            </fieldset>
          ))}
        </div>
      </ConfigCard>

      <div className="grid gap-5 xl:sticky xl:top-20">
        <DsCard aria-label="Result">
          <div className="ds-card-b grid gap-3">
            <span className="text-xs font-semibold text-nw-text-3">Result</span>
            <div className="flex items-end gap-2">
              <b
                className="text-4xl font-semibold leading-none text-nw-ink"
                data-testid="test-score"
              >
                {score.total}
              </b>
              <span className="ds-meta">of 100</span>
              <span className="flex-1" />
              <BandPill band={score.band} />
            </div>
            <ScaleBar mediumFrom={fw.mediumFrom} highFrom={fw.highFrom} mark={score.total} />
            <ul className="mt-1 grid gap-2">
              {score.factors.map((f) => (
                <li key={f.id}>
                  <div className="flex justify-between gap-3 text-[13px]">
                    <span className="min-w-0 truncate">{f.name}</span>
                    <span className="shrink-0 tabular-nums text-nw-text-2">
                      {f.score.toFixed(1)} / {f.weight}
                    </span>
                  </div>
                  <div className="ds-meter">
                    <i style={{ width: `${f.weight ? (f.score / f.weight) * 100 : 0}%` }} />
                  </div>
                </li>
              ))}
            </ul>
            {score.alwaysHigh.length > 0 && (
              <Notice kind="attention" title="Rated High whatever the score:">
                {score.alwaysHigh.join('; ')}.
              </Notice>
            )}
            <span className="ds-meta">
              {score.answered} of {score.questions} answered
            </span>
          </div>
        </DsCard>

        <ConfigCard
          as="h3"
          title={rule.dueDiligence || 'Due diligence'}
          hint={`Review every ${rule.reviewMonths} months · ${rule.approver || 'Nobody set'} signs off`}
        >
          <ul className="ds-card-b grid gap-1.5 text-sm">
            {needs.length === 0 && <li className="text-nw-text-2">Nothing is required.</li>}
            {needs.map((r) => (
              <li key={r.id} className="flex items-start gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-nw-text-3" aria-hidden="true" />
                <span>
                  {r.name}
                  {r.need === 'optional' && <span className="ds-meta"> (optional)</span>}
                </span>
              </li>
            ))}
          </ul>
        </ConfigCard>
      </div>
    </div>
  );
}
