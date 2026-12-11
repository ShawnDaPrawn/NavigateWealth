/**
 * The late-joiner penalty a medical scheme may add to the contribution of
 * someone who joins at 35 or older without enough earlier cover.
 *
 * Regulation 13 of the regulations under the Medical Schemes Act: the years
 * in the penalty band are A = B − (35 + C), where B is the age on applying
 * and C the years of creditable coverage that can be shown.
 */
import type { CalculatorDefinition } from '../types';
import { isNumber, percentText, rands } from '../maths';

export interface LateJoinerValues {
  [key: string]: number | boolean;
  age: number;
  yearsCovered: number;
  contribution: number;
  coveredSince2001: boolean;
}

/** The age from which a new member is a late joiner. */
export const LATE_JOINER_AGE = 35;

/** The most a scheme may add, by years in the penalty band. `upTo` null is the open band. */
export const LATE_JOINER_BANDS: ReadonlyArray<{ from: number; upTo: number | null; rate: number }> =
  [
    { from: 1, upTo: 4, rate: 0.05 },
    { from: 5, upTo: 14, rate: 0.25 },
    { from: 15, upTo: 24, rate: 0.5 },
    { from: 25, upTo: null, rate: 0.75 },
  ];

/** Years in the penalty band: never below zero, and none under 35. */
export function penaltyBandYears(age: number, yearsCovered: number): number {
  if (age < LATE_JOINER_AGE) return 0;
  return Math.max(0, Math.floor(age) - (LATE_JOINER_AGE + Math.floor(yearsCovered)));
}

/** The largest penalty for that many years in the band, as a decimal. */
export function lateJoinerRate(bandYears: number): number {
  const band = LATE_JOINER_BANDS.find(
    (candidate) =>
      bandYears >= candidate.from && (candidate.upTo === null || bandYears <= candidate.upTo),
  );
  return band?.rate ?? 0;
}

const bandLabel = (band: (typeof LATE_JOINER_BANDS)[number]) =>
  band.upTo === null ? `${band.from} years or more` : `${band.from} to ${band.upTo} years`;

