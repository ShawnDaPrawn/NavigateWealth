/**
 * Centralised Query Key Factory
 *
 * ALL React Query keys MUST be defined here. This ensures:
 *   - Deterministic, reconstructable keys (per Guidelines §11.2)
 *   - Safe, targeted cache invalidation
 *   - Single source of truth for key shapes
 *   - Cross-module invalidation without import cycles
 *
 * Convention (§5.4 aligned):
 *   keys.all            -> root prefix (invalidates everything in the domain)
 *   keys.lists()        -> all list variants
 *   keys.list(filters)  -> specific filtered list
 *   keys.details()      -> all detail variants
 *   keys.detail(id)     -> specific entity
 *
 * ─── IMPORTANT ───────────────────────────────────────────────────────────
 * Module-level `hooks/queryKeys.ts` files re-export from here. Do NOT
 * create new query key objects in module code — add them here instead.
 * ──────────────────────────────────────────────────────────────────────────
 */

// ============================================================================
// ADMIN — DASHBOARD & SHARED
// ============================================================================

export const adminStatsKeys = {
  all: ['admin-stats'] as const,
} as const;

export const pendingCountsKeys = {
  all: ['pendingCounts'] as const,
} as const;

/** Issue Manager: what the events table says about each issue. */
export const qualityIssueKeys = {
  all: ['quality-issues'] as const,
  overview: () => [...qualityIssueKeys.all, 'overview'] as const,
  insights: (fingerprint: string) => [...qualityIssueKeys.all, 'insights', fingerprint] as const,
  events: (fingerprint: string) => [...qualityIssueKeys.all, 'events', fingerprint] as const,
  filters: () => [...qualityIssueKeys.all, 'filters'] as const,
  /** `terms` is the cleaned search (eventSearchTerms, joined), so "Safari " and "safari" share an answer. */
  eventSearch: (terms: string) => [...qualityIssueKeys.all, 'event-search', terms] as const,
} as const;

export const dashboardKeys = {
  all: ['dashboard'] as const,
  stats: () => ['dashboard-stats'] as const,
  metrics: () => ['dashboard-metrics'] as const,
  tasksToday: () => ['dashboard-tasks-today'] as const,
  recentRequests: () => ['dashboard-recent-requests'] as const,
} as const;

/** The audit trail page under the dashboard. */
export const auditTrailKeys = {
  all: ['audit-trail'] as const,
  lists: () => [...auditTrailKeys.all, 'list'] as const,
  list: (filters: Record<string, unknown>) => [...auditTrailKeys.lists(), filters] as const,
  actors: () => [...auditTrailKeys.all, 'actors'] as const,
} as const;

// ============================================================================
// AI MANAGEMENT
// ============================================================================

export const aiManagementKeys = {
  all: ['ai-management'] as const,
  agents: () => [...aiManagementKeys.all, 'agents'] as const,
  agent: (id: string) => [...aiManagementKeys.all, 'agent', id] as const,
  vascoConfig: () => [...aiManagementKeys.all, 'vasco-config'] as const,
  surfaces: () => [...aiManagementKeys.all, 'surfaces'] as const,
  analytics: () => [...aiManagementKeys.all, 'analytics'] as const,
  feedback: () => [...aiManagementKeys.all, 'feedback'] as const,
  handoffs: (status?: string) => [...aiManagementKeys.all, 'handoffs', status ?? 'all'] as const,
  ragIndex: () => [...aiManagementKeys.all, 'rag-index'] as const,
  willBuilder: () => [...aiManagementKeys.all, 'will-builder'] as const,
  heldWills: () => [...aiManagementKeys.all, 'held-wills'] as const,
  heldWill: (id: string) => [...aiManagementKeys.all, 'held-will', id] as const,
  // Knowledge Base (Phase 2)
  kbEntries: () => [...aiManagementKeys.all, 'kb-entries'] as const,
  kbEntry: (id: string) => [...aiManagementKeys.all, 'kb-entry', id] as const,
  kbStats: () => [...aiManagementKeys.all, 'kb-stats'] as const,
} as const;

