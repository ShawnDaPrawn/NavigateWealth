import type { IntegrationBlankBehavior } from '@/shared/integrations/binding-utils';
import type { FieldSettings } from '../../profile-sections/fieldSettings';

export type ProductCategoryId = 
  | 'risk_planning' 
  | 'medical_aid' 
  | 'retirement_planning' 
  | 'retirement_pre'
  | 'retirement_post'
  | 'retirement_post_fixed'
  | 'investments'
  | 'investments_voluntary'
  | 'investments_guaranteed'
  | 'employee_benefits' 
  | 'employee_benefits_risk'
  | 'employee_benefits_retirement'
  | 'tax_planning' 
  | 'estate_planning';

export const PRODUCT_CATEGORIES = [
  { id: 'risk_planning', name: 'Risk Planning' },
  { id: 'medical_aid', name: 'Medical Aid' },
  { id: 'retirement_planning', name: 'Retirement Planning', isGroup: true, automationEligible: false, children: ['retirement_pre', 'retirement_post', 'retirement_post_fixed'] },
  { id: 'retirement_pre', name: 'Pre-Retirement', automationEligible: true, parentId: 'retirement_planning' },
  { id: 'retirement_post', name: 'Post-Retirement (Living Annuity)', automationEligible: true, parentId: 'retirement_planning' },
  { id: 'retirement_post_fixed', name: 'Post-Retirement (Fixed Annuity)', automationEligible: true, parentId: 'retirement_planning' },
  { id: 'investments', name: 'Investments', isGroup: true, automationEligible: false, children: ['investments_voluntary', 'investments_guaranteed'] },
  { id: 'investments_voluntary', name: 'Voluntary Investments', automationEligible: true, parentId: 'investments' },
  { id: 'investments_guaranteed', name: 'Guaranteed Investments', automationEligible: true, parentId: 'investments' },
  // A heading only, like Retirement Planning and Investments: the general
  // structure it once had overlapped the two below and was retired (owner, 2026-12-15).
  { id: 'employee_benefits', name: 'Employee Benefits', isGroup: true, automationEligible: false, children: ['employee_benefits_risk', 'employee_benefits_retirement'] },
  // Named in full: these render flat (provider checkboxes, badges, dropdowns),
  // where a bare "Retirement" read as a stray parent over Pre/Post-Retirement.
  { id: 'employee_benefits_risk', name: 'Employee Benefits (Risk)', automationEligible: true, parentId: 'employee_benefits' },
  { id: 'employee_benefits_retirement', name: 'Employee Benefits (Retirement)', automationEligible: true, parentId: 'employee_benefits' },
  { id: 'tax_planning', name: 'Tax Planning' },
  { id: 'estate_planning', name: 'Estate Planning' },
] as const;

export const PORTAL_AUTOMATION_CATEGORY_IDS: ProductCategoryId[] = [
  'risk_planning',
  'medical_aid',
  'retirement_pre',
  'retirement_post',
  'retirement_post_fixed',
  'investments_voluntary',
  'investments_guaranteed',
  'employee_benefits_risk',
  'employee_benefits_retirement',
  'tax_planning',
  'estate_planning',
];

export const PRODUCT_CATEGORY_GROUP_IDS: ProductCategoryId[] = [
  'retirement_planning',
  'investments',
  'employee_benefits',
];

export function getProductCategoryLabel(categoryId: string): string {
  return PRODUCT_CATEGORIES.find((category) => category.id === categoryId)?.name || categoryId;
}

export function isProductCategoryGroup(categoryId: string): boolean {
  return PRODUCT_CATEGORY_GROUP_IDS.includes(categoryId as ProductCategoryId);
}

export function isPortalAutomationCategory(categoryId: string): boolean {
  return PORTAL_AUTOMATION_CATEGORY_IDS.includes(categoryId as ProductCategoryId);
}

export function getPortalAutomationCategoryOptions(categoryIds: string[]): ProductCategoryId[] {
  return categoryIds.filter(isPortalAutomationCategory) as ProductCategoryId[];
}

export const FIELD_TYPES = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'currency', label: 'Currency' },
  { value: 'percentage', label: 'Percentage' },
  { value: 'date', label: 'Date' },
  { value: 'boolean', label: 'Yes/No' },
  { value: 'dropdown', label: 'Dropdown' },
  { value: 'long_text', label: 'Long text' },
  { value: 'beneficiary_table', label: 'Beneficiary table' },
  { value: 'fund_table', label: 'Fund table' },
] as const;

