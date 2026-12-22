import {
  Group,
  CachedRecipient,
  CommunicationClient,
  SupabaseAdminClient,
  RecipientSelection,
} from './communication-types.ts';
import * as kv from './kv_store.tsx';
import * as repo from './communication-repo.ts';
import { logger } from './stderr-logger.ts';
import { listAllAuthUsers } from './auth-admin-list-users.ts';
import { resolveClientFirstName, resolveClientLastName } from './client-display-name.ts';
import { getCampaignGroups, type CampaignGroupRef } from './communication-group-selection.ts';

// --- Client Resolution ---

/**
 * Fetch all valid clients from Supabase Auth and KV Profiles
 *
 * Excludes soft-deleted and suspended clients so they never receive
 * communications (email, SMS, WhatsApp) or appear in group membership.
 * Uses a two-layer guard:
 *   1. profile.accountStatus ('closed'/'suspended') — fast, set by deleteClient/suspendClient
 *   2. security entry (deleted/suspended flags) — belt-and-suspenders for legacy records
 */
export async function getAllClients(supabase: SupabaseAdminClient): Promise<CommunicationClient[]> {
  // PAGINATE. A bare listUsers() returns only the first page (~50 users), so
  // every client past it was silently invisible to group membership and to the
  // birthday digest -- no error, just a short list. listAllAuthUsers loops
  // pages at 1,000 each and throws on error. Caught in review of #232.
  let users: Array<{
    id: string;
    email: string;
    phone?: string;
    user_metadata?: Record<string, unknown>;
  }>;
  try {
    users = (await listAllAuthUsers(supabase)) as typeof users;
  } catch (error) {
    logger.error('Error fetching users', error as Error);
    throw error;
  }

  // Fetch profiles, policies, AND security entries in parallel
  const profileKeys = users.map((u) => `user_profile:${u.id}:personal_info`);
  const policyKeys = users.map((u) => `policies:client:${u.id}`);
  const securityKeys = users.map((u) => `security:${u.id}`);

  let profiles: Record<string, unknown>[];
  let allPoliciesArrays: unknown[];
  let securityEntries: Record<string, unknown>[];

  try {
    const [profilesResult, policiesResult, securityResult] = await Promise.all([
      kv.mget(profileKeys),
      kv.mget(policyKeys),
      kv.mget(securityKeys),
    ]);
    profiles = profilesResult as Record<string, unknown>[];
    allPoliciesArrays = policiesResult as unknown[];
    securityEntries = securityResult as Record<string, unknown>[];
  } catch (e) {
    // DO NOT substitute empty arrays here. That used to be the behaviour, and it
    // turned a KV outage into a confident wrong answer: every client came back
    // with an empty profile, so group membership resolved to nobody and the
    // birthday digest reported a quiet day. There is no caller for which
    // "pretend every client has no data" is the right result -- failing loudly
    // is. Callers surface this as a 5xx. Caught in review of #232.
    logger.error('Error fetching profiles, policies, or security entries', e as Error);
    throw e;
  }

  // Create Lookup Maps (because mget order is not guaranteed)
  const profileMap = new Map<string, Record<string, unknown>>();
  profiles.forEach((p) => {
    if (p && (p as Record<string, unknown>).userId)
      profileMap.set((p as Record<string, unknown>).userId as string, p as Record<string, unknown>);
  });

  const policiesMap = new Map<string, Array<Record<string, unknown>>>();
  allPoliciesArrays.forEach((pArray) => {
    if (Array.isArray(pArray) && pArray.length > 0) {
      const clientId = (pArray[0] as Record<string, unknown>).clientId as string;
      if (clientId) policiesMap.set(clientId, pArray as Array<Record<string, unknown>>);
    }
  });

  // Build security lookup — entries may have a userId field or be indexed by key position
  const securityMap = new Map<string, Record<string, unknown>>();
  securityEntries.forEach((sec) => {
    if (sec && typeof sec === 'object') {
      // Try userId field first; fall back to nothing (we'll match by user array index below)
      if (sec.userId) securityMap.set(sec.userId as string, sec);
    }
  });

  let excludedCount = 0;

  const validClients = users
    .map((u, i: number) => {
      const profile = profileMap.get(u.id) || ({} as Record<string, unknown>);
      const personalInfo = (profile.personalInformation || {}) as Record<string, unknown>;

      // ── Guard 1: Profile-level accountStatus ──────────────────────────
      const accountStatus = profile.accountStatus;
      if (accountStatus === 'closed' || accountStatus === 'suspended') {
        excludedCount++;
        return null;
      }

      // ── Guard 2: Security entry flags ─────────────────────────────────
      const security =
        securityMap.get(u.id) || securityEntries[i] || ({} as Record<string, unknown>);
      if (security.deleted === true || security.suspended === true) {
        excludedCount++;
        return null;
      }

      // Process policies for this user
      const userPolicies = policiesMap.get(u.id) || [];
      const policyProducts = Array.isArray(userPolicies)
        ? userPolicies.map((p) => ({
            provider: p.providerName as string | undefined,
            type: p.categoryId as string | undefined,
          }))
        : [];

      // Merge legacy/profile products with dynamic policy products
      const finalProducts =
        policyProducts.length > 0
          ? policyProducts
          : ((personalInfo.products || []) as Array<{ provider?: string; type?: string }>);

      return {
        id: u.id,
        email: u.email,
        // Resolved through the shared helper rather than read from one shape.
        // This used to look only at `personalInformation`, which the profile
        // editor no longer writes, and then fall back to `user_metadata` — a
        // snapshot taken at signup and never corrected. So every client whose
        // profile carries a FLAT name (all self-service ones, and any row the
        // editor has saved) was mailed under whatever they were called on the
        // day they registered. It reached a client: a birthday greeting and the
        // advisor's digest both addressed a renamed client by his old name.
        firstName: resolveClientFirstName(profile, u.user_metadata, 'Client'),
        lastName: resolveClientLastName(profile, u.user_metadata),
        phone: (personalInfo.cellphoneNumber as string) || u.phone || '',
        dateOfBirth: personalInfo.dateOfBirth as string | undefined,
        netWorth: (personalInfo.netWorth as number) || 0,
        products: finalProducts,
        status: (personalInfo.status as string) || (u.user_metadata?.status as string) || 'Active',
        category:
          (personalInfo.category as string) || (u.user_metadata?.category as string) || 'Standard',
        maritalStatus:
          (personalInfo.maritalStatus as string) || (u.user_metadata?.maritalStatus as string),
        employmentStatus:
          (personalInfo.employmentStatus as string) ||
          (u.user_metadata?.employmentStatus as string),
        hasEmailOptIn: true,
        hasWhatsAppOptIn: true,
        metadata: u.user_metadata || {},
        profile: profile,
      } as CommunicationClient;
    })
    .filter((c): c is CommunicationClient => c !== null);

  if (excludedCount > 0) {
    logger.info(
      `Excluded ${excludedCount} deleted/suspended clients from communication recipient pool`,
    );
  }

  return validClients;
}

