/**
 * AI Management Module — Constants
 *
 * Centralised configuration: endpoints, status configs, default values.
 * Guidelines: §5.3
 */

import type {
  AIAgentConfig,
  AgentStatus,
  HandoffStatus,
  FeedbackRating,
  KBEntryType,
  KBEntryStatus,
} from './types';

// ============================================================================
// API ENDPOINTS (§5.3)
// ============================================================================

export const ENDPOINTS = {
  // Vasco feature flag
  VASCO_CONFIG: '/vasco/config',
  // Agent registry
  AGENTS_LIST: '/ai-management/agents',
  AGENT_DETAIL: (id: string) => `/ai-management/agents/${id}`,
  // Analytics
  ANALYTICS_SUMMARY: '/vasco/analytics',
  // Feedback
  FEEDBACK_LIST: '/vasco/feedback',
  // Handoffs
  HANDOFFS_LIST: '/vasco/handoffs',
  HANDOFF_UPDATE: (id: string) => `/vasco/handoffs/${id}`,
  // RAG Index
  RAG_INDEX: '/vasco/index',
  // Knowledge Base (Phase 2)
  KB_LIST: '/ai-management/kb',
  KB_DETAIL: (id: string) => `/ai-management/kb/${id}`,
  KB_REFRESH: (id: string) => `/ai-management/kb/${id}/refresh`,
  KB_STATS: '/ai-management/kb/stats',
  // The three places Vasco works: what each reads, its model, its libraries
  SURFACES: '/ai-management/surfaces',
  // Prompt Studio (Phase 3)
  PROMPT_BUNDLE: (agentId: string, context: string) =>
    `/ai-management/prompts/${agentId}/${context}`,
  PROMPT_DRAFT: (agentId: string, context: string) =>
    `/ai-management/prompts/${agentId}/${context}/draft`,
  PROMPT_PUBLISH: (agentId: string, context: string) =>
    `/ai-management/prompts/${agentId}/${context}/publish`,
  PROMPT_VERSIONS: (agentId: string, context: string) =>
    `/ai-management/prompts/${agentId}/${context}/versions`,
  PROMPT_ROLLBACK: (agentId: string, context: string) =>
    `/ai-management/prompts/${agentId}/${context}/rollback`,
  PROMPT_SEED: (agentId: string, context: string) =>
    `/ai-management/prompts/${agentId}/${context}/seed`,
} as const;

// ============================================================================
// AGENT STATUS CONFIG (§8.3 — Status colour vocabulary)
// ============================================================================

export const AGENT_STATUS_CONFIG: Record<
  AgentStatus,
  {
    label: string;
    badgeClass: string;
    dotClass: string;
  }
> = {
  active: {
    label: 'Active',
    badgeClass: 'bg-green-600 hover:bg-green-700 text-white',
    dotClass: 'bg-green-500',
  },
  disabled: {
    label: 'Disabled',
    badgeClass: 'bg-gray-500 hover:bg-gray-600 text-white',
    dotClass: 'bg-gray-400',
  },
  maintenance: {
    label: 'Maintenance',
    badgeClass: 'bg-amber-500 hover:bg-amber-600 text-white',
    dotClass: 'bg-amber-500',
  },
} as const;

// ============================================================================
// HANDOFF STATUS CONFIG (§8.3)
// ============================================================================

export const HANDOFF_STATUS_CONFIG: Record<
  HandoffStatus,
  {
    label: string;
    badgeClass: string;
    dotClass: string;
  }
> = {
  new: {
    label: 'New',
    badgeClass: 'bg-blue-600 hover:bg-blue-700 text-white',
    dotClass: 'bg-blue-500',
  },
  contacted: {
    label: 'Contacted',
    badgeClass: 'bg-amber-500 hover:bg-amber-600 text-white',
    dotClass: 'bg-amber-500',
  },
  converted: {
    label: 'Converted',
    badgeClass: 'bg-green-600 hover:bg-green-700 text-white',
    dotClass: 'bg-green-500',
  },
  closed: {
    label: 'Closed',
    badgeClass: 'bg-gray-500 hover:bg-gray-600 text-white',
    dotClass: 'bg-gray-400',
  },
} as const;

