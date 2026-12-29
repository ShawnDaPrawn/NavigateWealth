/**
 * Registers, obligations and file reviews.
 *
 * A register is either kept by hand (complaints, gifts, breaches…) or built
 * from finalised risk reports (client due diligence, politically exposed
 * persons, staff screening). The built ones are never stored: they are read
 * off the reports each time, so they cannot drift from their source.
 */

import {
  addBusinessDays,
  DEFAULT_OBLIGATIONS,
  FIC_DEADLINE_DAYS,
  registerById,
  validateEntry,
  type FileReview,
  type Obligation,
  type RegisterDefinition,
  type RegisterEntry,
} from '../../../shared/compliance/registers.ts';
import {
  beneficialOwners,
  identityAccounted,
  type ComplianceEntity,
} from '../../../shared/compliance/entities.ts';
import {
  entityCheckOf,
  pepConfirmed,
  pepListChecked,
  sanctionsChecked,
  type RiskReport,
} from '../../../shared/compliance/riskReport.ts';
import { RISK_BAND_LABELS, type SubjectKind } from '../../../shared/compliance/rmcp.ts';
import { saDate, saToday } from '../../../shared/compliance/calendar.ts';
import { formatDay } from '../../../shared/formatting/format.ts';
import { APIError, NotFoundError } from './error.middleware.ts';
import { getMeta, type Actor } from './compliance-config-service.ts';
import { listReports } from './compliance-reports-service.ts';
import {
  complianceEntities,
  complianceSetup,
  fileReviews,
  obligations,
  registerEntries,
  screeningAlerts,
  storeFileReview,
} from './repositories/compliance-repository.ts';

const now = () => new Date().toISOString();

export function requireRegister(id: string): RegisterDefinition {
  const definition = registerById(id);
  if (!definition) throw new NotFoundError('Register not found');
  return definition;
}

const KIND_WORDS: Record<SubjectKind, string> = {
  individual: 'Individual',
  staff: 'Staff member',
  company: 'Company',
  trust: 'Trust',
};

/**
 * The beneficial ownership register: one row per beneficial owner of every
 * company and trust, read off the entity records as they stand. An entity with
 * nobody identified still gets a row, so the gap is on the register.
 */
export function beneficialOwnershipRows(
  definition: RegisterDefinition,
  entities: readonly ComplianceEntity[],
): RegisterEntry[] {
  const rows: RegisterEntry[] = [];
  for (const entity of [...entities].sort((a, b) => a.name.localeCompare(b.name))) {
    const ownership = beneficialOwners(entity);
    const base = (id: string, values: Record<string, string>): RegisterEntry => ({
      id,
      registerId: definition.id,
      values: {
        entity: entity.name,
        kind: KIND_WORDS[entity.kind],
        registration: entity.registrationNumber,
        relationship: entity.status === 'ended' ? 'Ended' : 'Active',
        ...values,
      },
      createdBy: '',
      createdByName: entity.updatedBy,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    });
    if (!ownership.owners.length) {
      rows.push(
        base(entity.id, {
          owner: 'None identified',
          basis: '',
          percentage: '',
          identity: '',
          identified: '',
        }),
      );
      continue;
    }
    for (const owner of ownership.owners) {
      const p = owner.person;
      rows.push(
        base(`${entity.id}~${p.id}`, {
          owner: p.fullName,
          basis: owner.basis,
          percentage: owner.percentage === null ? '' : `${owner.percentage}%`,
          identity: p.verified
            ? `Verified: ${p.documentSeen}, ${formatDay(p.verifiedOn)}`
            : identityAccounted(p)
              ? `Not verified: ${p.notVerifiedReason}`
              : 'Not verified',
          identified: saDate(p.addedAt),
        }),
      );
    }
  }
  return rows;
}

/**
 * Who has a confirmed sanctions match, and where it was confirmed: on a report
 * that was stopped, or on a possible match found when everyone was screened
 * again. Their last finalised report still holds its clean result.
 */
async function sanctionsMatches(reports: RiskReport[]): Promise<Map<string, string>> {
  const alerts = await screeningAlerts.listAll('compliance registers: confirmed sanctions matches');
  return new Map([
    ...alerts
      .filter((a) => a?.status === 'confirmed' && a.listType === 'sanctions')
      .map((a) => [a.subjectId, 'Match confirmed on screening'] as const),
    ...reports
      .filter((r) => r.status === 'stopped')
      .map((r) => [r.subjectId, `Match confirmed: ${r.number}`] as const),
  ]);
}

