import { Client, ClientFilters } from './types';
import { CONFIG, PERSONNEL_ROLES } from './constants';
import type { KPIStatus } from './constants';
import { toCsv } from '../../../../shared/formatting/csv';
import { matchesTyped } from '../../../../shared/utils/matchesTyped';
import { saveCsv } from '../../../../utils/platform/saveFile';

/** `NAV-` + ISO country code + firm-wide sequence of at least four digits. */
const CLIENT_NUMBER_PATTERN = /^NAV-[A-Z]{2}-\d{4,}$/;

/**
 * The client number on a raw `user_profile:{id}:personal_info` value, or
 * undefined when there is none. Read from the raw profile, not the normalised
 * one: normalising moves flat fields under `personalInformation`.
 */
export function readClientNumber(rawProfile: unknown): string | undefined {
  if (!rawProfile || typeof rawProfile !== 'object') return undefined;
  const value = (rawProfile as Record<string, unknown>).clientNumber;
  return typeof value === 'string' && CLIENT_NUMBER_PATTERN.test(value) ? value : undefined;
}

function normalizeClientStatus(value: string | undefined): string | undefined {
  const normalized = value?.trim().toLowerCase();
  return normalized || undefined;
}

function isRejectedClient(client: Client): boolean {
  const statuses = [
    client.applicationStatus,
    client.accountStatus,
    client.profile?.applicationStatus as string | undefined,
  ];

  return statuses.some((status) => {
    const normalized = normalizeClientStatus(status);
    return normalized === 'declined' || normalized === 'rejected';
  });
}

// ── Financial KPI Calculations (§7.1 — pure utility functions) ───────────

/**
 * Debt-to-Income ratio.
 * DTI = (total monthly debt payments) ÷ (gross monthly income) × 100
 * Spec §9: healthy target < 36%.
 */
export function calcDTI(totalMonthlyDebt: number, grossMonthlyIncome: number): number | null {
  if (grossMonthlyIncome <= 0) return null;
  return (totalMonthlyDebt / grossMonthlyIncome) * 100;
}

/**
 * Derive KPI status for DTI.
 * < 36% = good, 36–50% = caution, > 50% = gap.
 */
export function deriveDTIStatus(dti: number | null): KPIStatus {
  if (dti === null) return 'no-data';
  if (dti < 36) return 'good';
  if (dti <= 50) return 'caution';
  return 'gap';
}

/** Kinds of asset that can be spent at short notice, by a word in their name. */
const LIQUID_ASSET_TYPES = new Set([
  'savings',
  'money_market',
  'cash',
  'bank',
  'deposit',
  'emergency',
  'money market',
  'savings account',
  'call deposit',
]);

/** Locked in until retirement, although the name may say "savings". */
const RETIREMENT_MONEY = /retire|pension|provident|preserv|annuit/;

/**
 * How many months of expenses the client's emergency money covers.
 *
 * Two places on the profile answer that: the cash and savings among the
 * assets, and the amount "currently set aside" under Planning. The larger one
 * counts and never their sum, because the same account often stands in both.
 * Null while the profile holds neither an asset nor an answer.
 */
export function calcEmergencyFundMonths(
  assets: ReadonlyArray<{ type?: string; customType?: string; value?: number }>,
  monthlyExpenses: number,
  setAside = 0,
): number | null {
  if (monthlyExpenses <= 0) return null;
  if (assets.length === 0 && setAside <= 0) return null;
  const liquidTotal = assets.reduce((sum, a) => {
    const kind = ((a.type === 'Other' ? a.customType : a.type) || '').toLowerCase();
    const isLiquid =
      !RETIREMENT_MONEY.test(kind) && [...LIQUID_ASSET_TYPES].some((kw) => kind.includes(kw));
    return sum + (isLiquid ? Number(a.value) || 0 : 0);
  }, 0);
  return Math.max(liquidTotal, setAside) / monthlyExpenses;
}

/**
 * Derive KPI status for emergency fund.
 * >= 6 months = good, 3–6 months = caution, < 3 months = gap.
 */
export function deriveEmergencyFundStatus(months: number | null): KPIStatus {
  if (months === null) return 'no-data';
  if (months >= 6) return 'good';
  if (months >= 3) return 'caution';
  return 'gap';
}

/**
 * Insurance coverage ratio (existing ÷ recommended × 100).
 * Returns null if no FNA recommendation exists.
 */
export function calcInsuranceCoverageRatio(
  existingCover: number,
  recommendedCover: number,
): number | null {
  if (recommendedCover <= 0) return null;
  return (existingCover / recommendedCover) * 100;
}

/**
 * Derive KPI status for insurance coverage.
 * >= 100% = good, 80–100% = caution, < 80% = gap.
 */
export function deriveInsuranceCoverageStatus(ratio: number | null): KPIStatus {
  if (ratio === null) return 'no-data';
  if (ratio >= 100) return 'good';
  if (ratio >= 80) return 'caution';
  return 'gap';
}

/**
 * Retirement progress ratio (projected ÷ required × 100).
 */
