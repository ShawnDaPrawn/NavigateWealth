/**
 * What the client-overview PDF says, and in which order.
 *
 * The real jsPDF renders; a recording subclass captures every text() call so
 * the tests can pin the SECTION ORDER and key content without parsing PDF
 * bytes. The y-cursor threads through eighteen sections: a reordered or
 * dropped one changes the recorded sequence and goes red here.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';

const recorded = vi.hoisted(() => ({ texts: [] as string[], factoryRan: false, instantiated: 0 }));

vi.mock('npm:jspdf', async () => {
  const real = await vi.importActual<typeof import('jspdf')>('jspdf');
  recorded.factoryRan = true;
  class RecordingJsPDF extends real.jsPDF {
    constructor(...args: ConstructorParameters<typeof real.jsPDF>) {
      super(...args);
      recorded.instantiated++;
      // jsPDF assigns its API methods onto the instance in the constructor,
      // shadowing any prototype override — so wrap the instance method.
      const origText = this.text.bind(this);
      (this as { text: (...a: unknown[]) => unknown }).text = (...args: unknown[]) => {
        const first = args[0];
        if (typeof first === 'string') recorded.texts.push(first);
        else if (Array.isArray(first)) recorded.texts.push(...first.map(String));
        return origText(...(args as Parameters<typeof origText>));
      };
    }
  }
  return { ...real, jsPDF: RecordingJsPDF };
});

import { readPdfPages } from '@/test/pdfText';
import {
  generateClientOverviewPDF,
  type ClientOverviewReportData,
} from '../client-overview-pdf-service.ts';

const FULL_DATA: ClientOverviewReportData = {
  client: {
    firstName: 'Thandi',
    lastName: 'Mokoena',
    email: 'thandi@example.co.za',
    applicationNumber: 'APP-0042',
    applicationStatus: 'Active',
    createdAt: '2025-03-01T08:00:00.000Z',
  },
  profile: {
    title: 'Ms',
    firstName: 'Thandi',
    lastName: 'Mokoena',
    dateOfBirth: '1985-06-15',
    age: 40,
    gender: 'Female',
    maskedIdNumber: '850615*****88',
    maritalStatus: 'Married',
    email: 'thandi@example.co.za',
    phone: '+27 82 000 0000',
    employmentStatus: 'Employed',
    employer: 'Acme Ltd',
    riskProfile: 'Balanced (score 19 of 30)',
  },
  financials: {
    grossMonthly: 85000,
    grossAnnual: 1020000,
    netMonthly: 62000,
    totalAllPremiums: 7400,
    totalLifeCover: 2500000,
    totalSevereIllness: 900000,
    totalDisability: 1500000,
    retirementCurrentValue: 1250000,
    investmentCurrentValue: 340000,
    totalAssets: 3200000,
    totalLiabilities: 1450000,
    netWorth: 1750000,
    premiumToIncomeRatio: 8.7,
    retirementSavingsRate: 12.5,
    totalMonthlyDebt: 18500,
  },
  policySummary: [
    {
      category: 'Risk',
      provider: 'Discovery',
      number: 'LIFE-0001/A',
      coverOrValue: 'R 2 500 000 life',
      premium: 2400,
    },
    {
      category: 'Retirement',
      provider: 'Allan Gray',
      coverOrValue: 'R 1 250 000',
      premium: 5000,
    },
  ],
  gapAnalysis: [
    {
      label: 'Life Cover',
      status: 'good',
      current: 'R2,500,000',
      recommended: 'R2,400,000',
      detail: 'Covers outstanding bond and income replacement.',
    },
  ],
  fnaStatuses: [
    {
      name: 'Risk FNA',
      status: 'published',
      publishedAt: '2026-01-10',
      nextReviewDue: '2027-01-10',
    },
  ],
  actionItems: [
    {
      priority: 'urgent',
      category: 'Cover',
      title: 'Increase disability cover',
      detail: 'Gap of R500k.',
    },
  ],
  assets: [{ description: 'Primary residence', value: 2400000 }],
  liabilities: [{ description: 'Home loan', outstandingBalance: 1400000, monthlyPayment: 16500 }],
  dependants: [
    {
      name: 'Lwazi Mokoena',
      relationship: 'Son',
      dateOfBirth: '2015-02-01',
      isFinanciallyDependent: true,
    },
  ],
  healthScore: 72,
  healthLabel: 'Fair',
  kpiSummary: [
    { id: 'dti', displayValue: '21.8%', status: 'good', detail: 'Comfortable range' },
    { id: 'savings_rate', displayValue: '—', status: 'no-data' },
  ],
  cashflow: {
    grossIncome: 85000,
    netIncome: 62000,
    netIncomeEstimated: false,
    totalPremiums: 7400,
    debtPayments: 18500,
  },
  insuranceCoverage: [{ label: 'Life', existing: 2500000, recommended: 2400000 }],
  assetAllocation: [
    { type: 'Property', value: 2400000 },
    { type: 'Retirement funds', value: 1250000 },
  ],
  categoryKPIs: [
    {
      label: 'Risk',
      policyCount: 1,
      monthlyPremium: 2400,
      headlineValue: 'R2.5m',
      headlineLabel: 'Total cover',
    },
  ],
  documentsChecklist: {
    total: 4,
    available: 3,
    missing: 1,
    items: [
      { label: 'ID document', category: 'KYC', status: 'available' },
      { label: 'Proof of residence', category: 'KYC', status: 'missing' },
    ],
  },
  netWorthHistory: [
    { date: '2025-12-31', totalAssets: 3000000, totalLiabilities: 1500000, netWorth: 1500000 },
    { date: '2026-06-30', totalAssets: 3200000, totalLiabilities: 1450000, netWorth: 1750000 },
  ],
  generatedAt: '2026-08-23T12:00:00.000Z',
  advisorName: 'Shawn Francisco',
};

const ALL_HEADINGS = [
  '1. Client Profile',
  '2. Financial Snapshot',
  '2b. Financial Health Score',
  '2c. Key Performance Indicators',
  '2d. Monthly Cashflow Breakdown',
  '2e. Insurance Coverage Comparison',
  '2f. Asset Allocation',
  '2g. Policy Summary by Category',
  '2h. Documents Checklist',
  '3. Action Items & Recommendations',
  '4. Portfolio Summary',
  '5. Coverage & Gap Analysis',
  '6. FNA & Review Status',
  '7. Assets',
  '8. Liabilities',
  '9. Dependants & Family Members',
  'Net Worth Summary',
  'Net Worth Trend',
];

let bytes: Uint8Array;
/** What the full report wrote. */
let texts: string[];

