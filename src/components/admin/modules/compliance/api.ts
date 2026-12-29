/**
 * Compliance REST calls, typed from the shared contract
 * (`src/shared/compliance`). Nothing here is cached by the browser: every
 * answer is a compliance record that may have just changed.
 */
import { APIError, api } from '../../../../utils/api/client';
import { uploadListInParts } from './uploadListFile';
import type {
  BeneficialOwnership,
  ComplianceEntity,
  ComplianceOverview,
  EntityCheck,
  EntityDetails,
  EvidenceDocument,
  FileReview,
  HitDecision,
  IdentityCheck,
  ListType,
  NightlyHeartbeat,
  Obligation,
  RegisterEntry,
  RelatedPerson,
  RelationshipDetails,
  RequirementState,
  RescreenRun,
  RiskBand,
  RiskReport,
  RmcpAnswers,
  RmcpConfig,
  RmcpVersionSummary,
  ScreeningAlert,
  ScreeningEntry,
  ScreeningHistory,
  StoredList,
  SubjectKind,
  SubjectRecord,
} from '../../../../shared/compliance';

const base = '/compliance';
const records = '/compliance/records';
const entities = '/compliance/entities';
const opts = { retryTransientFailures: false, cache: 'no-store' } as const;

export interface RmcpState {
  /** Null until the firm approves its first version. */
  live: RmcpConfig | null;
  draft: RmcpConfig | null;
  versions: RmcpVersionSummary[];
}

export interface NewReport {
  subjectId: string;
  subjectKind: SubjectKind;
  subjectName: string;
  reason: string;
  answers?: RmcpAnswers;
  prefilled?: string[];
  /** An earlier report on this person. The server carries over the answers that still read the same. */
  carryFrom?: string;
  identity?: Partial<IdentityCheck>;
}

export interface ReportPatch {
  step?: number;
  answers?: RmcpAnswers;
  identity?: Partial<IdentityCheck>;
  manualBand?: '' | RiskBand;
  note?: string;
  relationship?: Partial<RelationshipDetails>;
  /** Company and trust reports: the details confirmed against the registration document. */
  entity?: Partial<Pick<EntityCheck, 'confirmed' | 'documentType' | 'documentSeenOn' | 'notes'>>;
}

/** A person behind a company or trust, as a form sends it. The server stamps the rest. */
export type RelatedPersonInput = Omit<RelatedPerson, 'id' | 'addedAt' | 'verifiedBy'> & {
  verifiedBy?: string;
};

export interface ScreenWho {
  name: string;
  aliases?: string[];
  dob?: string;
  idNumber?: string;
}

export type MediaAction =
  | { action: 'run'; subject: { name: string; city?: string; occupation?: string } }
  | { action: 'skip'; reason: string }
  | { action: 'manual'; reason: string; outcome: 'clear' | 'relevant' }
  | { action: 'reset' };

export interface SubjectPatch {
  kind: SubjectKind;
  purpose?: string;
  expectedPayments?: string;
  expectedValue?: string;
  closeMonitoring?: boolean;
  requirement?: { id: string; state: RequirementState };
  ended?: { reason: string };
}

export interface ListUpload {
  list: StoredList;
  /** What the file was read as, e.g. "UN consolidated list (XML)". */
  format: string;
  skipped: number;
  added: number;
  removed: number;
}

export type ObligationInput = Omit<Obligation, 'id'> & { id?: string };
export type FileReviewInput = Pick<FileReview, 'adviser' | 'period' | 'checks' | 'files'>;
export type ConcernType = 'Suspicious transaction' | 'Cash over R49 999.99' | 'Terrorist property';

const report = async (call: Promise<{ report: RiskReport }>) => (await call).report;
const evidencePath = (subjectId: string, requirementId: string) =>
  base +
  '/subjects/' +
  encodeURIComponent(subjectId) +
  '/requirements/' +
  encodeURIComponent(requirementId) +
  '/documents';