// ============================================================================
// REPORTING
// ============================================================================

export const reportingKeys = {
  all: ['reporting'] as const,
  bookInsights: (scope: string) => [...reportingKeys.all, 'book-insights', scope] as const,
} as const;

// ============================================================================
// CLIENTS
// ============================================================================

export const clientDataKeys = {
  all: ['client-keys'] as const,
  byClient: (clientId: string) => [...clientDataKeys.all, clientId] as const,
} as const;

export const clientKeys = {
  all: ['clients'] as const,
  lists: () => [...clientKeys.all, 'list'] as const,
  list: (filters?: Record<string, unknown>) => [...clientKeys.lists(), filters ?? {}] as const,
  details: () => [...clientKeys.all, 'detail'] as const,
  detail: (id: string) => [...clientKeys.details(), id] as const,
  profile: (id: string) => [...clientKeys.all, 'profile', id] as const,
  documents: (id: string) => [...clientKeys.all, 'documents', id] as const,
  avatar: (id: string) => [...clientKeys.all, 'avatar', id] as const,
  keys: (id: string) => [...clientKeys.all, 'keys', id] as const,

  // Client Key management (product data keys)
  clientKeys: {
    all: (clientId: string) => ['client-keys', clientId] as const,
    history: (clientId: string, keyId: string) => ['client-key-history', clientId, keyId] as const,
  },

  // Communication logs (cross-module, per-client)
  communicationLogs: (clientId: string) => ['client-logs', clientId] as const,
} as const;

// ============================================================================
// TASKS
// ============================================================================

export const tasksKeys = {
  manual: () => [...tasksKeys.all, 'manual'] as const,
  all: ['tasks'] as const,
  lists: () => [...tasksKeys.all, 'list'] as const,
  list: (filters?: Record<string, unknown>) => [...tasksKeys.lists(), filters] as const,
  dueToday: () => ['tasksDueToday'] as const,
  start: () => [...tasksKeys.all, 'start'] as const,
  skill: (id: string) => [...tasksKeys.detail(id), 'skill'] as const,
  client: (id: string) => [...tasksKeys.detail(id), 'client'] as const,
  clientOptions: (user: string, q: string) =>
    [...tasksKeys.all, 'client-options', user, q] as const,
  forClient: () => [...tasksKeys.all, 'for-client'] as const,
  boardClients: () => [...tasksKeys.all, 'board-clients'] as const,
  agent: (id: string) => [...tasksKeys.detail(id), 'agent'] as const,
  publishedSkills: (q: string, offset: number) =>
    [...tasksKeys.manual(), 'published', q, offset] as const,
  comments: (id: string) => [...tasksKeys.detail(id), 'comments'] as const,
  checklist: (id: string) => [...tasksKeys.detail(id), 'checklist'] as const,
  files: (id: string) => [...tasksKeys.detail(id), 'files'] as const,
  detail: (id: string) => [...tasksKeys.all, 'detail', id] as const,
} as const;

// ============================================================================
// SUBMISSIONS MANAGER
// ============================================================================

export const submissionsKeys = {
  all: ['submissions'] as const,
  lists: () => [...submissionsKeys.all, 'list'] as const,
  list: (filters?: Record<string, unknown>) => [...submissionsKeys.lists(), filters ?? {}] as const,
  details: () => [...submissionsKeys.all, 'detail'] as const,
  detail: (id: string) => [...submissionsKeys.details(), id] as const,
  countNew: () => [...submissionsKeys.all, 'count', 'new'] as const,
  client: (id: string) => [...submissionsKeys.all, 'client', id] as const,
  clients: () => [...submissionsKeys.all, 'clients'] as const,
} as const;

// Legacy requests module compatibility while request-to-submission migration
// remains incomplete on main/Vercel.
export const requestKeys = {
  all: ['requests'] as const,
  lists: () => [...requestKeys.all, 'list'] as const,
  list: (filters?: Record<string, unknown>) => [...requestKeys.lists(), filters ?? {}] as const,
  detail: (id: string) => [...requestKeys.all, 'detail', id] as const,
  templates: () => [...requestKeys.all, 'templates'] as const,
  templateList: (filters?: Record<string, unknown>) =>
    [...requestKeys.templates(), filters ?? {}] as const,
  template: (id: string) => [...requestKeys.templates(), id] as const,
} as const;