export interface ProductField {
  id: string;
  name: string;
  type: typeof FIELD_TYPES[number]['value'] | string; // Allowing string for flexibility
  required: boolean;
  options?: string[]; // For dropdowns
  system?: boolean; // For internal fields
  keyId?: string; // Optional mapping to a ProductKey
  /** Settings a Funds or Beneficiaries field keeps (`fieldSettings`). */
  settings?: FieldSettings;
}

export interface CategoryTableStructure {
  categoryId: string;
  fields: ProductField[];
}

export interface BrokerConsultant {
  id: string;
  name: string;
  email: string;
  phone: string;
  providerId: string;
  specialization: string[];
  active: boolean;
}

// ----------------------------------------------------------------------------
// DATA TRANSFER OBJECTS (DTOs)
// Directly mirroring Backend types from /supabase/functions/server/product-management-types.ts
// ----------------------------------------------------------------------------

export type ProviderType = 
  | 'insurance'
  | 'investment'
  | 'medical_aid'
  | 'retirement'
  | 'other';

export interface ProviderDTO {
  id: string;
  name: string;
  code: string;
  type: ProviderType;
  description?: string;
  category_ids?: string[];
  logo_url?: string;
  website?: string;
  contact_email?: string;
  contact_phone?: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// ----------------------------------------------------------------------------
// DOMAIN MODELS (Frontend)
// ----------------------------------------------------------------------------

export interface ProductProvider {
  id: string;
  name: string;
  code?: string; // Optional for backward compatibility during migration
  type?: ProviderType;
  description?: string;
  logo?: string; // Mapped from logo_url
  website?: string;
  contactEmail?: string; // Mapped from contact_email
  contactPhone?: string; // Mapped from contact_phone
  
  // UI-specific / Enriched fields
  brokerConsultants: BrokerConsultant[];
  supportedProducts: string[];
  
  active: boolean; // Mapped from is_active
  categoryIds: string[]; // Mapped from category_ids
  
