export const ENDPOINTS = {
  // AI Intelligence
  AI_STATUS: '/ai-intelligence/status',
  AI_CHAT: '/ai-intelligence/chat',
  AI_CHAT_STREAM: '/ai-intelligence/chat/stream',
  AI_HISTORY: '/ai-intelligence/history',
  AI_SEARCH_CLIENTS: '/ai-intelligence/search-clients',

  // RoA
  ROA_DRAFT: '/advice-engine/roa/drafts',
  ROA_MODULES: '/advice-engine/roa/modules',
  ROA_MODULE_CONTRACTS: '/advice-engine/roa/module-contracts',
  ROA_MODULE_CONTRACT_SCHEMA: '/advice-engine/roa/module-contracts/schema',
  ROA_CLIENT_CONTEXT: '/advice-engine/roa/client',

  // Shared Resources
  CLIENT_DETAILS: '/clients',
  PERSONNEL_LIST: '/personnel/list',
} as const;

/**
 * Path builders for the RoA module-conversation (AI authoring) endpoints.
 * These mirror the backend contract and live under the same RoA draft prefix.
 */
export const ROA_CONVERSATION_ENDPOINTS = {
  start: (draftId: string) => `${ENDPOINTS.ROA_DRAFT}/${draftId}/conversation/start`,
  progress: (draftId: string) => `${ENDPOINTS.ROA_DRAFT}/${draftId}/conversation/progress`,
  moduleConversation: (draftId: string, moduleId: string) =>
    `${ENDPOINTS.ROA_DRAFT}/${draftId}/modules/${moduleId}/conversation`,
  moduleChat: (draftId: string, moduleId: string) =>
    `${ENDPOINTS.ROA_DRAFT}/${draftId}/modules/${moduleId}/chat`,
  moduleComplete: (draftId: string, moduleId: string) =>
    `${ENDPOINTS.ROA_DRAFT}/${draftId}/modules/${moduleId}/complete`,
  moduleUpload: (draftId: string, moduleId: string) =>
    `${ENDPOINTS.ROA_DRAFT}/${draftId}/modules/${moduleId}/upload`,
  moduleNarrative: (draftId: string, moduleId: string) =>
    `${ENDPOINTS.ROA_DRAFT}/${draftId}/modules/${moduleId}/narrative`,
} as const;

/**
 * Where a conversation with the team's Vasco can start. The first set needs
 * nothing selected; the second appears once a client is pinned.
 */
export const VASCO_TEAM_STARTERS = [
  'What needs my attention today?',
  'Who should I call this week, and why?',
  'Give me the book at a glance',
  'Life and disability cover by age band for our clients',
  'Which tasks are overdue?',
  "What's on my calendar this week?",
  'Which website leads are waiting for a call?',
] as const;

export const VASCO_CLIENT_STARTERS = [
  'Summarise everything this client has with us',
  'What should I raise with this client?',
  'Prepare me for their next review',
  'Draft a follow-up email to this client',
] as const;