// ============================================================================
// COMMUNICATIONS
// ============================================================================

export const communicationKeys = {
  all: ['communications'] as const,
  byUser: (userId: string | undefined) => [...communicationKeys.all, userId] as const,
  preferences: (userId: string | undefined) =>
    [...communicationKeys.all, 'preferences', userId] as const,
} as const;

// ============================================================================
// PUSH NOTIFICATIONS
// ============================================================================

export const pushKeys = {
  all: ['push'] as const,
  config: (userId: string | undefined) => [...pushKeys.all, 'config', userId] as const,
  admin: (clientId: string) => [...pushKeys.all, 'admin', clientId] as const,
} as const;

// ============================================================================
// AI ADVISOR
// ============================================================================

export const advisorKeys = {
  all: ['advisor'] as const,
  status: () => [...advisorKeys.all, 'status'] as const,
  history: (userId: string | undefined) => [...advisorKeys.all, 'history', userId] as const,
  sessions: (userId: string | undefined) => [...advisorKeys.all, 'sessions', userId] as const,
  session: (userId: string | undefined, sessionId: string | null) =>
    [...advisorKeys.all, 'session', userId, sessionId] as const,
  /** Answers the client has sent to their adviser from one chat. */
  adviserRequests: (userId: string | undefined, sessionId: string | null) =>
    [...advisorKeys.all, 'adviser-requests', userId, sessionId] as const,
  /** Admin client drawer — same KV history as the client's portal Ask Vasco */
  adminClientHistory: (clientUserId: string) =>
    [...advisorKeys.all, 'admin-client-history', clientUserId] as const,
  adminClientSessions: (clientUserId: string) =>
    [...advisorKeys.all, 'admin-client-sessions', clientUserId] as const,
  adminClientSession: (clientUserId: string, sessionId: string | null) =>
    [...advisorKeys.all, 'admin-client-session', clientUserId, sessionId] as const,
} as const;

// ============================================================================
// VASCO (Public AI Financial Navigator)
// ============================================================================

export const vascoKeys = {
  all: ['vasco'] as const,
  status: () => [...vascoKeys.all, 'status'] as const,
  config: () => [...vascoKeys.all, 'config'] as const,
  analytics: () => [...vascoKeys.all, 'analytics'] as const,
  feedback: () => [...vascoKeys.all, 'feedback'] as const,
  handoffs: () => [...vascoKeys.all, 'handoffs'] as const,
  indexStatus: () => [...vascoKeys.all, 'index-status'] as const,
} as const;

// ============================================================================
// ADVICE ENGINE (AI Intelligence + RoA)
// ============================================================================

export const adviceEngineKeys = {
  ai: {
    all: ['ai-intelligence'] as const,
    status: () => [...adviceEngineKeys.ai.all, 'status'] as const,
    history: () => [...adviceEngineKeys.ai.all, 'history'] as const,
    searchClients: (term: string) => [...adviceEngineKeys.ai.all, 'search-clients', term] as const,
  },
  roa: {
    all: ['roa'] as const,
    drafts: () => [...adviceEngineKeys.roa.all, 'drafts'] as const,
    draft: (id: string) => [...adviceEngineKeys.roa.all, 'draft', id] as const,
    modules: () => [...adviceEngineKeys.roa.all, 'modules'] as const,
    moduleContracts: (filters?: Record<string, unknown>) =>
      [...adviceEngineKeys.roa.all, 'module-contracts', filters ?? {}] as const,
    moduleContract: (moduleId: string) =>
      [...adviceEngineKeys.roa.all, 'module-contract', moduleId] as const,
    moduleContractSchema: () => [...adviceEngineKeys.roa.all, 'module-contract-schema'] as const,
    clientContext: (clientId: string) =>
      [...adviceEngineKeys.roa.all, 'client-context', clientId] as const,
  },
  client: (clientId: string) => ['client', clientId] as const,
  personnel: () => ['personnel'] as const,
} as const;