function derived(
  definition: RegisterDefinition,
  reports: RiskReport[],
  matches: Map<string, string>,
): RegisterEntry[] {
  const latest = new Map<string, RiskReport>();
  for (const r of reports) {
    if (r.status !== 'finalised' || !r.band) continue;
    if (!latest.has(r.subjectId)) latest.set(r.subjectId, r);
  }
  const rows = [...latest.values()];
  const base = (r: RiskReport, values: Record<string, string>): RegisterEntry => ({
    id: r.id,
    registerId: definition.id,
    values,
    createdBy: r.createdBy,
    createdByName: r.finalisedBy,
    createdAt: r.finalisedAt,
    updatedAt: r.updatedAt,
  });
  const sanctions = (r: RiskReport) =>
    matches.get(r.subjectId) ?? (sanctionsChecked(r) ? 'No match' : 'Not screened');
  if (definition.id === 'due-diligence') {
    return rows
      .filter((r) => r.subjectKind !== 'staff')
      .map((r) =>
        base(r, {
          client: r.subjectName,
          kind: KIND_WORDS[r.subjectKind],
          score: String(r.score ?? ''),
          rating: RISK_BAND_LABELS[r.band!],
          // A company or trust has its registration details confirmed instead.
          identity: r.identity.verifiedAt
            ? `${r.identity.documentSeen}, ${formatDay(saDate(r.identity.verifiedAt))}`
            : entityCheckOf(r).confirmed
              ? `${entityCheckOf(r).documentType}, ${formatDay(saDate(entityCheckOf(r).confirmedAt))}`
              : '',
          pep: pepConfirmed(r)
            ? `Politically exposed${r.pepCategory ? `: ${r.pepCategory}` : ''}`
            : pepListChecked(r)
              ? 'Not exposed; no match on the uploaded lists'
              : 'Not exposed by the risk questions; no list uploaded',
          sanctions: sanctions(r),
          report: r.number,
          nextReview: r.nextReviewOn,
        }),
      );
  }
  if (definition.id === 'pep') {
    return rows
      .filter((r) => pepConfirmed(r))
      .map((r) => {
        // Exposed by a confirmed list match, by the adviser's answer, or both.
        const hit = r.screening?.hits.find(
          (h) => h.listType === 'pep' && h.decision === 'confirmed',
        );
        return base(r, {
          client: r.subjectName,
          kind: KIND_WORDS[r.subjectKind],
          position:
            [r.pepCategory, hit ? hit.details || hit.entryName : ''].filter(Boolean).join(' · ') ||
            'Politically exposed',
          approvedBy: r.approvedBy,
          report: r.number,
          since: saDate(r.approvedAt || r.finalisedAt),
          nextReview: r.nextReviewOn,
        });
      });
  }
  return rows
    .filter((r) => r.subjectKind === 'staff')
    .map((r) =>
      base(r, {
        person: r.subjectName,
        score: String(r.score ?? ''),
        rating: RISK_BAND_LABELS[r.band!],
        sanctions: sanctions(r),
        report: r.number,
        screened: saDate(r.finalisedAt),
        nextReview: r.nextReviewOn,
      }),
    );
}

export async function listEntries(registerId: string): Promise<RegisterEntry[]> {
  const definition = requireRegister(registerId);
  if (definition.source === 'reports') {
    const reports = await listReports();
    return derived(definition, reports, await sanctionsMatches(reports));
  }
  if (definition.source === 'entities') {
    return beneficialOwnershipRows(
      definition,
      (await complianceEntities.listAll('the beneficial ownership register')).filter(Boolean),
    );
  }
  const rows = await registerEntries.listWithKeys(
    `compliance register ${registerId}`,
    `${registerId}:`,
  );
  return rows
    .map((r) => r.value)
    .sort((a, b) => {
      const first = definition.columns.find((c) => c.type === 'date')?.key;
      const [da, db] = [first ? a.values[first] : '', first ? b.values[first] : ''];
      return (db ?? '').localeCompare(da ?? '') || b.createdAt.localeCompare(a.createdAt);
    });
}

function clean(
  definition: RegisterDefinition,
  values: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const column of definition.columns) {
    out[column.key] = String(values[column.key] ?? '')
      .trim()
      .slice(0, 4000);
  }
  return out;
}

function assertManual(definition: RegisterDefinition): void {
  if (definition.source !== 'manual') {
    throw new APIError(
      'This register is built from risk reports and cannot be edited by hand.',
      400,
      'REGISTER_DERIVED',
    );
  }
}

export async function addEntry(
  registerId: string,
  values: Record<string, string>,
  actor: Actor,
): Promise<RegisterEntry> {
  const entry = await prepareEntry(registerId, values, actor);
  await registerEntries.put(`${registerId}:${entry.id}`, entry);
  return entry;
}

