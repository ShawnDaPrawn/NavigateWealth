/**
 * The answers of one step as a few lines of text, for the review before a
 * will is drafted. It reads the working copy, so it can be shown while a
 * question is still open.
 */
import { PRIMARY_EXECUTOR } from '../../../shared/wills/willLaw';
import type { QuestionStep } from '../../../shared/wills/questionnaire/reading';
import type { WillWorking } from '../../../shared/wills/questionnaire/working';
import {
  FUNERAL_OPTIONS,
  MARITAL_REGIME_OPTIONS,
  MARITAL_STATUS_OPTIONS,
  bequestTypeLabel,
  personName,
  type Option,
} from './labels';

const NOT_ANSWERED = 'Not answered yet';

const wordFor = <T extends string>(options: ReadonlyArray<Option<T>>, value: T | ''): string =>
  options.find((option) => option.value === value)?.label ?? NOT_ANSWERED;

const DAY = new Intl.DateTimeFormat('en-ZA', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Africa/Johannesburg',
});

/**
 * "1 January 1980" for 1980-01-01, or for a moment on that day in South
 * Africa. Text that is neither stands as it is.
 */
export function dayInWords(isoDate: string): string {
  const day = new Date(isoDate);
  return /^\d{4}-\d{2}-\d{2}(T|$)/.test(isoDate) && !Number.isNaN(day.getTime())
    ? DAY.format(day)
    : isoDate;
}

const RAND = new Intl.NumberFormat('en-ZA', {
  style: 'currency',
  currency: 'ZAR',
});
/** A gift reads back to the cent when it was given to the cent. */
const rands = (amount: number) => RAND.format(amount).replace(/[.,]00$/, '');

// The questionnaire's options speak as the person ("my will"); the summary
// speaks to them ("your will").
const IF_HEIR_DIES_WORDS: Partial<Record<string, string>> = {
  descendants: 'their descendants take their share',
  other_heirs: 'their share goes to your other heirs',
  named_substitute: 'the person you name below takes their share',
};

const MINORS_METHOD_WORDS: Partial<Record<string, string>> = {
  testamentary_trust: 'In a trust set up by your will',
  guardian_holds: 'With the child’s guardian',
  guardians_fund: 'In the Guardian’s Fund',
};

const CIRCUMSTANCE_WORDS: Record<keyof WillWorking['circumstances'], string> = {
  hasForeignAssets: 'You own something outside South Africa',
  hasForeignWill: 'You have a will in another country',
  hasTrustInterests: 'Some of your assets are held in a trust',
  wantsToDisinherit: 'You want to leave out a spouse or a child',
  hasPreviousWill: 'You have made a will before',
};

