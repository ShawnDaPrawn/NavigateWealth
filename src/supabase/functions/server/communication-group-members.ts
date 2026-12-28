/**
 * Who belongs to a client group.
 *
 * A group's rules are matched against the clients as they are now: when it is
 * saved, when the lists are refreshed, and once more when something is sent.
 */
import { filledRules, hasRules } from '../../../shared/communication/groupRules.ts';
import { sastIsoDate } from '../../../shared/esign/fieldText.ts';
import { ageFromDateOfBirth } from './book-insights-core.ts';
import type { Group } from './communication-types.ts';
import { APIError } from './error.middleware.ts';
import { type MatcherClient, recalculateGroupMembership } from './group-matcher.ts';
import { mgetBatched } from './kv-batch.ts';
import { createModuleLogger } from './stderr-logger.ts';

const log = createModuleLogger('group-members');

/**
 * Fetch all active clients and convert them to the matcher format.
 * This is used by both createGroup/updateGroup recalculation and the
 * bulk recalculateAllGroupMemberships.
 *
 * Throws when the policies cannot be read: taken for "nobody has a policy", that
 * would empty every group built on products and delete the provider groups.
 */
export async function fetchMatcherClients(withPolicies = true): Promise<MatcherClient[]> {
  const { ClientsService } = await import('./client-management-service.ts');
  const service = new ClientsService();
  const allClients = await service.getAllClients();

  // Exclude deleted/suspended — they should not be in communication groups (§12.3)
  const activeClients = allClients.filter((c) => !c.deleted && !c.suspended);

  log.info('Fetched matcher clients', {
    totalCount: allClients.length,
    activeCount: activeClients.length,
  });

  // Fetch policies to build product associations per client.
  // Policies are stored as arrays under `policies:client:{clientId}` (§5.4, integrations-types.ts).
  // The old code used `kv.getByPrefix('policy:')` which doesn't match `policies:client:*`.
  const clientIds = activeClients.map((c) => c.id);
  const policyResults = withPolicies
    ? await mgetBatched<unknown>(clientIds.map((id) => `policies:client:${id}`))
    : [];

  // Build a map: clientId -> [{ provider, type }]
  const clientProductsMap = new Map<string, Array<{ provider?: string; type?: string }>>();
  for (let i = 0; i < clientIds.length; i++) {
    const raw = policyResults[i];
    if (!raw) continue;

    // Defensive unwrapping: the KV entry may be a flat array, an object with
    // a .policies array, or an object with a .value array (see client-portal-service.ts §647).
    let policyArray: Array<Record<string, unknown>> = [];
    if (Array.isArray(raw)) {
      policyArray = raw as Array<Record<string, unknown>>;
    } else if (typeof raw === 'object' && raw !== null) {
      const obj = raw as Record<string, unknown>;
      if (Array.isArray(obj.policies)) policyArray = obj.policies as Array<Record<string, unknown>>;
      else if (Array.isArray(obj.value)) policyArray = obj.value as Array<Record<string, unknown>>;
    }

    if (policyArray.length === 0) continue;

    const products: Array<{ provider?: string; type?: string }> = [];
    for (const p of policyArray) {
      // Skip archived policies
      if (p.archived === true) continue;
      products.push({
        provider: (p.providerName || p.provider || p.insurerName) as string | undefined,
        type: (p.categoryId || p.type || p.productType) as string | undefined,
      });
    }

    if (products.length > 0) {
      clientProductsMap.set(clientIds[i], products);
    }
  }

  log.info('Built client products map', {
    clientsWithProducts: clientProductsMap.size,
    sampleProducts:
      clientProductsMap.size > 0
        ? Array.from(clientProductsMap.entries())
            .slice(0, 3)
            .map(([id, prods]) => ({
              clientId: id.slice(0, 8) + '…',
              products: prods.map((p) => `${p.provider || '?'}/${p.type || '?'}`),
            }))
        : [],
  });

  const today = new Date(sastIsoDate());
  return activeClients.map((c) => {
    const profile = (c.profile as Record<string, unknown>) || {};

    // Extract fields — try flat first, then nested (handles both profile shapes)
    const pi = (profile.personalInformation || {}) as Record<string, unknown>;
    const ei = (profile.employmentInformation || {}) as Record<string, unknown>;
    const fi = (profile.financialInformation || {}) as Record<string, unknown>;
    const ai = (profile.additionalInformation || {}) as Record<string, unknown>;

    const gender = (profile.gender || pi.gender) as string | undefined;
    const nationality = (profile.nationality || pi.nationality) as string | undefined;
    const maritalStatus = (profile.maritalStatus || pi.maritalStatus) as string | undefined;
    const dateOfBirth = (profile.dateOfBirth || pi.dateOfBirth) as string | undefined;
    const occupation = (profile.occupation || ei.occupation) as string | undefined;
    const employmentStatus = (profile.employmentStatus || ei.employmentStatus) as
      string | undefined;
    const grossIncome = (profile.grossIncome || pi.grossIncome) as number | undefined;
    const netIncome = (profile.netIncome || pi.netIncome) as number | undefined;
    const netWorth = (profile.netWorth || fi.netWorth) as number | undefined;
    const dependants = (profile.dependants || ai.dependants) as number | undefined;
    const retirementAge = (profile.retirementAge || ai.retirementAge) as number | undefined;

    return {
      id: c.id as string,
      // For showing who matched (group preview); the matcher ignores them.
      firstName: c.firstName,
      lastName: c.lastName,
      email: c.email,
      gender,
      country: nationality,
      maritalStatus,
      dateOfBirth,
      occupation,
      employmentStatus,
      income: grossIncome || netIncome,
      netWorth,
      dependants,
      retirementAge,
      age: ageFromDateOfBirth(dateOfBirth ?? '', today) ?? undefined,
      products: clientProductsMap.get(c.id as string) || [],
    };
  });
}

/**
 * These groups with the members their rules match today; nothing is saved.
 * Throws when the clients cannot be read. What was stored may be weeks old, and
 * a message must not go to the people who belonged to the group back then.
 */
export async function withCurrentMembers(groups: Group[]): Promise<Group[]> {
  if (!groups.some((group) => hasRules(group.filterConfig))) return groups;
  const withPolicies = groups.some((group) => filledRules(group.filterConfig).productFilters);
  try {
    const clients = await fetchMatcherClients(withPolicies);
    return recalculateGroupMembership(groups, clients) as unknown as Group[];
  } catch (error) {
    log.error('Group members could not be worked out', error);
    throw new APIError(
      'The clients could not be read, so it is not known who belongs to the group. Nothing was saved or sent. Please try again in a minute.',
      503,
      'GROUP_MEMBERS_UNKNOWN',
    );
  }
}