export const lateJoinerPenaltyCalculator: CalculatorDefinition<LateJoinerValues> = {
  id: 'late-joiner-penalty',
  title: 'Medical aid late-joiner penalty',
  area: 'utilities',
  summary: 'Estimates the late-joiner penalty on a medical scheme contribution.',
  answers: 'What will joining a medical scheme late cost me?',
  needs: [
    'Age on joining',
    'Years of earlier medical scheme cover that can be proved',
    'The monthly contribution before any penalty',
  ],
  gives: [
    'The largest penalty the scheme may add, each month and each year',
    'The years of cover that would move it to a lower band',
  ],
  fields: [
    { key: 'age', label: 'Age on joining', kind: 'number' },
    {
      key: 'coveredSince2001',
      label: 'Covered since before 1 April 2001',
      help: 'On a medical scheme since then with no break of more than three months.',
      kind: 'toggle',
    },
    {
      key: 'yearsCovered',
      label: 'Years of earlier cover that can be proved',
      kind: 'number',
      unit: 'years',
      visible: (v) => v.coveredSince2001 !== true,
      help: 'As a member or dependant of a South African medical scheme, shown by certificates of membership. Cover as a child dependant does not count.',
    },
    {
      key: 'contribution',
      label: 'Monthly contribution before the penalty',
      kind: 'currency',
      help: "The late joiner's own contribution, without any medical savings account portion.",
    },
  ],
  defaults: { age: 52, yearsCovered: 6, contribution: 4200, coveredSince2001: false },
  problem(v) {
    if (!isNumber(v.age) || v.age < 18 || v.age > 110) return 'Enter an age between 18 and 110.';
    if (v.coveredSince2001 !== true) {
      if (!isNumber(v.yearsCovered) || v.yearsCovered < 0) {
        return 'Enter the years of earlier cover, or 0.';
      }
      if (v.yearsCovered > v.age) return 'The years of cover cannot be more than the age.';
    }
    if (!isNumber(v.contribution) || v.contribution <= 0) {
      return 'Enter the monthly contribution.';
    }
    return null;
  },
  compute(v) {
    const exempt = v.coveredSince2001 === true;
    const covered = exempt ? 0 : v.yearsCovered;
    const bandYears = exempt ? 0 : penaltyBandYears(v.age, covered);
    const penaltyRate = lateJoinerRate(bandYears);
    const penalty = v.contribution * penaltyRate;
    const band = LATE_JOINER_BANDS.find(
      (candidate) =>
        bandYears >= candidate.from && (candidate.upTo === null || bandYears <= candidate.upTo),
    );
    // Years of cover still to be proved for the band below this one.
    const toLowerBand = band ? bandYears - band.from + 1 : 0;
    const lowerRate = band ? lateJoinerRate(band.from - 1) : 0;

    const rule = `Someone who joins a medical scheme at ${LATE_JOINER_AGE} or older is a late joiner. The years in the penalty band are the age on joining, less ${LATE_JOINER_AGE}, less the years of earlier cover that can be proved`;
    const notes = [
      exempt || bandYears <= 0
        ? `${rule}.`
        : `${rule}: here ${Math.floor(v.age)} − ${LATE_JOINER_AGE} − ${Math.floor(covered)} = ${bandYears}.`,
      "The percentages are the most a scheme may add. A scheme may charge less, and its rules say what it does. The penalty is on the late joiner's own contribution, not on the rest of the family's.",
      'Once set, the penalty stays for as long as the person is a member, and is worked out again on the new contribution each time contributions change.',
      'Earlier cover is proved with certificates of membership from the schemes concerned. Cover that cannot be proved is not counted.',
    ];
    if (exempt) {
      notes.unshift(
        'A person who has been on a medical scheme since before 1 April 2001, with no break of more than three months since, is not a late joiner at any age.',
      );
    }

    return {
      headline: exempt
        ? 'With unbroken cover since before 1 April 2001 there is no late-joiner penalty.'
        : penaltyRate <= 0
          ? v.age < LATE_JOINER_AGE
            ? `Under ${LATE_JOINER_AGE} there is no late-joiner penalty.`
            : `With ${Math.floor(covered)} years of earlier cover there are no years in the penalty band, so there is no penalty.`
          : `${bandYears} ${bandYears === 1 ? 'year' : 'years'} in the penalty band allows the scheme to add up to ${percentText(penaltyRate * 100)}: ${rands(penalty)} a month on a contribution of ${rands(v.contribution)}, for as long as the cover lasts.`,
      figures: [
        {
          label: 'Largest penalty',
          value: penaltyRate * 100,
          format: 'percent',
          tone: penaltyRate > 0 ? 'warn' : 'ok',
        },
        { label: 'Penalty a month', value: penalty, format: 'currency' },
        {
          label: 'Contribution with the penalty',
          value: v.contribution + penalty,
          format: 'currency',
        },
        { label: 'Penalty a year', value: penalty * 12, format: 'currency' },
        { label: 'Years in the penalty band', value: bandYears, format: 'number' },
        ...(band && toLowerBand > 0
          ? [
              {
                label: 'More years of cover to prove for the band below',
                value: toLowerBand,
                format: 'number' as const,
                meta:
                  lowerRate > 0
                    ? `The penalty would be ${percentText(lowerRate * 100)}`
                    : 'There would be no penalty',
              },
            ]
          : []),
      ],
      tables: [
        {
          title: 'The penalty bands',
          columns: [
            { label: 'Years in the penalty band' },
            { label: 'Largest penalty' },
            { label: 'A month on this contribution', format: 'currency' },
          ],
          rows: LATE_JOINER_BANDS.map((candidate) => [
            candidate === band ? `${bandLabel(candidate)} (this case)` : bandLabel(candidate),
            percentText(candidate.rate * 100),
            v.contribution * candidate.rate,
          ]),
        },
      ],
      notes,
    };
  },
};
