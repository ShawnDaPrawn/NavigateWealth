/** Ratings: where each band starts and what it means. */
import { Input } from '../../../../../ui/input';
import { NumberInputField } from '../../../../../ui/number-input';
import { Textarea } from '../../../../../ui/textarea';
import {
  RISK_BANDS,
  SUBJECT_KIND_LABELS,
  type BandRule,
  type RiskBand,
} from '../../../../../../shared/compliance';
import { BandPill, Field } from '../../parts';
import { ConfigCard, ScaleBar, type FrameworkSectionProps } from './configParts';
import { bandRange, wholeNumber } from './configHelpers';

export function RatingsSection({ config, edit, readOnly, kind }: FrameworkSectionProps) {
  const fw = config.frameworks[kind];
  const thresholdsOk = fw.mediumFrom >= 1 && fw.mediumFrom < fw.highFrom && fw.highFrom <= 99;

  const setRule = <K extends keyof BandRule>(band: RiskBand, key: K, value: BandRule[K]) =>
    edit((c) => {
      c.frameworks[kind].bandRules[band][key] = value;
    });

  return (
    <ConfigCard
      title="Ratings"
      hint={`Where each rating starts, and what it means for ${SUBJECT_KIND_LABELS[kind].toLowerCase()}.`}
    >
      <div className="ds-card-b grid gap-5">
        <ScaleBar mediumFrom={fw.mediumFrom} highFrom={fw.highFrom} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Medium starts at a score of"
            htmlFor={`medium-from-${kind}`}
            error={thresholdsOk ? undefined : 'Medium must start above 0 and below High.'}
          >
            <NumberInputField
              id={`medium-from-${kind}`}
              value={fw.mediumFrom}
              disabled={readOnly}
              onValueChange={(v) =>
                edit((c) => {
                  c.frameworks[kind].mediumFrom = wholeNumber(v, 1, 98);
                })
              }
            />
          </Field>
          <Field label="High starts at a score of" htmlFor={`high-from-${kind}`}>
            <NumberInputField
              id={`high-from-${kind}`}
              value={fw.highFrom}
              disabled={readOnly}
              onValueChange={(v) =>
                edit((c) => {
                  c.frameworks[kind].highFrom = wholeNumber(v, 2, 99);
                })
              }
            />
          </Field>
        </div>
        <div className="grid gap-3 lg:grid-cols-3">
          {RISK_BANDS.map((band) => {
            const rule = fw.bandRules[band];
            const id = `${kind}-${band}`;
            return (
              <div
                key={band}
                className="grid content-start gap-3 rounded-md border border-nw-line p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <BandPill band={band} />
                  <span className="ds-meta">Score {bandRange(fw, band)}</span>
                </div>
                <Field label="Due diligence level" htmlFor={`dd-${id}`}>
                  <Input
                    id={`dd-${id}`}
                    value={rule.dueDiligence}
                    maxLength={120}
                    disabled={readOnly}
                    onChange={(e) => setRule(band, 'dueDiligence', e.target.value)}
                  />
                </Field>
                <Field label="Review every (months)" htmlFor={`review-${id}`}>
                  <NumberInputField
                    id={`review-${id}`}
                    value={rule.reviewMonths}
                    disabled={readOnly}
                    onValueChange={(v) => setRule(band, 'reviewMonths', wholeNumber(v, 1, 120))}
                  />
                </Field>
                <Field label="Signed off by" htmlFor={`approver-${id}`}>
                  <Input
                    id={`approver-${id}`}
                    value={rule.approver}
                    maxLength={120}
                    disabled={readOnly}
                    onChange={(e) => setRule(band, 'approver', e.target.value)}
                  />
                </Field>
                <Field label="Shown on the report" htmlFor={`note-${id}`}>
                  <Textarea
                    id={`note-${id}`}
                    rows={3}
                    maxLength={600}
                    value={rule.note}
                    disabled={readOnly}
                    onChange={(e) => setRule(band, 'note', e.target.value)}
                  />
                </Field>
              </div>
            );
          })}
        </div>
      </div>
    </ConfigCard>
  );
}