// ============================================================================
// FEEDBACK RATING CONFIG
// ============================================================================

export const FEEDBACK_RATING_CONFIG: Record<
  FeedbackRating,
  {
    label: string;
    badgeClass: string;
    icon: string;
  }
> = {
  positive: {
    label: 'Positive',
    badgeClass: 'bg-green-100 text-green-700',
    icon: 'ThumbsUp',
  },
  negative: {
    label: 'Negative',
    badgeClass: 'bg-red-100 text-red-700',
    icon: 'ThumbsDown',
  },
} as const;

// ============================================================================
// DEFAULT AGENT REGISTRY — Initial seed for Phase 1 (read-only)
// ============================================================================

export const DEFAULT_AGENTS: AIAgentConfig[] = [
  {
    id: 'vasco-public',
    name: 'Vasco (Public)',
    description:
      'Public-facing AI financial navigator on the Navigate Wealth website. Provides general financial education, product info, and lead qualification.',
    icon: 'Compass',
    status: 'active',
    model: 'gpt-5.4',
    temperature: 0.7,
    maxTokens: 600,
    maxContextMessages: 12,
    presencePenalty: 0.1,
    frequencyPenalty: 0.1,
    contexts: ['public'],
    features: {
      ragEnabled: true,
      feedbackEnabled: true,
      handoffEnabled: true,
      streamingEnabled: true,
      citationsEnabled: true,
    },
    rateLimit: {
      perSession: 10,
      perDay: 25,
    },
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 'vasco-authenticated',
    name: 'Vasco (Portal)',
    description:
      'Authenticated AI advisor in the client portal. Has access to user portfolio context, risk profiles, and personalised financial guidance.',
    icon: 'Compass',
    status: 'active',
    model: 'gpt-5.4',
    temperature: 0.7,
    maxTokens: 1500,
    maxContextMessages: 20,
    presencePenalty: 0.1,
    frequencyPenalty: 0.1,
    contexts: ['authenticated'],
    features: {
      ragEnabled: true,
      feedbackEnabled: false,
      handoffEnabled: false,
      streamingEnabled: true,
      citationsEnabled: true,
    },
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 'advice-engine',
    name: 'AI Intelligence',
    description:
      'Admin-side AI assistant for the Advice Engine. Helps advisers draft Records of Advice and analyse client data.',
    icon: 'Brain',
    status: 'active',
    model: 'gpt-5.4',
    temperature: 0.5,
    maxTokens: 2000,
    maxContextMessages: 30,
    presencePenalty: 0.0,
    frequencyPenalty: 0.0,
    contexts: ['admin'],
    features: {
      ragEnabled: true,
      feedbackEnabled: false,
      handoffEnabled: false,
      streamingEnabled: true,
      citationsEnabled: false,
    },
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 'will-planner',
    name: 'Will Planner',
    description:
      'Estate planning assistant that guides users through will creation and estate duty considerations.',
    icon: 'ScrollText',
    status: 'active',
    model: 'gpt-5.4',
    temperature: 0.6,
    maxTokens: 1500,
    maxContextMessages: 20,
    presencePenalty: 0.1,
    frequencyPenalty: 0.1,
    contexts: ['authenticated', 'admin'],
    features: {
      ragEnabled: false,
      feedbackEnabled: false,
      handoffEnabled: false,
      streamingEnabled: true,
      citationsEnabled: false,
    },
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 'tax-advisor',
    name: 'Tax Advisor',
    description:
      'Tax planning assistant specialising in South African tax legislation, deductions, and optimisation strategies.',
    icon: 'Calculator',
    status: 'active',
    model: 'gpt-5.4',
    temperature: 0.5,
    maxTokens: 1500,
    maxContextMessages: 20,
    presencePenalty: 0.0,
    frequencyPenalty: 0.0,
    contexts: ['authenticated', 'admin'],
    features: {
      ragEnabled: false,
      feedbackEnabled: false,
      handoffEnabled: false,
      streamingEnabled: true,
      citationsEnabled: false,
    },
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
];

// ============================================================================
// QUERY CONFIG
// ============================================================================

export const QUERY_STALE_TIME = 2 * 60 * 1000; // 2 minutes
export const ANALYTICS_STALE_TIME = 5 * 60 * 1000; // 5 minutes

// ============================================================================
// TAB CONFIG
// ============================================================================

/**
 * Five tabs, one job each, named for what an admin is trying to do. Vasco is
 * one assistant working in three places (website, client portal, team); the
 * tabs are the three things that shape it there, and the two queues it fills.
 */
export const TAB_CONFIG = [
  {
    id: 'overview' as const,
    label: 'Overview',
    icon: 'LayoutDashboard',
    description: 'Where Vasco works, what it can read there, and how it is being used',
  },
  {
    id: 'knowledge' as const,
    label: 'Knowledge',
    icon: 'BookOpen',
    description: 'Your own material: the General, Advanced and Team-only libraries',
  },
  {
    id: 'prompts' as const,
    label: 'Instructions',
    icon: 'MessageSquareText',
    description: 'The house tone and rules Vasco follows in each place',
  },
  {
    id: 'feedback' as const,
    label: 'Feedback',
    icon: 'ThumbsUp',
    description: 'Ratings people gave to individual answers',
  },
  {
    id: 'leads' as const,
    label: 'Leads',
    icon: 'PhoneForwarded',
    description: 'Visitors who asked to speak to an adviser',
  },
  {
    id: 'wills' as const,
    label: 'Wills',
    icon: 'ScrollText',
    description: 'Wills the rules held for an adviser to read before the client receives them',
  },
] as const;

// ============================================================================
// AGENT SURFACES — plain-language names for where an assistant runs
// ============================================================================

export const AGENT_CONTEXT_LABELS: Record<string, string> = {
  public: 'Public website',
  authenticated: 'Client portal',
  admin: 'Admin console',
};

// ============================================================================
// HOUSE INSTRUCTIONS — one set for each place Vasco works
// ============================================================================

/**
 * The three surfaces, each with house instructions an admin can edit. All
 * three are read by the server on every message (`vasco-surfaces.ts`), layered
 * under the fixed brief for that surface.
 */
export const PROMPT_AGENTS: ReadonlyArray<{
  id: string;
  context: 'public' | 'authenticated' | 'admin';
  label: string;
  description: string;
}> = [
  {
    id: 'vasco-public',
    context: 'public',
    label: 'Vasco on the website',
    description: 'Talks to anonymous visitors. General information and a route to an adviser.',
  },
  {
    id: 'vasco-authenticated',
    context: 'authenticated',
    label: 'Vasco in the client portal',
    description:
      "Talks to one signed-in client about their own record, and to staff on that client's Vasco tab.",
  },
  {
    id: 'advice-engine',
    context: 'admin',
    label: 'Vasco for the team',
    description: 'The practice co-pilot in the admin panel: the book, the day and every client.',
  },
];

// ============================================================================
// KNOWLEDGE BASE CONFIG (Phase 2)
// ============================================================================

export const KB_ENTRY_TYPE_CONFIG: Record<
  KBEntryType,
  {
    label: string;
    icon: string;
    badgeClass: string;
    description: string;
  }
> = {
  qa: {
    label: 'Q&A',
    icon: 'HelpCircle',
    badgeClass: 'bg-blue-100 text-blue-700',
    description: 'Question and answer pair — ideal for structured FAQ content',
  },
  article: {
    label: 'Article',
    icon: 'FileText',
    badgeClass: 'bg-purple-100 text-purple-700',
    description: 'Long-form content — guides, explanations, and educational material',
  },
  snippet: {
    label: 'Snippet',
    icon: 'Code',
    badgeClass: 'bg-gray-100 text-gray-700',
    description: 'Short text snippet — key facts, definitions, or quick references',
  },
  faq: {
    label: 'FAQ',
    icon: 'MessageCircleQuestion',
    badgeClass: 'bg-green-100 text-green-700',
    description: 'Frequently asked question — common client queries',
  },
  policy: {
    label: 'Policy',
    icon: 'Shield',
    badgeClass: 'bg-amber-100 text-amber-700',
    description: 'Policy or compliance content — regulatory information',
  },
  reference: {
    label: 'Adviser reference',
    icon: 'BookOpen',
    badgeClass: 'bg-indigo-100 text-indigo-700',
    description:
      'Handbooks and technical material for advisers — e.g. the Financial Planning or Tax Handbook. Upload a PDF.',
  },
  link: {
    label: 'Linked web page',
    icon: 'Globe',
    badgeClass: 'bg-sky-100 text-sky-700',
    description:
      'A page on another site, e.g. the SARS tax tables. Fetched and kept up to date automatically.',
  },
} as const;

/**
 * The assistant adviser reference material is meant for. Handbooks are
 * licensed for advisers and written for them; they are not public answers.
 */
export const ADVISER_ASSISTANT_ID = 'advice-engine';

/** How often a linked web page is re-fetched. */
export const KB_REFRESH_INTERVAL_OPTIONS = [
  { days: 1, label: 'Every day' },
  { days: 7, label: 'Every week' },
  { days: 30, label: 'Every month' },
  { days: 90, label: 'Every 3 months' },
  { days: 365, label: 'Every year' },
  { days: 0, label: 'Only when I press Refresh' },
] as const;

/**
 * Most characters one entry can hold — the server's limit for reference
 * documents and linked pages (about 650,000; a couple of hundred pages). A
 * longer upload is saved as several parts.
 */
export const KB_MAX_LONG_CONTENT_CHARS = 650_000;
/** The server's limit for every other format. */
export const KB_MAX_CONTENT_CHARS = 100_000;

export const KB_STATUS_CONFIG: Record<
  KBEntryStatus,
  {
    label: string;
    badgeClass: string;
    dotClass: string;
  }
> = {
  draft: {
    label: 'Draft',
    badgeClass: 'bg-gray-500 hover:bg-gray-600 text-white',
    dotClass: 'bg-gray-400',
  },
  active: {
    label: 'Live',
    badgeClass: 'bg-green-600 hover:bg-green-700 text-white',
    dotClass: 'bg-green-500',
  },
  archived: {
    label: 'Archived',
    badgeClass: 'bg-amber-500 hover:bg-amber-600 text-white',
    dotClass: 'bg-amber-500',
  },
} as const;

/**
 * Importance is the admin-facing face of the 1–10 `priority` field. Four
 * named levels are easier to reason about than a number, and the server only
 * uses priority to break ties between equally relevant sources.
 */
export const KB_IMPORTANCE_OPTIONS = [
  { id: 'low', label: 'Low', priority: 3, description: 'Background detail' },
  { id: 'normal', label: 'Normal', priority: 5, description: 'Most entries' },
  { id: 'high', label: 'High', priority: 8, description: 'Prefer this when several match' },
  { id: 'essential', label: 'Essential', priority: 10, description: 'Always prefer this' },
] as const;

export type KBImportance = (typeof KB_IMPORTANCE_OPTIONS)[number]['id'];

export function importanceFromPriority(priority: number | undefined): KBImportance {
  const p = typeof priority === 'number' ? priority : 5;
  if (p >= 10) return 'essential';
  if (p >= 8) return 'high';
  if (p <= 3) return 'low';
  return 'normal';
}

export function priorityFromImportance(importance: KBImportance): number {
  return KB_IMPORTANCE_OPTIONS.find((o) => o.id === importance)?.priority ?? 5;
}

/** Default categories for KB entries */
export const KB_DEFAULT_CATEGORIES = [
  'Financial Planning',
  'Risk Management',
  'Retirement',
  'Investments',
  'Tax Planning',
  'Estate Planning',
  'Medical Aid',
  'Employee Benefits',
  'Insurance',
  'Company Info',
  'Compliance',
  'General',
] as const;

// ============================================================================
// ADDRESS BAR
// ============================================================================

/** Files the Knowledge tab's "Upload Markdown" accepts. */
export const LIBRARY_UPLOAD_ACCEPT = '.md,.markdown,.txt,text/markdown,text/plain';
/** Most files one upload takes, so a mis-drag cannot start hundreds of saves. */
export const LIBRARY_UPLOAD_MAX_FILES = 25;

/** The address parameter naming the knowledge entry being edited ('new' when creating). */
export const KB_ENTRY_PARAM = 'entry';

/** The address parameter naming the held will open as a page. */
export const HELD_WILL_PARAM = 'will';