export function calcRetirementProgress(
  projectedCapital: number,
  requiredCapital: number,
): number | null {
  if (requiredCapital <= 0) return null;
  return (projectedCapital / requiredCapital) * 100;
}

/**
 * Derive KPI status for retirement progress.
 * >= 90% = good, 60–90% = caution, < 60% = gap.
 */
export function deriveRetirementProgressStatus(progress: number | null): KPIStatus {
  if (progress === null) return 'no-data';
  if (progress >= 90) return 'good';
  if (progress >= 60) return 'caution';
  return 'gap';
}

/**
 * Derive KPI status for savings rate.
 * >= 15% = good, 10–15% = caution, < 10% = gap.
 */
export function deriveSavingsRateStatus(rate: number): KPIStatus {
  if (rate <= 0) return 'no-data';
  if (rate >= 15) return 'good';
  if (rate >= 10) return 'caution';
  return 'gap';
}

/**
 * Derive KPI status for net worth.
 * Positive = good, zero = caution, negative = gap.
 */
export function deriveNetWorthStatus(netWorth: number, hasData: boolean): KPIStatus {
  if (!hasData) return 'no-data';
  if (netWorth > 0) return 'good';
  if (netWorth === 0) return 'caution';
  return 'gap';
}

export const calculateGrowthStats = (clientList: Client[]) => {
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  // Clients added this month
  const newThisMonth = clientList.filter((c) => new Date(c.createdAt) >= startOfMonth).length;

  // Total clients at start of this month
  const totalPrior = clientList.length - newThisMonth;

  // Percentage growth
  const growthRate = totalPrior > 0 ? (newThisMonth / totalPrior) * 100 : 100; // If started with 0, growth is 100% (or technically undefined, but 100 indicates "all new")

  return {
    total: clientList.length,
    growthRate: growthRate.toFixed(1),
    newCount: newThisMonth,
  };
};

/**
 * Derive display-level account status from the Client fields.
 * Priority: deleted (hard flag) > suspended (hard flag) > profile accountStatus > fallback.
 */
export function deriveAccountStatus(client: Client): 'active' | 'suspended' | 'closed' {
  if (client.deleted || client.accountStatus === 'closed') return 'closed';
  if (client.suspended || client.accountStatus === 'suspended') return 'suspended';
  return 'active';
}

/**
 * Count clients by derived account status.
 */
export function countByStatus(clients: Client[]) {
  let active = 0;
  let suspended = 0;
  let closed = 0;
  for (const c of clients) {
    const s = deriveAccountStatus(c);
    if (s === 'active') active++;
    else if (s === 'suspended') suspended++;
    else closed++;
  }
  return { active, suspended, closed };
}

/**
 * The owner's own client record, kept to try things out. Known by what it signs in
 * with: a relative's record can have the owner's mailbox as its address.
 */
export const isStaffTestProfile = ({ email, signInEmail }: Client): boolean =>
  (signInEmail || email)?.toLowerCase() === CONFIG.SUPER_ADMIN_EMAIL.toLowerCase();

export const filterClients = (clients: Client[], filters: ClientFilters): Client[] => {
  // 1. Filter out personnel (staff) accounts — defence-in-depth for server-side filter
  const baseClients = clients.filter((client) => {
    const profile = client.profile;
    const role = profile?.role;

    // Exclude personnel roles unless super admin personal-client testing is enabled
    if (role && (PERSONNEL_ROLES as readonly string[]).includes(role)) {
      const isSuperAdminPersonalClient =
        isStaffTestProfile(client) && profile?.personalClientEnabled === true;
      if (!isSuperAdminPersonalClient) {
        return false;
      }
    }

    if (isRejectedClient(client)) {
      return false;
    }

    return true;
  });

  // 2. Apply account status filter
  let statusFiltered = baseClients;
  if (filters.accountStatus && filters.accountStatus !== 'all') {
    statusFiltered = baseClients.filter((client) => {
      return deriveAccountStatus(client) === filters.accountStatus;
    });
  }

  // 3. Apply search filters
  return statusFiltered.filter((client) =>
    matchesTyped(filters.search ?? '', [
      client.firstName,
      client.lastName,
      client.email,
      client.signInEmail,
      client.idNumber,
      client.clientNumber,
    ]),
  );
};

export const generateClientCSV = (clients: Client[]) => {
  const header = [
    'Client number',
    'Name',
    'Email',
    'ID/Passport',
    'Date Joined',
    'Application Status',
    'Account Status',
  ];
  const rows = clients.map((client) => {
    const name = `${client.firstName} ${client.lastName}`;
    const email = client.email || '';
    const id = client.idNumber || '';
    const date = new Date(client.createdAt).toLocaleDateString('en-ZA');
    const appStatus = client.applicationStatus === 'approved' ? 'Active' : 'Application';
    const acctStatus = deriveAccountStatus(client);
    const acctLabel =
      acctStatus === 'active' ? 'Active' : acctStatus === 'suspended' ? 'Suspended' : 'Closed';

    return [client.clientNumber, name, email, id, date, appStatus, acctLabel];
  });

  const day = new Date().toISOString().split('T')[0];
  saveCsv(toCsv([header, ...rows]), `clients_export_${day}.csv`);
};
