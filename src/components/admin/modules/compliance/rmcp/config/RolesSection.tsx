/** Roles and training: who is responsible, and how often staff are trained and screened. */
import { Input } from '../../../../../ui/input';
import { NumberInputField } from '../../../../../ui/number-input';
import { DsButton, DsCard } from '../../../../layout/page';
import type { RmcpSettings } from '../../../../../../shared/compliance';
import { Field } from '../../parts';
import { FormSection, NotAutomatic, type SectionProps } from './configParts';
import { wholeNumber } from './configHelpers';

type PersonKey = 'complianceOfficer' | 'deputy' | 'approver';

const PEOPLE: ReadonlyArray<{ key: PersonKey; label: string; hint: string }> = [
  { key: 'complianceOfficer', label: 'Compliance officer', hint: 'FICA s42A' },
  {
    key: 'deputy',
    label: 'Stands in when they are away',
    hint: 'Receives concerns in their place',
  },
  {
    key: 'approver',
    label: 'Approves the RMCP and high-risk and politically exposed clients',
    hint: 'Senior management, FICA s21F–G and s42(2B)',
  },
];

export function RolesSection({
  config,
  edit,
  readOnly,
  staffNames,
  onOpenRegister,
}: SectionProps & {
  /** Suggestions for the name fields. */
  staffNames: string[];
  onOpenRegister: (id: string) => void;
}) {
  const s = config.settings;
  const set = <K extends keyof RmcpSettings>(key: K, value: RmcpSettings[K]) =>
    edit((c) => {
      c.settings[key] = value;
    });

  return (
    <DsCard>
      <FormSection
        title="Who is responsible"
        hint="The Act makes senior management accountable and requires a compliance officer with enough seniority."
      >
        <datalist id="rmcp-staff-names">
          {staffNames.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <div className="grid gap-4 sm:grid-cols-2">
          {PEOPLE.map((p) => (
            <Field key={p.key} label={p.label} hint={p.hint} htmlFor={`role-${p.key}`}>
              <Input
                id={`role-${p.key}`}
                list="rmcp-staff-names"
                value={s[p.key]}
                maxLength={120}
                disabled={readOnly}
                placeholder="Name"
                onChange={(e) => set(p.key, e.target.value)}
              />
            </Field>
          ))}
        </div>
        <p className="text-[13px] text-nw-text-3">
          These names appear in the programme document. What each person may do in Compliance is set
          by their permissions in Personnel.
        </p>
      </FormSection>

      <FormSection title="Training" hint="FICA s43 requires ongoing training for everyone.">
        <Field label="Refresher for all staff every (months)" htmlFor="training-months">
          <NumberInputField
            id="training-months"
            className="max-w-[10rem]"
            value={s.trainingMonths}
            disabled={readOnly}
            onValueChange={(v) => set('trainingMonths', wholeNumber(v, 1, 60))}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <NotAutomatic />
          <DsButton size="sm" variant="ghost" onClick={() => onOpenRegister('training')}>
            Open the training register
          </DsButton>
        </div>
      </FormSection>

      <FormSection
        title="Staff screening"
        hint="FIC Directive 8: competence and integrity, before appointment and regularly afterwards."
      >
        <Field label="Screen existing staff every (months)" htmlFor="staff-screening-months">
          <NumberInputField
            id="staff-screening-months"
            className="max-w-[10rem]"
            value={s.staffScreeningMonths}
            disabled={readOnly}
            onValueChange={(v) => set('staffScreeningMonths', wholeNumber(v, 1, 60))}
          />
        </Field>
        <div>
          <NotAutomatic />
          <p className="mt-1 text-[13px] text-nw-text-3">
            The date a staff member’s next report falls due comes from “Review every” under Ratings
            and due diligence for Staff members. Keep the two the same.
          </p>
        </div>
        <div>
          <DsButton size="sm" variant="ghost" onClick={() => onOpenRegister('staff-screening')}>
            Open the staff screening register
          </DsButton>
        </div>
      </FormSection>
    </DsCard>
  );
}