  createdAt?: string;
  updatedAt?: string;
}

// Alias for compatibility
export type Provider = ProductProvider;

export interface SaveProviderRequest {
  name: string;
  active: boolean;
  logo?: string;
  categoryIds: string[];
  description?: string;
  website?: string;
  contactEmail?: string;
  contactPhone?: string;
  // Code is auto-generated by backend usually, but can be passed if needed
}

export interface SaveSchemaRequest {
  categoryId: string;
  fields: ProductField[];
}

// Integrations (Legacy/Hybrid)
export interface IntegrationProvider {
  id: string;
  name: string;
  description?: string;
  categoryIds: string[];
  logoUrl?: string;
  lastAttempted?: string;
  lastUpdateStatus?: 'success' | 'failed' | 'never';
  lastSuccessful?: string;
}

export interface IntegrationStats {
  lastAttempted: string;
  lastUpdateStatus: 'success' | 'failed' | null;
  lastSuccessful: string;
}

export interface IntegrationConfig {
  providerId?: string;
  categoryId?: string;
  updatedAt?: string;
  updatedBy?: string;
  fieldMapping: Record<string, string>;
  fieldBindings?: IntegrationFieldBinding[];
  settings: IntegrationMappingConfig;
}

export interface IntegrationFieldBinding {
  targetFieldId: string;
  targetFieldName?: string;
  columnName: string;
  required?: boolean;
  fieldType?: string;
  portalLabels?: string[];
  portalSelector?: string;
  blankBehavior?: IntegrationBlankBehavior;
  transform?: 'trim' | 'number' | 'date' | string;
}

export interface IntegrationMappingConfig {
  autoMap: boolean;
  ignoreUnmatched: boolean;
  strictMode: boolean;
  autoPublish?: boolean;
}

/** A new integration's mapping settings, before its saved config loads. */
export const DEFAULT_MAPPING_SETTINGS = {
  autoMap: true,
  ignoreUnmatched: false,
  strictMode: false,
  autoPublish: false,
};

export interface PreviewData {
  headers: string[];
  rows: Record<string, unknown>[];
  validationErrors?: string[];
}

export interface IntegrationSyncDiff {
  fieldId: string;
  fieldName: string;
  oldValue: unknown;
  newValue: unknown;
}

export interface IntegrationSyncRow {
  id: string;
  rowNumber: number;
  rawData: Record<string, unknown>;
  mappedData: Record<string, unknown>;
  policyNumber: string;
  normalizedPolicyNumber: string;
  matchMethod: 'template_metadata' | 'policy_number' | 'none';
  matchStatus: 'matched' | 'unmatched' | 'duplicate' | 'invalid';
  publishStatus: 'pending' | 'auto_eligible' | 'held' | 'published' | 'skipped' | 'failed';
  autoPublishEligible: boolean;
  validationErrors: string[];
  validationErrorFieldIds?: string[];
  warnings: string[];
  warningFieldIds?: string[];
  diffs: IntegrationSyncDiff[];
  clientId?: string;
  policyId?: string;
  providerName?: string;
}

export interface IntegrationSyncRun {
  id: string;
  providerId: string;
  providerName: string;
  categoryId: string;
  fileName: string;
  source: 'spreadsheet' | 'portal' | 'portfolio_table' | 'statement';
  /** A statement read by AI: what was read, where, and what was held back. */
  statement?: {
    storageKey: string;
    statementDate: string | null;
    model: string;
    readings: Record<string, { page: number | null; confidence: number }>;
    held: Array<{
      fieldId: string;
      fieldName: string;
      value: string;
      page: number | null;
      confidence: number;
    }>;
  };
  /** 'rejected': set aside from the Inbox; nothing in it is written to a policy. */
  status: 'staged' | 'published' | 'partially_published' | 'failed' | 'rejected';
  rejectedAt?: string;
  rejectedBy?: string;
  createdAt: string;
  updatedAt: string;
  mappingVersion: string;
  autoPublish: boolean;
  summary: {
    totalRows: number;
    matchedRows: number;
    unmatchedRows: number;
    duplicateRows: number;
    invalidRows: number;
    changedRows: number;
    noChangeRows: number;
    autoEligibleRows: number;
    publishedRows: number;
    heldRows: number;
  };
  rows: IntegrationSyncRow[];
}

export type PortalJobStatus = 'queued' | 'running' | 'waiting_for_otp' | 'discovering' | 'discovery_ready' | 'extracting' | 'dry_run_ready' | 'staging' | 'staged' | 'failed' | 'cancelled';
export type PortalJobRunMode = 'discover' | 'dry-run' | 'run';
export type PortalAutomationHost = 'github_actions' | 'hosted_worker' | 'manual';
export type PortalJobItemStatus = 'queued' | 'in_progress' | 'completed' | 'failed' | 'skipped';

export interface PortalCredentialProfile {
  id: string;
  label: string;
  source: 'environment' | 'supabase_kv' | 'supabase_vault';
  usernameEnvVar?: string;
  passwordEnvVar?: string;
  usernameSecretName?: string;
  passwordSecretName?: string;
}

export interface PortalCredentialStatus {
  providerId: string;
  profileId: string;
  hasUsername: boolean;
  hasPassword: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

/**
 * How a provider's sign-in stands.
 *
 * `untested` and `failed` stay distinct on purpose: the first means nobody has
 * tried, the second means somebody tried and it did not work. They call for
 * different actions, and the old module could tell neither from the other.
 * Mirrors PortalConnectionState on the server.
 */
export type PortalConnectionState =
  | 'no_login_url'
  | 'no_credentials'
  | 'untested'
  | 'testing'
  | 'connected'
  | 'failed';

/** Everything the Connections screen shows for one provider. */
export interface PortalProviderConnection {
  providerId: string;
  providerName: string;
  state: PortalConnectionState;
  categoryId: string;
  credentialProfileId: string;
  loginUrl?: string;
  hasCredentials: boolean;
  credentialsUpdatedAt?: string;
  lastCheckedAt?: string;
  message?: string;
  /** The job currently proving the connection, when one is in flight. */
  activeJobId?: string;
}

export interface PortalFlowField {
  sourceHeader: string;
  columnName?: string;
  targetFieldId?: string;
  targetFieldName?: string;
  selector: string;
  labels?: string[];
  attribute?: 'text' | 'value' | 'href' | string;
  required?: boolean;
  transform?: 'trim' | 'number' | 'date' | string;
}

export interface PortalSearchBrainConfig {
  enabled?: boolean;
  goal?: string;
  maxDecisionsPerItem?: number;
  rememberSelectors?: boolean;
}

export interface PortalFlowStep {
  id: string;
  action: 'goto' | 'click' | 'fill' | 'wait_for_selector' | 'wait_for_url' | 'press';
  selector?: string;
  url?: string;
  value?: string;
  key?: string;
  timeoutMs?: number;
  description?: string;
}

export interface PortalPolicyScheduleConfig {
  enabled?: boolean;
  downloadSelector?: string;
  downloadLabels?: string[];
  downloadMenuLabels?: string[];
  documentType?: 'policy_schedule' | 'amendment' | 'statement' | 'benefit_summary' | 'other';
  required?: boolean;
  waitForDownloadMs?: number;
}

export interface PortalDocumentArtifactStep {
  action: 'click' | 'click_menu_item' | 'wait_for_download';
  target?: 'download_button' | 'menu_item' | string;
  selector?: string;
  labels?: string[];
  text?: string;
  timeoutMs?: number;
  optional?: boolean;
}

export interface PortalDocumentArtifactConfig {
  id: string;
  label: string;
  enabled?: boolean;
  required?: boolean;
  attachTo?: 'matched_policy' | 'estate_documents';
  documentType?: 'policy_schedule' | 'amendment' | 'statement' | 'benefit_summary' | 'last_will_scanned' | 'living_will_scanned' | 'trust_deed' | 'power_of_attorney' | 'codicil' | 'letter_of_executorship' | 'other';
  fileType?: 'pdf';
  steps: PortalDocumentArtifactStep[];
}

export interface PortalDocumentArtifactStatus {
  id: string;
  label: string;
  status: 'not_requested' | 'started' | 'downloaded' | 'validated' | 'attached' | 'failed' | 'skipped';
  fileName?: string;
  documentId?: string;
  error?: string;
  updatedAt: string;
}

export interface PortalProviderFlow {
  id: string;
  providerId: string;
  name: string;
  loginUrl: string;
  credentialProfiles: PortalCredentialProfile[];
  login: {
    usernameSelector: string;
    passwordSelector: string;
    submitSelector: string;
  };
  otp: {
    mode: 'manual_sms';
    detectionSelectors: string[];
    inputSelector: string;
    submitSelector: string;
    timeoutMs: number;
    instructions: string;
  };
  navigation: {
    postLoginUrl?: string;
    policyListSteps?: PortalFlowStep[];
    clientListSelector?: string;
    clientRowSelector?: string;
    nextPageSelector?: string;
  };
  search?: {
    mode: 'policy_number';
    searchPageUrl?: string;
    searchInputSelector?: string;
    searchInputLabels?: string[];
    submitSelector?: string;
    resultContainerSelector?: string;
    resultLinkSelector?: string;
    resultPolicyNumberSelector?: string;
    noResultsText?: string[];
    instructions?: string;
    brain?: PortalSearchBrainConfig;
  };
  extraction: {
    policyRowSelector?: string;
    fields: PortalFlowField[];
  };
  policySchedule?: PortalPolicyScheduleConfig;
  documentArtifacts?: PortalDocumentArtifactConfig[];
  notes: string[];
  needsDiscovery?: boolean;
  updatedAt: string;
}

export interface PortalSyncJob {
  id: string;
  providerId: string;
  providerName: string;
  categoryId: string;
  status: PortalJobStatus;
  runMode?: PortalJobRunMode;
  automationHost?: PortalAutomationHost;
  flowId: string;
  credentialProfileId: string;
  workerId?: string;
  /** Set when the run was scoped to specific policies (a per-policy refresh). */
  scopedPolicyIds?: string[];
  /**
   * Set when the run exists only to prove the stored credentials can sign in.
   * Such a run carries no policy queue and stops at the first signed-in page.
   */
  connectionTest?: boolean;
  actionsRunId?: number;
  actionsRunUrl?: string;
  actionsDispatchError?: string;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
  currentStep?: string;
  message?: string;
  extractedRows?: number;
  stagedRunId?: string;
  discoveryReportId?: string;
  error?: string;
  warning?: string;
  warnings?: string[];
  currentItemId?: string;
  currentClientName?: string;
  currentPolicyNumber?: string;
  liveView?: PortalJobLiveView;
  policySchedule?: PortalPolicyScheduleConfig;
  documentArtifacts?: PortalDocumentArtifactConfig[];
  queueSummary?: PortalJobQueueSummary;
}

export interface PortalJobLiveView {
  storageKey?: string;
  signedUrl?: string;
  contentType?: string;
  capturedAt: string;
  pageUrl?: string;
  pageTitle?: string;
  note?: string;
}

export interface PortalJobQueueSummary {
  total: number;
  queued: number;
  inProgress: number;
  completed: number;
  failed: number;
  skipped: number;
}

// Trimmed job record returned by GET /portal-jobs/history for the
// "Previous Runs" list — the full PortalSyncJob is only loaded for the
// latest job.
export interface PortalJobHistoryEntry {
  id: string;
  status: PortalJobStatus;
  runMode?: PortalJobRunMode;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  currentStep?: string;
  message?: string;
  error?: string;
  warning?: string;
  queueSummary?: PortalJobQueueSummary;
  /** Rows the run read. */
  extractedRows?: number;
  /** The run only proved the sign-in and read no policies. */
  connectionTest?: boolean;
  stagedRunId?: string;
  discoveryReportId?: string;
  actionsRunUrl?: string;
  actionsDispatchError?: string;
}

export interface PortalJobPolicyItem {
  id: string;
  jobId: string;
  providerId: string;
  providerName: string;
  categoryId: string;
  clientId: string;
  clientName: string;
  policyId: string;
  policyNumber: string;
  normalizedPolicyNumber: string;
  status: PortalJobItemStatus;
  currentStep?: string;
  message?: string;
  error?: string;
  warning?: string;
  warnings?: string[];
  workerId?: string;
  rawData?: Record<string, unknown>;
  extractedData?: Record<string, unknown>;
  matchConfidence?: 'high' | 'medium' | 'low';
  documentAttached?: boolean;
  documentFileName?: string;
  documentUpdatedAt?: string;
  artifactStatuses?: PortalDocumentArtifactStatus[];
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
}

export interface PortalDiscoveryReport {
  id: string;
  jobId: string;
  providerId: string;
  categoryId: string;
  createdAt: string;
  mode: 'discover' | 'dry-run';
  urlHost: string;
  title?: string;
  summary: {
    inputCount: number;
    buttonCount: number;
    linkCount: number;
    tableCount: number;
    candidatePolicyTables: number;
    extractedRowCount?: number;
  };
  selectorCandidates: Array<{
    purpose: 'input' | 'button' | 'link' | 'table' | 'policy_row' | 'field';
    selector: string;
    tag?: string;
    type?: string;
    role?: string;
    label?: string;
    confidence: 'low' | 'medium' | 'high';
    notes?: string;
  }>;
  tableSummaries: Array<{
    selector: string;
    headerTexts: string[];
    rowCount: number;
  }>;
  warnings: string[];
}

export interface PortalBrainMemorySummary {
  providerId: string;
  categoryId: string;
  available: boolean;
  configured: boolean;
  model?: string;
  updatedAt?: string;
  searchInputHints: number;
  searchResultHints: number;
  successfulDecisions: number;
  brainCalls: number;
  lastSearchInputSelector?: string;
  lastResultSelector?: string;
}

export interface UploadPreviewResponse {
  success: boolean;
  preview?: {
    totalRows: number;
    mappedColumns: string[];
    unmappedColumns: string[];
    validationErrors: string[];
    sampleData: Record<string, unknown>[];
  };
  result?: {
    insertedRows: number;
    stagedRows?: number;
    historyId: string;
    runId?: string;
    autoPublished?: boolean;
    stagedRun?: IntegrationSyncRun;
  };
  error?: string;
}

// ----------------------------------------------------------------------------
// KEY MANAGER TYPES
// ----------------------------------------------------------------------------

// Canonical definitions live in src/shared/types/product-keys.ts: the key
// manager spans this module, resources/key-manager and client-keys, so none of
// them owns the shape.
export type { ProductKey, ProductKeyCategory } from '../../../../shared/types/product-keys';

export interface FieldKeyMapping {
  fieldId: string;
  keyId: string;
  categoryId: string; // The product category (risk_planning, etc.)
}
