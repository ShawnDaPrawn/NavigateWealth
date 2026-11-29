/** Reporting and records: FIC report deadlines, screening settings and record keeping. */
import { NumberInputField } from '../../../../../ui/number-input';
import { DsCard, DsPill } from '../../../../layout/page';
import { Field } from '../../parts';
import {
  Automatic,
  BasisChip,
  ConfigCard,
  FormSection,
  NotAutomatic,
  SwitchRow,
  type SectionProps,
} from './configParts';
import { wholeNumber } from './configHelpers';

const FIC_REPORTS = [
  {
    name: 'Suspicious or unusual transaction',
    when: 'Anyone knows or suspects a transaction involves crime, tax evasion or has no lawful purpose',
    deadline: '15 business days',
    basis: 'FICA s29',
  },
  {
    name: 'Cash threshold',
    when: 'Cash over R49 999.99 is received or paid',
    deadline: '3 business days',
    basis: 'FICA s28',
  },
  {
    name: 'Terrorist property',
    when: 'We hold property linked to a sanctioned person or entity',
    deadline: '5 business days',
    basis: 'FICA s28A',
  },
];

export function ReportingSection({ config, edit, readOnly }: SectionProps) {
  const s = config.settings;
  return (
    <>
      <ConfigCard
        title="Reports to the Financial Intelligence Centre"
        hint="Deadlines are set by law and cannot be changed here."
        actions={<DsPill>Set by law</DsPill>}
      >
        <ul>
          {FIC_REPORTS.map((r) => (
            <li
              key={r.name}
              className="grid gap-x-4 gap-y-1 border-t border-nw-line-soft px-5 py-3 text-sm first:border-t-0 md:grid-cols-[1fr_1.6fr_8rem_auto] md:items-start"
            >
              <b className="font-semibold text-nw-ink">{r.name}</b>
              <span className="text-nw-text">{r.when}</span>
              <span className="whitespace-nowrap text-nw-ink">
                <span className="mr-2 text-xs font-semibold text-nw-text-3 md:hidden">
                  Deadline
                </span>
                {r.deadline}
              </span>
              <span>
                <BasisChip>{r.basis}</BasisChip>
              </span>
            </li>
          ))}
        </ul>
      </ConfigCard>

      <DsCard>
        <FormSection
          title="Raising a concern"
          hint="How staff tell the compliance officer about something suspicious."
        >
          <p className="text-sm text-nw-text">
            Concerns appear on the Overview of{' '}
            <b className="font-semibold text-nw-ink">{s.complianceOfficer || 'nobody yet'}</b>
            {s.deputy ? (
              <>
                , and to <b className="font-semibold text-nw-ink">{s.deputy}</b> when they are away
              </>
            ) : null}
            . Change who that is under Roles and training.
          </p>
          <p className="text-[13px] text-nw-text-3">
            Telling a client about a report is a criminal offence. A concern is kept in the FIC
            reports register and never appears on the client’s profile.
          </p>
        </FormSection>

        <FormSection title="Screening" hint="How names are compared with the screening lists.">
          <Field
            label="Flag a name as a possible match from this similarity (%)"
            hint="Between 60 and 100. 85 is a sensible start: lower finds more namesakes, higher can miss a misspelt name."
            htmlFor="match-threshold"
          >
            <NumberInputField
              id="match-threshold"
              className="max-w-[10rem]"
              value={s.matchThreshold}
              disabled={readOnly}
              onValueChange={(v) =>
                edit((c) => {
                  c.settings.matchThreshold = wholeNumber(v, 60, 100);
                })
              }
            />
          </Field>
          <SwitchRow
            id="use-dob"
            label="Use date of birth to rank namesakes"
            hint="A list entry born in a different year is still shown, lower down, for a person to rule out."
            badge={<Automatic>Applied on every screening</Automatic>}
            checked={s.useDateOfBirth}
            disabled={readOnly}
            onChange={(checked) =>
              edit((c) => {
                c.settings.useDateOfBirth = checked;
              })
            }
          />
          <Field
            label="Warn when a list has not been replaced for (days)"
            hint="The list is marked out of date on the Overview and under Screening lists."
            htmlFor="list-stale-days"
          >
            <NumberInputField
              id="list-stale-days"
              className="max-w-[10rem]"
              value={s.listStaleDays}
              disabled={readOnly}
              onValueChange={(v) =>
                edit((c) => {
                  c.settings.listStaleDays = wholeNumber(v, 1, 730);
                })
              }
            />
          </Field>
        </FormSection>

        <FormSection title="On a sanctions match" hint="What happens when a match is confirmed.">
          <SwitchRow
            id="sanctions-stop"
            label="Stop the report for that person"
            hint="Required by FICA s26B. Cannot be switched off."
            badge={<Automatic>Done by the system</Automatic>}
            checked
            disabled
          />
          <p className="text-[13px] text-nw-text-3">
            The compliance officer must then freeze any property held, stop dealing with the person
            and file a terrorist property report within 5 business days (FICA s28A). Record it in
            the FIC reports register.
          </p>
        </FormSection>

        <FormSection title="Records" hint="What is kept and for how long.">
          <Field
            label="Keep client records for (years)"
            hint="After the relationship ends. The law requires at least 5 years (FICA s23)."
            htmlFor="retention-years"
            error={s.retentionYears >= 5 ? undefined : 'Records must be kept for at least 5 years.'}
          >
            <NumberInputField
              id="retention-years"
              className="max-w-[10rem]"
              value={s.retentionYears}
              disabled={readOnly}
              onValueChange={(v) =>
                edit((c) => {
                  c.settings.retentionYears = wholeNumber(v, 5, 30);
                })
              }
            />
          </Field>
          <div>
            <NotAutomatic />
            <p className="mt-1 text-[13px] text-nw-text-3">
              Nothing is deleted when the period ends. Kept for every person: risk reports, identity
              and screening results with the list versions used, and every decision with who made
              it.
            </p>
          </div>
        </FormSection>
      </DsCard>
    </>
  );
}
