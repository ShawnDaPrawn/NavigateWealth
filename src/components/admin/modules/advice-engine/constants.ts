export const ENDPOINTS = {
  // AI Intelligence
  AI_STATUS: '/ai-intelligence/status',
  AI_CHAT: '/ai-intelligence/chat',
  AI_CHAT_STREAM: '/ai-intelligence/chat/stream',
  AI_HISTORY: '/ai-intelligence/history',
  AI_SEARCH_CLIENTS: '/ai-intelligence/search-clients',

  // Shared Resources
  PERSONNEL_LIST: '/personnel/list',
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
