/**
 * What the portal's Vasco may read of a client's record.
 *
 * Staff keep things on a client's record that the client is not shown: the
 * firm's risk rating, a note on an upload, the reason an adviser changed a
 * figure. The record used to give Vasco everything except a list of forbidden
 * names, so each new field was told to the client until somebody thought to
 * stop it. Here a field reaches the client's chat only because it is named, and
 * it is named because the client typed it or the portal shows it to them.
 *
 * Add a field here when the portal starts to show it, not before.
 */

/** `plain`: a value, never an object. `whole`: a value and everything in it. */
export type Allowed = 'plain' | 'whole' | { readonly [field: string]: Allowed };

const named = (names: string, how: 'plain' | 'whole' = 'plain'): Record<string, Allowed> =>
  Object.fromEntries(names.split(' ').map((name) => [name, how]));

/** The allowed part of a stored value, in the order the list names it. */
export function pickAllowed(value: unknown, allowed: Allowed): unknown {
  if (allowed === 'whole' || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => pickAllowed(item, allowed));
  if (typeof value !== 'object') return allowed === 'plain' ? value : undefined;
  if (allowed === 'plain') return undefined;
  const row = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(allowed).map(([field, rule]) => [field, pickAllowed(row[field], rule)]),
  );
}

const PERSON = named(
  'title firstName middleName lastName surname preferredName dateOfBirth gender nationality maritalStatus maritalRegime email phoneNumber cellphone grossIncome netIncome',
);

const RISK_PROFILE = named('riskCategory totalScore dateCompleted');

const PROFILE: Allowed = {
  ...PERSON,
  // Older records keep the same details one level down.
  personalInformation: PERSON,
  ...named(
    'secondaryEmail alternativePhone preferredContactMethod emergencyContactName emergencyContactRelationship emergencyContactPhone emergencyContactEmail grossMonthlyIncome netMonthlyIncome grossAnnualIncome netAnnualIncome employmentCountry employmentStatus selfEmployedCompanyName selfEmployedIndustry selfEmployedDescription',
  ),
  ...named(
    'residentialAddressLine1 residentialAddressLine2 residentialSuburb residentialCity residentialProvince residentialPostalCode residentialCountry workAddressLine1 workAddressLine2 workSuburb workCity workProvince workPostalCode workCountry postalSameAsResidential postalAddressLine1 postalAddressLine2 postalSuburb postalCity postalProvince postalPostalCode postalCountry',
  ),
  ...named(
    'height heightUnit weight weightUnit bloodType smokerStatus formerSmoker quitSmokingYear alcoholConsumption hasChronicConditions',
  ),
  employers: {
    ...named('employerName jobTitle industry isPrimary'),
    ...named('benefits occupationalDuties', 'whole'),
  },
  additionalIncomeSources: named('sourceType description monthlyIncome startDate'),
  chronicConditions: named('conditionName monthDiagnosed yearDiagnosed onTreatment treatingDoctor'),
  familyMembers: named(
    'fullName relationship dateOfBirth gender isFinanciallyDependent isIncludedInEstatePlanning notes',
  ),
  assets: named('name type customType description provider ownershipType value'),
  liabilities: named(
    'name type description provider outstandingBalance monthlyPayment interestRate',
  ),
  budgetExpenses: named('description amount category'),
  riskAssessment: RISK_PROFILE,
  planningProfile: named(
    'plannedRetirementAge retirementIncomeTargetPercent emergencyFundTargetMonths emergencyFundCurrentAmount investmentKnowledge investmentExperienceYears investmentProductsHeld capacityForLoss capacityForLossNotes',
  ),
};

/** Uploads of the documents, tax planning and estate planning modules. */
const DOCUMENT = named(
  'type title description productCategory subcategory policyNumber packTitle documentType taxYear signingDate fileName uploadDate uploadedAt status',
);

const MESSAGE = named('subject content category priority created_at sender_name read');

/**
 * A published analysis is the client's: its results and what they were worked
 * out from. The adviser's changes and the reasons for them are not.
 */
