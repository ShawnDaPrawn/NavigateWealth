/**
 * Reads what a policy summary is built from, for one client, from the
 * records the rest of the platform keeps: the client's profile, their
 * adviser, their policies, each product's structure and the published Risk
 * Planning needs analysis. Nothing is taken from the browser.
 *
 * @module reports/policy-summary-data
 */
import {
  clientPolicies,
  clientProfiles,
  profileId,
} from '../server/repositories/integration-book-repository.ts';
import { personnelProfiles } from '../server/repositories/client-adviser-repository.ts';
import { productSchemas } from '../server/repositories/vasco-record-repository.ts';
import { readNeedsAnalyses } from '../server/repositories/needs-analysis-repository.ts';
import { resolveClientAdviserUserId } from '../server/fna-intake-adviser-resolver.ts';
import { resolveClientFullName } from '../server/client-display-name.ts';
import { resolveContactEmail } from '../server/client-email-identity.ts';
import { DEFAULT_SCHEMAS } from '../server/default-schemas.ts';
import { goalLinksFrom, readWills } from './policy-summary-sources.ts';
import type {
  PolicySummaryInput,
  SummaryField,
  SummaryNeed,
  SummaryPolicy,
} from './policy-summary-model.ts';

/** Older registers were stored wrapped; the summary reads the list inside. */
function policyList(stored: unknown): SummaryPolicy[] {
  if (Array.isArray(stored)) return stored as SummaryPolicy[];
  if (stored && typeof stored === 'object') {
    const inner =
      (stored as { policies?: unknown; value?: unknown }).policies ??
      (stored as { value?: unknown }).value;
    if (Array.isArray(inner)) return inner as SummaryPolicy[];
  }
  return [];
}

function needsFrom(published: Record<string, unknown> | null): PolicySummaryInput['riskNeeds'] {
  if (!published || !Array.isArray(published.finalNeeds)) return null;
  const needs: SummaryNeed[] = (published.finalNeeds as Array<Record<string, unknown>>)
    .filter((need) => typeof need?.riskType === 'string')
    .map((need) => ({ riskType: need.riskType as string, grossNeed: Number(need.grossNeed) || 0 }));
  const publishedAt =
    typeof published.publishedAt === 'string'
      ? published.publishedAt
      : typeof published.updatedAt === 'string'
        ? published.updatedAt
        : '';
  return { publishedAt, needs };
}

async function adviserName(clientId: string): Promise<string> {
  const adviserId = await resolveClientAdviserUserId(clientId);
  if (!adviserId) return '';
  const adviser = await personnelProfiles.get(adviserId);
  return [adviser?.firstName, adviser?.lastName]
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean)
    .join(' ');
}

/** Null when there is no such client. */
export async function readPolicySummaryInput(
  clientId: string,
  asAt: string,
): Promise<PolicySummaryInput | null> {
  const profile = await clientProfiles.get(profileId(clientId));
  if (!profile) return null;

  const [stored, adviser, analyses, wills] = await Promise.all([
    clientPolicies.get(clientId),
    adviserName(clientId),
    readNeedsAnalyses(clientId),
    readWills(clientId),
  ]);
  const policies = policyList(stored);

  const categories = [...new Set(policies.map((policy) => policy.categoryId))];
  const schemas = await productSchemas.getMany(categories);
  const fieldsByCategory: Record<string, SummaryField[]> = {};
  categories.forEach((categoryId, index) => {
    const schema = schemas[index] ?? (DEFAULT_SCHEMAS[categoryId] as (typeof schemas)[number]);
    fieldsByCategory[categoryId] = (schema?.fields ?? []) as SummaryField[];
  });

  const nested = (profile.personalInformation ?? {}) as Record<string, unknown>;
  const authEmail =
    (typeof profile.email === 'string' && profile.email) ||
    (typeof nested.email === 'string' && nested.email) ||
    '';

  return {
    client: {
      name: resolveClientFullName(profile, null, 'Client'),
      clientNumber: typeof profile.clientNumber === 'string' ? profile.clientNumber : '',
      email: resolveContactEmail(authEmail, profile),
      adviserName: adviser,
    },
    policies,
    fieldsByCategory,
    riskNeeds: needsFrom(analyses.risk.published),
    goalLinks: goalLinksFrom(analyses.investment.published as Record<string, unknown> | null),
    wills,
    asAt,
  };
}