export const complianceApi = {
  overview: () => api.get<ComplianceOverview>(records + '/overview', opts),

  // RMCP configuration
  rmcp: () => api.get<RmcpState>(base + '/rmcp', opts),
  saveDraft: async (config: RmcpConfig) =>
    (await api.put<{ draft: RmcpConfig }>(base + '/rmcp/draft', config, opts)).draft,
  discardDraft: () => api.delete<{ ok: true }>(base + '/rmcp/draft', opts),
  approveDraft: async (summary: string) =>
    (await api.post<{ live: RmcpConfig }>(base + '/rmcp/approve', { summary }, opts)).live,
  rmcpVersion: async (version: string) =>
    (
      await api.get<{ config: RmcpConfig }>(
        base + '/rmcp/versions/' + encodeURIComponent(version),
        opts,
      )
    ).config,

  // Risk reports
  reports: async () => (await api.get<{ reports: RiskReport[] }>(base + '/reports', opts)).reports,
  report: (id: string) => report(api.get(base + '/reports/' + id, opts)),
  createReport: (input: NewReport) => report(api.post(base + '/reports', input, opts)),
  startDueReviews: () => api.post<{ created: number }>(base + '/reports/due-reviews', {}, opts),
  updateReport: (id: string, patch: ReportPatch) =>
    report(api.patch(base + '/reports/' + id, patch, opts)),
  deleteReport: (id: string) => api.delete<{ ok: true }>(base + '/reports/' + id, opts),
  screen: (id: string, who: ScreenWho) =>
    api.post<{ report: RiskReport; emptyLists: string[] }>(
      base + '/reports/' + id + '/screening',
      who,
      opts,
    ),
  decideHit: (id: string, hitId: string, decision: HitDecision, reason: string) =>
    report(api.post(base + '/reports/' + id + '/hits/' + hitId, { decision, reason }, opts)),
  reopenHit: (id: string, hitId: string) =>
    report(api.post(base + '/reports/' + id + '/hits/' + hitId + '/reopen', {}, opts)),
  adverseMedia: (id: string, input: MediaAction) =>
    report(api.post(base + '/reports/' + id + '/adverse-media', input, opts)),
  decideFinding: (id: string, findingId: string, decision: '' | 'relevant' | 'dismissed') =>
    report(api.post(base + '/reports/' + id + '/findings/' + findingId, { decision }, opts)),
  finalise: (id: string) => report(api.post(base + '/reports/' + id + '/finalise', {}, opts)),
  approve: (id: string, note: string, band?: RiskBand) =>
    report(api.post(base + '/reports/' + id + '/approve', { note, band }, opts)),
  sendBack: (id: string, note: string) =>
    report(api.post(base + '/reports/' + id + '/send-back', { note }, opts)),

  // The per-person record
  subjects: async () =>
    (await api.get<{ subjects: SubjectRecord[] }>(base + '/subjects', opts)).subjects,
  subject: (id: string, kind: SubjectKind) =>
    api.get<{ record: SubjectRecord; reports: RiskReport[] }>(
      base + '/subjects/' + id + '?kind=' + kind,
      opts,
    ),
  updateSubject: async (id: string, patch: SubjectPatch) =>
    (await api.patch<{ record: SubjectRecord }>(base + '/subjects/' + id, patch, opts)).record,
  /** Store a file as evidence for one requirement. `markDone: false` leaves a "to do" item as it is. */
  attachEvidence: (
    id: string,
    kind: SubjectKind,
    requirementId: string,
    file: File,
    markDone = true,
  ) => {
    const form = new FormData();
    form.append('file', file);
    form.append('kind', kind);
    form.append('markDone', String(markDone));
    return api.post<{ record: SubjectRecord; document: EvidenceDocument }>(
      evidencePath(id, requirementId),
      form,
      opts,
    );
  },
  /** A link to one stored document that works for ten minutes. */
  evidenceUrl: async (id: string, requirementId: string, documentId: string) =>
    (
      await api.get<{ url: string }>(
        evidencePath(id, requirementId) + '/' + encodeURIComponent(documentId) + '/url',
        opts,
      )
    ).url,
  removeEvidence: async (id: string, requirementId: string, documentId: string) =>
    (
      await api.delete<{ record: SubjectRecord }>(
        evidencePath(id, requirementId) + '/' + encodeURIComponent(documentId),
        opts,
      )
    ).record,

  // Companies and trusts
  entities: async () => (await api.get<{ entities: ComplianceEntity[] }>(entities, opts)).entities,
  entity: (id: string) =>
    api.get<{ entity: ComplianceEntity; ownership: BeneficialOwnership }>(
      entities + '/' + encodeURIComponent(id),
      opts,
    ),
  createEntity: async (details: EntityDetails) =>
    (await api.post<{ entity: ComplianceEntity }>(entities, details, opts)).entity,
  updateEntity: async (id: string, details: Omit<EntityDetails, 'kind'>) =>
    (
      await api.put<{ entity: ComplianceEntity }>(
        entities + '/' + encodeURIComponent(id),
        details,
        opts,
      )
    ).entity,
  deleteEntity: (id: string) =>
    api.delete<{ ok: true }>(entities + '/' + encodeURIComponent(id), opts),
  saveRelatedPerson: async (entityId: string, person: RelatedPersonInput, personId?: string) => {
    const path = entities + '/' + encodeURIComponent(entityId) + '/persons';
    const result = personId
      ? await api.put<{ entity: ComplianceEntity }>(
          path + '/' + encodeURIComponent(personId),
          person,
          opts,
        )
      : await api.post<{ entity: ComplianceEntity }>(path, person, opts);
    return result.entity;
  },
  removeRelatedPerson: async (entityId: string, personId: string) =>
    (
      await api.delete<{ entity: ComplianceEntity }>(
        entities + '/' + encodeURIComponent(entityId) + '/persons/' + encodeURIComponent(personId),
        opts,
      )
    ).entity,

  // Screening lists
  lists: () => api.get<{ lists: StoredList[]; alerts: ScreeningAlert[] }>(records + '/lists', opts),
  createList: async (input: { name: string; publisher: string; type: ListType }) =>
    (await api.post<{ list: StoredList }>(records + '/lists', input, opts)).list,
  uploadList: (
    id: string,
    file: File,
    versionDate: string,
    onProgress?: (message: string) => void,
  ) => uploadListInParts(id, file, versionDate, onProgress),
  deleteList: (id: string) => api.delete<{ ok: true }>(records + '/lists/' + id, opts),
  listEntries: (id: string, query: string, limit = 50) =>
    api.get<{ list: StoredList; entries: ScreeningEntry[]; total: number }>(
      records + '/lists/' + id + '/entries?limit=' + limit + '&q=' + encodeURIComponent(query),
      opts,
    ),
  addListEntry: async (
    id: string,
    entry: { name: string; idNumber?: string; dob?: string; details?: string },
  ) =>
    (await api.post<{ list: StoredList }>(records + '/lists/' + id + '/entries', entry, opts)).list,
  removeListEntry: async (id: string, reference: string) =>
    (
      await api.delete<{ list: StoredList }>(
        records + '/lists/' + id + '/entries/' + encodeURIComponent(reference),
        opts,
      )
    ).list,
  screenBatch: (
    listId: string,
    subjects: Array<{
      id: string;
      name: string;
      aliases?: string[];
      dob?: string;
      idNumber?: string;
      label?: string;
    }>,
    runId?: string,
  ) =>
    api.post<{ screened: number; alerts: number }>(
      records + '/screening/batch',
      { listId, subjects, ...(runId ? { runId } : {}) },
      opts,
    ),
  // Screening history and the nightly job
  screeningHistory: () => api.get<ScreeningHistory>(records + '/screening-runs', opts),
  startScreeningRun: async (listId: string, total: number) =>
    (await api.post<{ run: RescreenRun }>(records + '/screening/runs', { listId, total }, opts))
      .run,
  finishScreeningRun: async (id: string, cancelled: boolean) =>
    (
      await api.post<{ run: RescreenRun }>(
        records + '/screening/runs/' + id + '/finish',
        { cancelled },
        opts,
      )
    ).run,
  runNightly: async () =>
    (await api.post<{ heartbeat: NightlyHeartbeat }>(base + '/jobs/nightly', {}, opts)).heartbeat,
  decideAlert: async (id: string, decision: 'cleared' | 'confirmed', reason: string) =>
    (
      await api.post<{ alert: ScreeningAlert }>(
        records + '/alerts/' + id,
        { decision, reason },
        opts,
      )
    ).alert,

  // Registers
  register: async (id: string) =>
    (await api.get<{ entries: RegisterEntry[] }>(records + '/registers/' + id, opts)).entries,
  addEntry: async (id: string, values: Record<string, string>) =>
    (await api.post<{ entry: RegisterEntry }>(records + '/registers/' + id, { values }, opts))
      .entry,
  updateEntry: async (id: string, entryId: string, values: Record<string, string>) =>
    (
      await api.put<{ entry: RegisterEntry }>(
        records + '/registers/' + id + '/' + entryId,
        { values },
        opts,
      )
    ).entry,
  deleteEntry: (id: string, entryId: string) =>
    api.delete<{ ok: true }>(records + '/registers/' + id + '/' + entryId, opts),
  raiseConcern: (input: { subject: string; type: ConcernType; what: string; found: string }) =>
    api.post<{ ok: true }>(records + '/concerns', input, opts),

  // Obligations and file reviews
  obligations: async () =>
    (await api.get<{ obligations: Obligation[] }>(records + '/obligations', opts)).obligations,
  saveObligation: async (input: ObligationInput) =>
    (await api.put<{ obligation: Obligation }>(records + '/obligations', input, opts)).obligation,
  deleteObligation: (id: string) => api.delete<{ ok: true }>(records + '/obligations/' + id, opts),
  fileReviews: () =>
    api.get<{ reviews: FileReview[]; checks: string[] }>(records + '/file-reviews', opts),
  addFileReview: async (input: FileReviewInput) =>
    (await api.post<{ review: FileReview }>(records + '/file-reviews', input, opts)).review,
  saveFileChecks: async (checks: string[]) =>
    (await api.put<{ checks: string[] }>(records + '/file-checks', { checks }, opts)).checks,
};

/** A message a person can act on, naming the fields the server refused. */
export function errorText(error: unknown, fallback = 'Something went wrong. Try again.') {
  if (!(error instanceof Error) || !error.message) return fallback;
  const errors =
    error instanceof APIError
      ? (error.details as { errors?: unknown } | undefined)?.errors
      : undefined;
  const fields = errors && typeof errors === 'object' ? Object.keys(errors).filter(Boolean) : [];
  return fields.length ? error.message + ' (' + fields.join(', ') + ')' : error.message;
}

/** True when the server refused because the person may not do this. */
export function isForbidden(error: unknown) {
  return error instanceof APIError && error.statusCode === 403;
}