// ============================================================================
// WILL CHAT (AI-Driven Will Drafting)
// ============================================================================

export const willChatKeys = {
  all: ['will-chat'] as const,
  status: () => [...willChatKeys.all, 'status'] as const,
  sessions: (clientId: string) => [...willChatKeys.all, 'sessions', clientId] as const,
  session: (sessionId: string) => [...willChatKeys.all, 'session', sessionId] as const,
} as const;

// ============================================================================
// INTEGRATIONS (Product Management)
// ============================================================================

export const integrationsKeys = {
  all: ['integrations'] as const,
  providers: () => [...integrationsKeys.all, 'providers'] as const,
  history: (providerId: string | null, categoryId: string | null) =>
    [...integrationsKeys.all, 'history', providerId, categoryId] as const,
  config: (providerId: string | null, categoryId: string | null) =>
    [...integrationsKeys.all, 'config', providerId, categoryId] as const,
  portalFlow: (providerId: string | null, categoryId: string | null) =>
    [...integrationsKeys.all, 'portal-flow', providerId, categoryId] as const,
  portalBrainMemory: (providerId: string | null, categoryId: string | null) =>
    [...integrationsKeys.all, 'portal-brain-memory', providerId, categoryId] as const,
  portalCredentialStatus: (providerId: string | null, profileId: string | null) =>
    [...integrationsKeys.all, 'portal-credential-status', providerId, profileId] as const,
  /** Sign-in state for every provider at once — the Connections screen's list. */
  portalConnections: () => [...integrationsKeys.all, 'portal-connections'] as const,
  portalJob: (jobId: string | null) => [...integrationsKeys.all, 'portal-job', jobId] as const,
  portalJobItems: (jobId: string | null) =>
    [...integrationsKeys.all, 'portal-job-items', jobId] as const,
  latestPortalJob: (providerId: string | null, categoryId: string | null) =>
    [...integrationsKeys.all, 'portal-job-latest', providerId, categoryId] as const,
  portalJobHistory: (providerId: string | null, categoryId: string | null) =>
    [...integrationsKeys.all, 'portal-job-history', providerId, categoryId] as const,
  /** The benefit names a provider uses in its documents (Document AI reads them). */
  providerTerms: (providerId: string | null) =>
    [...integrationsKeys.all, 'provider-terms', providerId] as const,
  portalDiscoveryReport: (jobId: string | null) =>
    [...integrationsKeys.all, 'portal-discovery-report', jobId] as const,
  syncRun: (runId: string | null) => [...integrationsKeys.all, 'sync-run', runId] as const,
  /** Product management's Inbox: what arrived, by view (waiting, accepted, rejected). */
  inbox: (view: string) => [...integrationsKeys.all, 'inbox', view] as const,
  /** The provider/product book the Portfolio tab shows and a bot reads. */
  portfolioTable: (providerId: string | null, categoryId: string | null) =>
    [...integrationsKeys.all, 'portfolio-table', providerId, categoryId] as const,
  /** Every provider's products with their policy counts (a provider's page). */
  portfolioCatalogue: () => [...integrationsKeys.all, 'portfolio-catalogue'] as const,
  /** A provider's upload history for one product, as stored (a provider's page). */
  uploadHistory: (providerId: string, categoryId: string) =>
    [...integrationsKeys.all, 'upload-history', providerId, categoryId] as const,
  /** Every outside agent's token for the portfolio table (super admin only). */
  portfolioAgents: () => [...integrationsKeys.all, 'portfolio-agents'] as const,
} as const;

// ============================================================================
// PRODUCT MANAGEMENT
// ============================================================================