// --- Group Logic ---

/**
 * Resolve Group Membership (Dynamic + Manual)
 */
export async function resolveGroupMembership(
  group: Group,
  allClients: CommunicationClient[],
): Promise<CommunicationClient[]> {
  const manualMemberIds = new Set(group.clientIds || []);
  const dynamicMemberIds = new Set<string>();

  // If there is a filter config, apply it
  if (group.filterConfig) {
    const {
      productFilters,
      netWorthFilters,
      ageFilters,
      maritalStatusFilters,
      employmentStatusFilters,
    } = group.filterConfig;

    for (const client of allClients) {
      let matches = true;

      // 1. Product Filters
      if (productFilters && productFilters.length > 0) {
        const clientProducts = client.products || [];
        // Case-insensitive comparison to stay consistent with group-matcher.ts
        // (otherwise scheduled sends could drop clients whose provider/type
        // differs only by case from the stored filter).
        const hasMatch = productFilters.some((filter) => {
          const filterProvider = filter.provider?.toLowerCase();
          const filterType = filter.type?.toLowerCase();
          return clientProducts.some((cp) => {
            const providerMatch =
              !filterProvider || (cp.provider || '').toLowerCase() === filterProvider;
            const typeMatch = !filterType || (cp.type || '').toLowerCase() === filterType;
            return providerMatch && typeMatch;
          });
        });
        if (!hasMatch) matches = false;
      }

      // 2. Net Worth Filters
      if (matches && netWorthFilters && netWorthFilters.length > 0) {
        const clientNetWorth = client.netWorth || 0;
        const inBand = netWorthFilters.some((band) => {
          const min = band.min ?? -Infinity;
          const max = band.max ?? Infinity;
          return clientNetWorth >= min && clientNetWorth < max;
        });
        if (!inBand) matches = false;
      }

      // 3. Age Filters
      if (matches && ageFilters && ageFilters.length > 0) {
        if (!client.dateOfBirth) {
          matches = false;
        } else {
          const dob = new Date(client.dateOfBirth);
          const ageDifMs = Date.now() - dob.getTime();
          const ageDate = new Date(ageDifMs);
          const age = Math.abs(ageDate.getUTCFullYear() - 1970);

          const inRange = ageFilters.some((range) => {
            const min = range.min ?? 0;
            const max = range.max ?? 150;
            return age >= min && age <= max;
          });

          if (!inRange) matches = false;
        }
      }

      // 4. Marital Status Filters
      if (matches && maritalStatusFilters && maritalStatusFilters.length > 0) {
        const status = client.maritalStatus || 'unknown';
        if (!maritalStatusFilters.includes(status)) {
          matches = false;
        }
      }

      // 5. Employment Status Filters
      if (matches && employmentStatusFilters && employmentStatusFilters.length > 0) {
        const status = client.employmentStatus || 'unknown';
        if (!employmentStatusFilters.includes(status)) {
          matches = false;
        }
      }

      if (matches) {
        dynamicMemberIds.add(client.id);
      }
    }
  }

  // Combine Manual + Dynamic
  const finalIds = new Set([...manualMemberIds, ...dynamicMemberIds]);

  return allClients.filter((c) => finalIds.has(c.id));
}