async function prepareEntry(
  registerId: string,
  values: Record<string, string>,
  actor: Actor,
): Promise<RegisterEntry> {
  const definition = requireRegister(registerId);
  assertManual(definition);
  const cleaned = clean(definition, values);
  const missing = validateEntry(definition, cleaned);
  if (missing.length)
    throw new APIError(`Fill in: ${missing.join(', ')}.`, 400, 'ENTRY_INCOMPLETE');
  if (registerId === 'complaints' && !cleaned.reference) {
    // One past the highest in use. Counting the entries repeats a reference once one is deleted.
    const prefix = `CP-${(cleaned.received || saToday()).slice(0, 4)}-`;
    const used = (await listEntries(registerId))
      .map((e) => e.values.reference ?? '')
      .filter((ref) => ref.startsWith(prefix))
      .map((ref) => Number(ref.slice(prefix.length)) || 0);
    cleaned.reference = prefix + String(Math.max(0, ...used) + 1).padStart(3, '0');
  }
  if (registerId === 'fic-reports' && !cleaned.deadline && cleaned.found) {
    cleaned.deadline = addBusinessDays(cleaned.found, FIC_DEADLINE_DAYS[cleaned.type] ?? 15);
  }
  const at = now();
  return {
    id: crypto.randomUUID(),
    registerId,
    values: cleaned,
    createdBy: actor.id,
    createdByName: actor.name,
    createdAt: at,
    updatedAt: at,
  };
}

export async function updateEntry(
  registerId: string,
  entryId: string,
  values: Record<string, string>,
): Promise<RegisterEntry> {
  const definition = requireRegister(registerId);
  assertManual(definition);
  const existing = await registerEntries.get(`${registerId}:${entryId}`);
  if (!existing) throw new NotFoundError('Entry not found');
  const cleaned = clean(definition, { ...existing.values, ...values });
  const missing = validateEntry(definition, cleaned);
  if (missing.length)
    throw new APIError(`Fill in: ${missing.join(', ')}.`, 400, 'ENTRY_INCOMPLETE');
  const next = { ...existing, values: cleaned, updatedAt: now() };
  await registerEntries.put(`${registerId}:${entryId}`, next);
  return next;
}

export async function removeEntry(registerId: string, entryId: string): Promise<RegisterEntry> {
  assertManual(requireRegister(registerId));
  const existing = await registerEntries.get(`${registerId}:${entryId}`);
  if (!existing) throw new NotFoundError('Entry not found');
  await registerEntries.remove(`${registerId}:${entryId}`);
  return existing;
}

// ---------------------------------------------------------------------------
// Obligations
// ---------------------------------------------------------------------------

export async function listObligations(): Promise<Obligation[]> {
  const [meta, done] = await Promise.all([getMeta(), complianceSetup.get('obligations')]);
  if (!meta.obligationsSeeded && !done) {
    // Fixed ids, so two first requests arriving together write the same rows
    // rather than two copies of the starting list.
    await obligations.putMany(
      DEFAULT_OBLIGATIONS.map((o, i) => {
        const id = `default-${i + 1}`;
        return [id, { ...o, id, lastDone: '', evidence: '' }] as const;
      }),
    );
    await complianceSetup.put('obligations', { doneAt: new Date().toISOString() });
  }
  const rows = await obligations.listAll('compliance obligations: a few dozen rows');
  return rows.sort(
    (a, b) => a.regulator.localeCompare(b.regulator) || a.name.localeCompare(b.name),
  );
}

export async function saveObligation(
  input: Omit<Obligation, 'id'> & { id?: string },
): Promise<Obligation> {
  const id = input.id || crypto.randomUUID();
  if (input.id && !(await obligations.get(id))) throw new NotFoundError('Obligation not found');
  const next: Obligation = { ...input, id };
  await obligations.put(id, next);
  return next;
}

export async function removeObligation(id: string): Promise<void> {
  if (!(await obligations.get(id))) throw new NotFoundError('Obligation not found');
  await obligations.remove(id);
}

// ---------------------------------------------------------------------------
// File reviews
// ---------------------------------------------------------------------------

export async function listFileReviews(): Promise<FileReview[]> {
  const rows = await fileReviews.listAll('compliance file reviews');
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function addFileReview(
  input: Pick<FileReview, 'adviser' | 'period' | 'checks' | 'files'>,
  actor: Actor,
): Promise<FileReview> {
  const review: FileReview = {
    ...input,
    id: crypto.randomUUID(),
    createdBy: actor.name,
    createdAt: now(),
  };
  const findings = review.files.reduce((n, f) => n + f.failed.length, 0);
  const withFindings = review.files.filter((f) => f.failed.length).length;
  if (!findings) {
    await fileReviews.put(review.id, review);
    return review;
  }
  await storeFileReview(
    review,
    await prepareEntry(
      'breaches',
      {
        found: saDate(review.createdAt),
        rule: 'File review',
        what: `${findings} ${findings === 1 ? 'finding' : 'findings'} in ${review.adviser}’s files for ${review.period}`,
        impact: `${withFindings} client ${withFindings === 1 ? 'file' : 'files'}`,
        fix: 'Adviser to fix and confirm',
        reported: 'Not required',
        status: 'Fix in progress',
      },
      actor,
    ),
  );
  return review;
}