export const productKeys = {
  all: ['product-management'] as const,
  providers: () => [...productKeys.all, 'providers'] as const,
  provider: (id: string) => [...productKeys.providers(), id] as const,
  schemas: () => [...productKeys.all, 'schemas'] as const,
  schema: (categoryId: string) => [...productKeys.schemas(), categoryId] as const,
  /** Every structure at once, for the Products list. */
  structures: () => [...productKeys.all, 'structures'] as const,
  /** The fund library, archived funds included (the `funds` function). */
  funds: () => [...productKeys.all, 'funds'] as const,
  /** Funds a policy holds that the first page of the library lacks. */
  fundsByIds: (ids: string) => [...productKeys.all, 'funds', 'ids', ids] as const,
  /** A search of the library on the server, once it is too big to load whole. */
  fundSearch: (q: string) => [...productKeys.all, 'funds', 'search', q] as const,
  /** How many active policies hold each fund (admin only). */
  fundUsage: () => [...productKeys.all, 'funds', 'usage'] as const,
  /** New figures waiting for approval (admin only). */
  fundDrafts: () => [...productKeys.all, 'funds', 'drafts'] as const,
  /** Which platforms offer each fund (admin only). */
  fundPlatforms: () => [...productKeys.all, 'funds', 'platforms'] as const,
} as const;

/** The public "Our Funds" page. */
export const publicFundKeys = {
  all: ['public-funds'] as const,
  list: () => [...publicFundKeys.all, 'list'] as const,
} as const;

// ============================================================================
// PUBLICATIONS
// ============================================================================

export const publicationsKeys = {
  all: ['publications'] as const,
  initialization: () => [...publicationsKeys.all, 'initialization'] as const,
} as const;

export const publicationKeys = {
  all: ['publications'] as const,
  articles: () => [...publicationKeys.all, 'articles'] as const,
  articleList: (filters?: Record<string, unknown>) =>
    [...publicationKeys.articles(), filters ?? {}] as const,
  article: (id: string) => [...publicationKeys.articles(), id] as const,
  categories: () => [...publicationKeys.all, 'categories'] as const,
  types: () => [...publicationKeys.all, 'types'] as const,
  stats: () => [...publicationKeys.all, 'stats'] as const,
  marketNews: () => [...publicationKeys.all, 'market-news'] as const,
  templates: () => [...publicationKeys.all, 'templates'] as const,
  versions: (articleId: string) => [...publicationKeys.all, 'versions', articleId] as const,
} as const;

// ============================================================================
// NEWSLETTER
// ============================================================================

export const newsletterKeys = {
  all: ['newsletter'] as const,
  subscribers: () => [...newsletterKeys.all, 'subscribers'] as const,
  stats: () => [...newsletterKeys.all, 'stats'] as const,
  // Newsletter Studio (campaign engine)
  studioDashboard: () => [...newsletterKeys.all, 'studio', 'dashboard'] as const,
  campaigns: (filters?: Record<string, unknown>) =>
    [...newsletterKeys.all, 'studio', 'campaigns', filters ?? {}] as const,
  campaign: (id: string) => [...newsletterKeys.all, 'studio', 'campaign', id] as const,
  campaignStats: (id: string) =>
    [...newsletterKeys.all, 'studio', 'campaign', id, 'stats'] as const,
  campaignRecipients: (id: string, filters?: Record<string, unknown>) =>
    [...newsletterKeys.all, 'studio', 'campaign', id, 'recipients', filters ?? {}] as const,
  lists: () => [...newsletterKeys.all, 'studio', 'lists'] as const,
} as const;

// ============================================================================
// APPLICATIONS
// ============================================================================

export const applicationKeys = {
  all: ['applications'] as const,
  lists: () => [...applicationKeys.all, 'list'] as const,
  list: (filters?: Record<string, unknown>) => [...applicationKeys.lists(), filters] as const,
  detail: (id: string) => [...applicationKeys.all, 'detail', id] as const,
  steps: (applicationId: string) => [...applicationKeys.all, 'steps', applicationId] as const,
  step: (applicationId: string, step: number) =>
    [...applicationKeys.all, 'step', applicationId, step] as const,
  byUser: (userId: string) => [...applicationKeys.all, 'user', userId] as const,
} as const;

// ============================================================================
// SOCIAL MEDIA
// ============================================================================