export function summarise(working: WillWorking, step: QuestionStep): string[] {
  const nameOf = (personId: string): string => {
    const person = working.people.find((other) => other.id === personId);
    return person ? personName(person) : 'Someone removed from your list';
  };
  const names = (personIds: readonly string[]) => personIds.map(nameOf).join(', ');

  switch (step) {
    case 'you': {
      const { testator } = working;
      return [
        testator.fullName.trim() || NOT_ANSWERED,
        ...(testator.idNumber.trim()
          ? [
              `${testator.idType === 'passport' ? 'Passport' : 'ID number'} ${testator.idNumber.trim()}`,
            ]
          : []),
        ...(testator.dateOfBirth ? [`Born ${dayInWords(testator.dateOfBirth)}`] : []),
        ...(testator.address.trim() ? [testator.address.trim()] : []),
        ...(testator.domicile
          ? [
              testator.domicile === 'south_africa'
                ? 'South Africa is your permanent home'
                : 'Your permanent home is in another country',
            ]
          : []),
      ];
    }
    case 'family': {
      const { marital, people } = working;
      const regime =
        marital.status === 'married' && marital.regime
          ? `, ${wordFor(MARITAL_REGIME_OPTIONS, marital.regime).toLowerCase()}`
          : '';
      return [
        `${wordFor(MARITAL_STATUS_OPTIONS, marital.status)}${regime}`,
        ...(['married', 'life_partner'].includes(marital.status) &&
        marital.partnerPersonIds.length > 0
          ? [`Your spouse or partner: ${names(marital.partnerPersonIds)}`]
          : []),
        people.length === 0
          ? 'Nobody is named yet'
          : `${people.length === 1 ? '1 person or organisation' : `${people.length} people and organisations`} named: ${people.map(personName).join(', ')}`,
      ];
    }
    case 'executor':
      return [
        `${PRIMARY_EXECUTOR.legalName}, trading as ${PRIMARY_EXECUTOR.tradingName}`,
        working.coExecutor.wanted === null
          ? NOT_ANSWERED
          : working.coExecutor.wanted && working.coExecutor.personId
            ? `Co-executor: ${nameOf(working.coExecutor.personId)}`
            : working.coExecutor.wanted
              ? 'Co-executor: nobody chosen yet'
              : 'No co-executor',
      ];
    case 'guardians': {
      const { guardians } = working;
      return [
        guardians.guardianPersonId
          ? `Guardian: ${nameOf(guardians.guardianPersonId)}`
          : 'No guardian named',
        ...(guardians.guardianPersonId && guardians.alternateGuardianPersonId
          ? [`If they cannot: ${nameOf(guardians.alternateGuardianPersonId)}`]
          : []),
      ];
    }
    case 'bequests':
      if (working.hasBequests === null) return [NOT_ANSWERED];
      if (!working.hasBequests || working.bequests.length === 0) return ['No particular gifts'];
      return working.bequests.map((bequest) => {
        const what =
          bequest.type === 'cash' && bequest.amount
            ? `${rands(bequest.amount)}: ${bequest.description.trim()}`
            : bequest.description.trim() || bequestTypeLabel(bequest);
        const who =
          bequest.beneficiaryPersonIds.length > 0
            ? names(bequest.beneficiaryPersonIds)
            : 'nobody chosen yet';
        return `${what}, to ${who}`;
      });
    case 'residue': {
      const { residue } = working;
      if (residue.heirs.length === 0) return ['No heir chosen yet'];
      const several = residue.heirs.length > 1;
      return [
        ...residue.heirs.map((heir) =>
          several
            ? `${nameOf(heir.personId)}: ${heir.sharePercent === null ? 'share not given' : `${heir.sharePercent}%`}`
            : `Everything to ${nameOf(heir.personId)}`,
        ),
        `If an heir dies before you: ${IF_HEIR_DIES_WORDS[residue.ifHeirPredeceases] ?? NOT_ANSWERED.toLowerCase()}`,
        ...residue.substitutes
          .filter(
            (substitute) => residue.ifHeirPredeceases === 'named_substitute' && substitute.personId,
          )
          .map(
            (substitute) =>
              `In place of ${nameOf(substitute.forPersonId)}: ${nameOf(substitute.personId)}`,
          ),
        ...(residue.fallbackPersonIds.length > 0
          ? [`If none of them is alive: ${names(residue.fallbackPersonIds)}`]
          : []),
      ];
    }
    case 'minors': {
      const { minors } = working;
      const trust = minors.method === 'testamentary_trust';
      return [
        MINORS_METHOD_WORDS[minors.method] ?? NOT_ANSWERED,
        ...(trust && minors.vestingAge ? [`Handed over at ${minors.vestingAge}`] : []),
        ...(trust
          ? [
              minors.trusteePersonIds.length > 0
                ? `Trustees: ${names(minors.trusteePersonIds)}`
                : 'No trustee chosen yet',
            ]
          : []),
      ];
    }
    case 'circumstances': {
      const { circumstances, wishes } = working;
      const fields = Object.keys(CIRCUMSTANCE_WORDS) as Array<keyof typeof CIRCUMSTANCE_WORDS>;
      const applies = fields.filter((field) => circumstances[field] === true);
      const open = fields.some((field) => circumstances[field] === null);
      return [
        ...(applies.length > 0
          ? applies.map((field) => CIRCUMSTANCE_WORDS[field])
          : [open ? NOT_ANSWERED : 'Nothing abroad, no trust, nobody left out, no earlier will']),
        working.protectInheritances === null
          ? 'Inheritances and your heirs’ marriages: not answered yet'
          : working.protectInheritances
            ? 'Inheritances stay out of your heirs’ marriages'
            : 'Inheritances are not kept out of your heirs’ marriages',
        ...(wishes.funeral && wishes.funeral !== 'no_preference'
          ? [`Funeral: ${wordFor(FUNERAL_OPTIONS, wishes.funeral).toLowerCase()}`]
          : []),
        ...(wishes.organDonor === null
          ? []
          : [
              wishes.organDonor
                ? 'You wish to donate your organs and tissue'
                : 'You do not wish to donate your organs and tissue',
            ]),
      ];
    }
  }
}