const DATES = named('publishedAt version');
const ANALYSIS: Record<string, Allowed> = {
  risk: {
    ...DATES,
    finalNeeds: named(
      'label grossNeed existingCoverPersonal existingCoverGroup existingCoverTotal netShortfall isOverinsured overinsuredAmount finalRecommendedCover assumptions riskNotes',
    ),
    inputData: {
      ...named(
        'currentAge retirementAge employmentType grossMonthlyIncome grossAnnualIncome netMonthlyIncome netAnnualIncome totalOutstandingDebts totalCurrentAssets totalEstateValue liquidAssetsAvailable spouseFullName spouseAverageMonthlyIncome combinedHouseholdIncome clientIncomePercentage totalHouseholdMonthlyExpenditure incomeEscalationAssumption investmentReturnAssumption educationInflationAssumption incomeReplacementRatio disabilityIncomeReplacementRatio',
      ),
      ...named('dependants existingCover incomeProtectionSettings', 'whole'),
    },
    calculations: named('life disability severeIllness incomeProtection', 'whole'),
    complianceDisclaimers: 'plain',
  },
  medical: {
    ...DATES,
    // The portal shows the adviser's figure where there is one.
    adjustments: named(
      'hospitalCoverOverride msaOverride dependentsOverride ljpBandOverride gapCoverOverride',
    ),
    results: 'whole',
    inputs: {
      ...named(
        'currentAge clientAge maritalStatus spousePartner childrenCount adultDependantsCount netMonthlyIncome grossMonthlyIncome totalMonthlyExpenses currentMedicalExpenses discretionarySpending emergencyFundSavings severeCriticalIllnessCover chronicPmbCount plannedProcedures24m specialistVisitFreq providerChoicePreference annualDayToDayEstimate cashflowSensitivity coveredBeforeApril2001 creditableCoverageYearsAfter21 yearsWithoutCoverAfter35 existingPlanType existingTotalPremium existingMSA existingLJP existingHospitalCover existingDependents',
      ),
      ...named('dependants healthNeeds currentPlan preferences', 'whole'),
    },
  },
  retirement: {
    ...DATES,
    results: 'whole',
    inputs: named(
      'currentAge retirementAge intendedRetirementAge currentMonthlyIncome currentGrossMonthlyIncome grossMonthlyIncome netMonthlyIncome currentMonthlyContribution totalMonthlyContribution currentRetirementSavings totalCurrentRetirementCapital otherRetirementCapital otherMonthlyRetirementIncome yearsInRetirement yearsToRetirement replacementRatio targetReplacementRatio inflationRate longTermInflationRate preRetirementReturn postRetirementReturn preRetirementInvestmentReturn postRetirementInvestmentReturn salaryEscalation premiumEscalation',
    ),
  },
  investment: {
    ...DATES,
    results: 'whole',
    inputs: {
      ...named(
        'currentAge householdDependants grossMonthlyIncome netMonthlyIncome clientRiskProfile longTermInflationRate totalDiscretionaryCapitalCurrent totalDiscretionaryMonthlyContributions',
      ),
      ...named('goals discretionaryInvestments expectedRealReturns', 'whole'),
    },
  },
  tax: {
    ...DATES,
    finalResults: 'whole',
    recommendations: named('title description impactValue status'),
    adviserNotes: 'plain',
    inputs: named(
      'age maritalStatus taxResidency numberOfDependants employmentIncome variableIncome businessIncome businessExpenses rentalIncome rentalExpenses interestIncome dividendIncome foreignIncome capitalGainsRealised raContributions employerFundContributions tfsaContributionsLifetime tfsaContributionsThisYear medicalSchemeMembers medicalSchemeContributions outOfPocketMedicalExpenses hasDisability',
    ),
  },
  estate: {
    ...DATES,
    results: named(
      'executiveSummary deathBalanceSheet liquidityAnalysis beneficiaryAlignment minorChildrenAnalysis businessContinuity structuralRisks integrationWithOtherFNAs assumptions',
      'whole',
    ),
    adviserNotes: 'plain',
    inputs: {
      ...named('hasOffshorAssets hasTrusts trustDetails'),
      familyInfo: named('age maritalStatus spouseName spouseAge citizenship taxResidency'),
      ...named('dependants willInfo assets liabilities lifePolicies assumptions', 'whole'),
    },
  },
};

export const CLIENT_VIEW = {
  profile: PROFILE,
  document: DOCUMENT,
  signature: named('title message status sent_at completed_at expires_at'),
  message: MESSAGE,
  beneficiary: named('name relationship share percentage'),
  riskProfile: RISK_PROFILE,
  analysis: ANALYSIS,
} as const;

/**
 * The kinds of product field the client is told. Not `long_text`: that is the
 * Notes box staff write in, which the portal does not show.
 */
export const CLIENT_POLICY_FIELD_TYPES: ReadonlySet<unknown> = new Set(
  'text number currency percentage date date_inception boolean dropdown beneficiary_table fund_table'.split(
    ' ',
  ),
);