// --- Campaign Logic ---

export function resolveMergeFields(
  template: string,
  client: CommunicationClient | CachedRecipient,
): string {
  if (!template) return '';
  let result = template;
  result = result.replace(/{{first_name}}/g, client.firstName || '');
  result = result.replace(/{{surname}}/g, client.lastName || '');
  result = result.replace(
    /{{full_name}}/g,
    `${client.firstName || ''} ${client.lastName || ''}`.trim(),
  );
  result = result.replace(/{{email}}/g, client.email || '');
  result = result.replace(/{{phone}}/g, client.phone || '');
  return result;
}

async function resolveGroupRecipients(
  groupSelection: CampaignGroupRef,
  supabase: SupabaseAdminClient,
): Promise<CommunicationClient[]> {
  // The "All Clients" system group is literally everyone.
  if (groupSelection.id === 'sys_all') {
    return await getAllClients(supabase);
  }

  // Every other group — custom AND auto/system groups such as the provider
  // groups (sys_provider_*) and the newsletter group — resolves through its
  // stored membership / filter rules. This is critical: previously all
  // non-sys_all *system* groups fell through to "return allClients", so a
  // scheduled provider-group campaign would have emailed every client.

  // 1. Try cache first
  const cachedMembers = await repo.getGroupMembersCache(groupSelection.id);
  if (cachedMembers && Array.isArray(cachedMembers) && cachedMembers.length > 0) {
    logger.info(`Using cached members for group ${groupSelection.id}`, {
      count: cachedMembers.length,
    });
    return cachedMembers as unknown as CommunicationClient[];
  }

  // 2. Fallback to fresh calculation from the stored group
  logger.info(`Cache miss for group ${groupSelection.id}. Recalculating...`);
  const storedGroup = await repo.getGroup(groupSelection.id);
  const group = storedGroup || groupSelection;

  const allClients = await getAllClients(supabase);
  const members = await resolveGroupMembership(group as unknown as Group, allClients);

  // Update cache for next time
  const cached: CachedRecipient[] = members.map((m) => ({
    id: m.id,
    email: m.email,
    firstName: m.firstName,
    lastName: m.lastName,
    phone: m.phone,
  }));
  await repo.setGroupMembersCache(group.id, cached);

  return members;
}

export async function resolveRecipients(
  selection: RecipientSelection,
  supabase: SupabaseAdminClient,
): Promise<CommunicationClient[]> {
  if (selection.recipientType === 'single') {
    const selectedId = selection.selectedRecipients[0]?.id;
    const allClients = await getAllClients(supabase);
    return allClients.filter((c) => c.id === selectedId);
  }

  if (selection.recipientType === 'multiple') {
    const selectedIds = selection.selectedRecipients.map((r) => r.id);
    const allClients = await getAllClients(supabase);
    return allClients.filter((c) => selectedIds.includes(c.id));
  }

  if (selection.recipientType === 'group') {
    const groups = getCampaignGroups(selection);
    if (groups.length === 0) return [];
    if (groups.length === 1) return await resolveGroupRecipients(groups[0], supabase);

    // Several groups: union, de-duplicated by client id so a client in two of
    // the selected groups receives the message once.
    const byId = new Map<string, CommunicationClient>();
    for (const group of groups) {
      for (const member of await resolveGroupRecipients(group, supabase)) {
        if (!byId.has(member.id)) byId.set(member.id, member);
      }
    }
    return [...byId.values()];
  }

  return [];
}