/** The report of the full data with some of it changed: the file, and every line it says. */
async function printed(over: Partial<ClientOverviewReportData> = {}) {
  recorded.texts.length = 0;
  const file = await generateClientOverviewPDF({ ...FULL_DATA, ...over });
  return { file, lines: [...recorded.texts], words: recorded.texts.join(' ') };
}

beforeAll(async () => {
  const full = await printed();
  bytes = full.file;
  texts = full.lines;
});

describe('generateClientOverviewPDF', () => {
  it('actually records through the mocked jsPDF (net is watching, not vacuous)', () => {
    expect(recorded.factoryRan).toBe(true);
    expect(recorded.instantiated).toBeGreaterThanOrEqual(1);
    expect(texts.length).toBeGreaterThan(50);
  });

  it('returns real PDF bytes', () => {
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBeGreaterThan(5000);
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-');
  });

  it('renders every section heading exactly once, in order', () => {
    const headings = texts.filter((t) => ALL_HEADINGS.includes(t));
    expect(headings).toEqual(ALL_HEADINGS);
  });

  it('prints a name and a copied number the built-in fonts have no letters for', async () => {
    const { file } = await printed({
      client: { ...FULL_DATA.client, firstName: 'Mulalo', lastName: 'Ṋetshiavha' },
      profile: { ...FULL_DATA.profile!, phone: '\u202a+27 82 000 0000\u202c' },
    });
    const page = (await readPdfPages(file.slice().buffer)).join(' ');
    expect(page).toContain('Mulalo Netshiavha');
    expect(page).toContain('+27 82 000 0000');
  });

  it("carries the client's name and the advisor onto the page", () => {
    const all = texts.join('\n');
    expect(all).toContain('Thandi Mokoena');
    expect(all).toContain('Shawn Francisco');
  });

  it('renders the data rows that flow through the sections', () => {
    const all = texts.join('\n');
    expect(all).toContain('Increase disability cover'); // action item
    expect(all).toContain('Life Cover'); // gap analysis row label
    expect(all).toContain('Risk FNA'); // FNA status name
    expect(all).toContain('Lwazi Mokoena'); // dependant
    expect(all).toContain('LIFE-0001/A'); // policy number
    expect(all).toContain('R 2 500 000 life'); // what the policy covers
  });

  it('never prints a value that is missing', () => {
    // An app that no longer sent four of the scores made it print "undefined/100".
    expect(texts.join('\n')).not.toMatch(/undefined|null|NaN|\[object/);
  });

  it('gives the score with its label, and the indicators in words', () => {
    const all = texts.join(' ');
    expect(all).toContain('72/100 (Fair)');
    expect(all).toContain('On track');
    expect(all).toContain('Retirement Savings Rate');
    expect(all).toContain('No data');
    // "Adequate" is for cover against a recommendation.
    expect(all).toContain('Adequate');
  });

  it('says since when the net worth has changed', () => {
    expect(
      texts.some((t) => /^Net worth up by R.250.000 \(16\.7%\) since 31 Dec 2025\.$/.test(t)),
    ).toBe(true);
  });

  it('numbers the page footers on every page', () => {
    const footers = texts.filter((t) =>
      /^Navigate Wealth {2}\| {2}Confidential {2}\| {2}Page \d+ of \d+$/.test(t),
    );
    expect(footers.length).toBeGreaterThanOrEqual(2);
    expect(footers[0]).toBe(`Navigate Wealth  |  Confidential  |  Page 1 of ${footers.length}`);
    expect(footers[footers.length - 1]).toBe(
      `Navigate Wealth  |  Confidential  |  Page ${footers.length} of ${footers.length}`,
    );
  });
});

describe('generateClientOverviewPDF with minimal data', () => {
  it('says why there is no health score instead of printing one', async () => {
    const { lines } = await printed({
      healthScore: undefined,
      healthLabel: 'Not enough on file yet',
    });
    expect(lines).toContain('2b. Financial Health Score');
    expect(lines).toContain('Not enough on file yet');
    expect(lines.join('\n')).not.toMatch(/undefined|\/100/);
  });

  it('skips the optional sections and still produces a PDF', async () => {
    const { file, lines } = await printed({
      profile: null,
      healthScore: undefined,
      healthLabel: undefined,
      kpiSummary: undefined,
      cashflow: undefined,
      insuranceCoverage: undefined,
      assetAllocation: undefined,
      categoryKPIs: undefined,
      documentsChecklist: undefined,
      netWorthHistory: undefined,
      actionItems: [],
      policySummary: [],
      assets: [],
      liabilities: [],
      dependants: [],
    });
    expect(file.length).toBeGreaterThan(1000);
    const headings = lines.filter((t) => ALL_HEADINGS.includes(t));
    expect(headings).toEqual([
      '1. Client Profile',
      '2. Financial Snapshot',
      '5. Coverage & Gap Analysis',
      '6. FNA & Review Status',
      'Net Worth Summary',
    ]);
  });

  it('says what nobody has recorded, instead of zeros', async () => {
    const financials = Object.fromEntries(
      Object.keys(FULL_DATA.financials).map((name) => [name, 0]),
    ) as unknown as ClientOverviewReportData['financials'];
    const profile = { ...FULL_DATA.profile! };
    const { words } = await printed({
      financials,
      profile,
      gapAnalysis: [],
      cashflow: undefined,
      assets: [],
      liabilities: [],
    });
    // Smoking, two incomes on the first page; two again, the two shares of
    // the income and four figures of the balance sheet in the snapshot.
    expect(words.match(/Not recorded/g)).toHaveLength(11);
    expect(words).toContain('No needs analysis has been published yet');
    expect(words).toContain('No assets or debts are on file.');
  });

  it('prints a repayment that is on file without the balance still owed', async () => {
    const amounts = { totalAssets: 0, totalLiabilities: 0, netWorth: 0, totalMonthlyDebt: 4500 };
    const { words } = await printed({
      financials: { ...FULL_DATA.financials, ...amounts },
      assets: [{ description: 'Caravan', value: 0 }],
      liabilities: [{ description: 'Car finance', outstandingBalance: 0, monthlyPayment: 4500 }],
    });
    expect(words).toMatch(/Total Liabilities Not recorded/);
    expect(words).toMatch(/Monthly Debt Repayments R.4.500/);
    expect(words).toMatch(/Caravan Not recorded/);
    expect(words).toMatch(/Car finance Not recorded R.4.500/);
    expect(words).not.toContain('No assets or debts are on file.');
    expect(words).toContain('No value or balance is on file for the assets and debts above.');
  });

  it('prints the amounts that a page opened before this report sends', async () => {
    const policy = { coverAmount: 0, currentValue: 0 };
    const { words } = await printed({
      policySummary: [
        { ...policy, category: 'Risk', provider: 'Discovery', premium: 2400, coverAmount: 2500000 },
        { ...policy, category: 'Savings', provider: 'Sygnia', premium: 500, currentValue: 91000 },
        { ...policy, category: 'Medical', provider: 'Bonitas', premium: 3000 },
      ],
    });
    expect(words).toMatch(/Risk Discovery - R.2.500.000 R.2.400/);
    expect(words).toMatch(/Savings Sygnia - R.91.000 R.500/);
    expect(words).toMatch(/Medical Bonitas - - R.3.000/);
  });

  it.each([
    [undefined, 'Not recorded'],
    [true, 'Yes'],
    [false, 'No'],
  ])('prints the smoking answer %s as "%s"', async (smokerStatus, answer) => {
    const { lines } = await printed({ profile: { ...FULL_DATA.profile!, smokerStatus } });
    expect(lines[lines.findIndex((t) => t.startsWith('Smoker')) + 1]).toBe(answer);
  });
});

describe('the monthly cash flow', () => {
  const cashflow = { ...FULL_DATA.cashflow!, netIncomeEstimated: true };

  it('says that a net income is only estimated', async () => {
    const { words } = await printed({ cashflow });
    expect(words).toContain('Tax & Deductions (estimated)');
    expect(words).toContain('Net Monthly Income (estimated)');
  });

  it('says how much is short when more goes out than comes in', async () => {
    const { words } = await printed({ cashflow: { ...cashflow, debtPayments: 60000 } });
    expect(words).toMatch(/Short Each Month R.5.400 6\.4%/);
    expect(words).not.toContain('Disposable Income');
  });
});

describe('the net worth trend', () => {
  it('leaves the percentage out when it started from nothing', async () => {
    const [first, last] = FULL_DATA.netWorthHistory!;
    const { lines } = await printed({ netWorthHistory: [{ ...first, netWorth: 0 }, last] });
    expect(lines.some((t) => /^Net worth up by R.1.750.000 since 31 Dec 2025\.$/.test(t))).toBe(
      true,
    );
  });
});