export const socialMediaKeys = {
  profiles: {
    all: ['social-media', 'profiles'] as const,
    lists: () => [...socialMediaKeys.profiles.all, 'list'] as const,
    detail: (id: string) => [...socialMediaKeys.profiles.all, 'detail', id] as const,
    /** Buffer reachability for the Channels panel banner. */
    status: () => [...socialMediaKeys.profiles.all, 'status'] as const,
  },
  posts: {
    all: ['social-media', 'posts'] as const,
    lists: () => [...socialMediaKeys.posts.all, 'list'] as const,
    list: (filters?: Record<string, unknown>) =>
      [...socialMediaKeys.posts.lists(), filters ?? {}] as const,
    detail: (id: string) => [...socialMediaKeys.posts.all, 'detail', id] as const,
    analytics: (id: string) => [...socialMediaKeys.posts.all, 'analytics', id] as const,
    dateRange: (start: string, end: string) =>
      [...socialMediaKeys.posts.all, 'date-range', start, end] as const,
  },
  campaigns: {
    all: ['social-media', 'campaigns'] as const,
    lists: () => [...socialMediaKeys.campaigns.all, 'list'] as const,
    detail: (id: string) => [...socialMediaKeys.campaigns.all, 'detail', id] as const,
    posts: (id: string) => [...socialMediaKeys.campaigns.all, 'posts', id] as const,
    analytics: (id: string) => [...socialMediaKeys.campaigns.all, 'analytics', id] as const,
  },
  analytics: {
    all: ['social-media', 'analytics'] as const,
    overview: () => [...socialMediaKeys.analytics.all, 'overview'] as const,
    /** Aggregated Buffer metrics over the trailing `days`. */
    summary: (days: number) => [...socialMediaKeys.analytics.all, 'summary', days] as const,
    topPosts: (limit?: number) =>
      [...socialMediaKeys.analytics.all, 'top-posts', limit ?? 10] as const,
  },
  /** Pictures about the fortnight's market events (`/social-artwork`). */
  marketArtwork: () => ['social-media', 'market-artwork'] as const,
  /** Per-channel media in the Assets tab (`/social-library`). */
  channelAssets: {
    all: ['social-media', 'channel-assets'] as const,
    channels: () => [...socialMediaKeys.channelAssets.all, 'channels'] as const,
    list: (filters: Record<string, unknown>) =>
      [...socialMediaKeys.channelAssets.all, 'list', filters] as const,
  },
  ai: {
    all: ['social-media', 'ai'] as const,
    history: (limit?: number) => ['social-media', 'ai', 'history', limit ?? 20] as const,
    generation: (id: string) => ['social-media', 'ai', 'generation', id] as const,
    status: () => ['social-media', 'ai', 'status'] as const,
    imageHistory: (limit?: number) => ['social-media', 'ai', 'image-history', limit ?? 20] as const,
    imageGeneration: (id: string) => ['social-media', 'ai', 'image-generation', id] as const,
    templates: () => ['social-media', 'ai', 'templates'] as const,
    template: (id: string) => ['social-media', 'ai', 'template', id] as const,
    analytics: () => ['social-media', 'ai', 'analytics'] as const,
  },
} as const;

// ============================================================================
// SOCIAL AUTOMATION (routine-driven weekly assets)
// ============================================================================

export const socialAssetsKeys = {
  all: ['social-assets'] as const,
  batches: () => [...socialAssetsKeys.all, 'batches'] as const,
  batchList: (limit: number) => [...socialAssetsKeys.batches(), 'list', limit] as const,
  batch: (weekKey: string) => [...socialAssetsKeys.batches(), 'detail', weekKey] as const,
  assets: (filters?: Record<string, unknown>) =>
    [...socialAssetsKeys.all, 'assets', filters ?? {}] as const,
  settings: () => [...socialAssetsKeys.all, 'settings'] as const,
  playbooks: () => [...socialAssetsKeys.all, 'playbooks'] as const,
} as const;

// ============================================================================
// CALENDAR
// ============================================================================

export const calendarKeys = {
  all: ['calendar'] as const,
  birthdays: (year: number) => ['client-birthdays', year] as const,
  renewals: (year: number) => ['policy-renewals', year] as const,
  events: {
    all: ['calendar', 'events'] as const,
    list: (filters?: Record<string, unknown>) =>
      [...calendarKeys.events.all, 'list', filters ?? {}] as const,
    detail: (id: string) => [...calendarKeys.events.all, 'detail', id] as const,
  },
} as const;

// ============================================================================
// PERSONNEL
// ============================================================================

export const personnelKeys = {
  all: ['personnel'] as const,
  lists: () => [...personnelKeys.all, 'list'] as const,
  list: (filters?: Record<string, unknown>) => [...personnelKeys.lists(), filters] as const,
  details: () => [...personnelKeys.all, 'detail'] as const,
  detail: (id: string) => [...personnelKeys.details(), id] as const,
  clients: (personnelId: string) => [...personnelKeys.detail(personnelId), 'clients'] as const,
  superAdmin: () => [...personnelKeys.all, 'super-admin'] as const,
} as const;

export const permissionKeys = {
  all: [...personnelKeys.all, 'permissions'] as const,
  detail: (personnelId: string) => [...permissionKeys.all, personnelId] as const,
  me: () => [...permissionKeys.all, 'me'] as const,
} as const;

// ============================================================================
// RESOURCES
// ============================================================================

export const resourceKeys = {
  all: ['resources'] as const,
  lists: () => [...resourceKeys.all, 'list'] as const,
  detail: (id: string) => [...resourceKeys.all, 'detail', id] as const,
  legalDocuments: () => [...resourceKeys.all, 'legal-documents'] as const,
  legalDocument: (slug: string) => [...resourceKeys.legalDocuments(), slug] as const,
  legalDocumentVersions: (slug: string) =>
    [...resourceKeys.legalDocument(slug), 'versions'] as const,
  calculatorScenarios: (calculatorId: string, clientId: string) =>
    [...resourceKeys.all, 'calculator-scenarios', calculatorId, clientId] as const,
  calculatorPrefill: (source: string, clientId: string) =>
    [...resourceKeys.all, 'calculator-prefill', source, clientId] as const,
  /** The packs on the forms page: named sets of forms that open together. */
  formPacks: () => [...resourceKeys.all, 'form-packs'] as const,
  /** The PDFs uploaded to the forms page (the form templates). */
  uploadedForms: () => [...resourceKeys.all, 'uploaded-forms'] as const,
  /** An uploaded form's PDF, unfilled, as at its last change. */
  uploadedFormFile: (id: string, version: string) =>
    [...resourceKeys.uploadedForms(), id, 'file', version] as const,
  /** An uploaded form filled from a client's record, as at its last change. */
  uploadedFormFill: (id: string, version: string, clientId: string) =>
    [...resourceKeys.uploadedForms(), id, 'fill', version, clientId] as const,
} as const;

// ============================================================================
// CLIENT POLICIES & POLICY SCHEMAS
// ============================================================================

/**
 * A client's policies, as `/integrations/policies?clientId=` returns them.
 *
 * Every screen that shows a client's policy values reads through these keys
 * (shared/api/clientPolicies.ts), and every write invalidates
 * `client(clientId)`, which covers both the active and the archived list.
 */
export const clientPolicyKeys = {
  all: ['client-policies'] as const,
  client: (clientId: string) => [...clientPolicyKeys.all, clientId] as const,
  list: (clientId: string, archived: boolean) =>
    [...clientPolicyKeys.client(clientId), { archived }] as const,
  /** Where each policy pays on death (the reports function): refreshed with the policies. */
  proceeds: (clientId: string) =>
    [...clientPolicyKeys.client(clientId), 'proceeds-on-death'] as const,
} as const;

/** Every category's policy table schema, from `/integrations/schemas/batch`. */
export const policySchemaKeys = {
  all: ['policy-schemas'] as const,
  batch: () => [...policySchemaKeys.all, 'batch'] as const,
} as const;

// ============================================================================
// FNA — FINANCIAL NEEDS ANALYSIS (all sub-types)
// ============================================================================

export const fnaKeys = {
  all: ['fna'] as const,
  clientSessions: (clientId: string) => ['fna', 'sessions', clientId] as const,
  latestPublished: (clientId: string) => ['fna', 'latest-published', clientId] as const,
  session: (fnaId: string) => ['fna', 'session', fnaId] as const,
  batchStatus: (clientId: string) => ['fna', 'batch-status', clientId] as const,
} as const;

export const riskFnaKeys = {
  all: ['risk-fna'] as const,
  lists: () => [...riskFnaKeys.all, 'list'] as const,
  list: (clientId: string) => [...riskFnaKeys.lists(), clientId] as const,
  details: () => [...riskFnaKeys.all, 'detail'] as const,
  detail: (id: string) => [...riskFnaKeys.details(), id] as const,
  clientProfile: (clientId: string) => [...riskFnaKeys.all, 'client-profile', clientId] as const,
} as const;

export const medicalFnaKeys = {
  all: ['medical-fna'] as const,
  policies: (clientId: string) => ['medical-aid-policies', clientId] as const,
} as const;

// ============================================================================
// COMPLIANCE
// ============================================================================

export const complianceKeys = {
  all: ['compliance'] as const,
  overview: () => [...complianceKeys.all, 'overview'] as const,
  records: (tab: string) => [...complianceKeys.all, 'records', tab] as const,
  rmcp: () => [...complianceKeys.all, 'rmcp'] as const,
  rmcpVersion: (version: string) => [...complianceKeys.all, 'rmcp', 'version', version] as const,
  reports: () => [...complianceKeys.all, 'reports'] as const,
  report: (id: string) => [...complianceKeys.all, 'reports', id] as const,
  subjects: () => [...complianceKeys.all, 'subjects'] as const,
  subject: (id: string) => [...complianceKeys.all, 'subjects', id] as const,
  people: () => [...complianceKeys.all, 'people'] as const,
  entities: () => [...complianceKeys.all, 'entities'] as const,
  lists: () => [...complianceKeys.all, 'lists'] as const,
  screeningRuns: () => [...complianceKeys.all, 'screening-runs'] as const,
  listEntries: (id: string, query: string) =>
    [...complianceKeys.all, 'lists', id, 'entries', query] as const,
  register: (id: string) => [...complianceKeys.all, 'register', id] as const,
  obligations: () => [...complianceKeys.all, 'obligations'] as const,
  fileReviews: () => [...complianceKeys.all, 'file-reviews'] as const,
} as const;

// ============================================================================
// ESIGN
// ============================================================================

export const esignKeys = {
  all: ['esign'] as const,
  envelopes: () => [...esignKeys.all, 'envelopes'] as const,
  envelope: (id: string) => [...esignKeys.envelopes(), id] as const,
  reminderConfig: (envelopeId: string) =>
    [...esignKeys.envelope(envelopeId), 'reminder-config'] as const,
  templates: () => [...esignKeys.all, 'templates'] as const,
  dashboard: () => [...esignKeys.all, 'dashboard'] as const,
} as const;

// ============================================================================
// NOTES
// ============================================================================

export const noteKeys = {
  all: ['notes'] as const,
  lists: () => [...noteKeys.all, 'list'] as const,
  list: (personnelId: string) => [...noteKeys.lists(), personnelId] as const,
  details: () => [...noteKeys.all, 'detail'] as const,
  detail: (id: string) => [...noteKeys.details(), id] as const,
  clientNotes: (clientId: string) => [...noteKeys.all, 'client', clientId] as const,
} as const;

// ============================================================================
// PUBLIC NEWSLETTERS (website Resources tab)
// ============================================================================

export const publicNewsletterKeys = {
  all: ['public-newsletters'] as const,
  list: () => [...publicNewsletterKeys.all, 'list'] as const,
  detail: (slug: string) => [...publicNewsletterKeys.all, 'detail', slug] as const,
} as const;
