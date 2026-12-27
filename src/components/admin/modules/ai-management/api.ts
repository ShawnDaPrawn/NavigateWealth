/**
 * AI Management Module — API Layer
 *
 * Data boundary for the AI Agent Management module.
 * All server communication goes through the centralised api client.
 *
 * Guidelines: §5.1
 */

import { api } from '../../../../utils/api/client';
import { logger } from '../../../../utils/logger';
import { getErrorMessage } from '../../../../utils/errorUtils';
import { ENDPOINTS, DEFAULT_AGENTS } from './constants';
import type {
  AIAgentConfig,
  VascoConfig,
  AnalyticsSummary,
  FeedbackEntry,
  HandoffRequest,
  HandoffStatus,
  KnowledgeIndexStatus,
  IndexResult,
  IndexStepResult,
  RebuildProgress,
  KBRefreshResult,
  KBEntry,
  KBSaveResult,
  CreateKBEntryInput,
  UpdateKBEntryInput,
  KBStats,
  PromptContext,
  PromptVersion,
  VascoSurfacesOverview,
} from './types';

// ============================================================================
// AGENT REGISTRY
// ============================================================================

export const agentApi = {
  /**
   * Get all registered agents.
   * Phase 1: Returns default agents merged with any KV-stored overrides.
   */
  async getAgents(): Promise<AIAgentConfig[]> {
    try {
      const response = await api.get<{ agents: AIAgentConfig[] }>(ENDPOINTS.AGENTS_LIST);
      return response.agents;
    } catch (error) {
      // Fallback to defaults if backend route not yet available
      logger.warn('Agent registry fetch failed — using defaults', {
        error: getErrorMessage(error),
      });
      return DEFAULT_AGENTS;
    }
  },

  /**
   * Get a single agent config by ID.
   */
  async getAgent(id: string): Promise<AIAgentConfig | null> {
    try {
      const response = await api.get<{ agent: AIAgentConfig }>(ENDPOINTS.AGENT_DETAIL(id));
      return response.agent;
    } catch (error) {
      logger.warn(`Agent fetch failed for ${id} — using defaults`, {
        error: getErrorMessage(error),
      });
      return DEFAULT_AGENTS.find((a) => a.id === id) || null;
    }
  },
};

// ============================================================================
// SURFACES — where Vasco works
// ============================================================================

export const surfacesApi = {
  /** The three places Vasco works: what each reads, its libraries and its model. */
  async getOverview(): Promise<VascoSurfacesOverview> {
    return await api.get<VascoSurfacesOverview>(ENDPOINTS.SURFACES);
  },
};

// ============================================================================
// VASCO CONFIG (Feature Flag)
// ============================================================================

export const vascoConfigApi = {
  /**
   * Get Vasco feature flag config.
   */
  async getConfig(): Promise<VascoConfig> {
    try {
      const response = await api.get<{ config: VascoConfig }>(ENDPOINTS.VASCO_CONFIG);
      return response.config;
    } catch (error) {
      // Rethrow: defaulting to "off" would show Vasco as switched off (and
      // let the switch act on a state nobody has read) when the read failed.
      logger.error('Failed to fetch Vasco config', error);
      throw error;
    }
  },

  /**
   * Toggle Vasco feature flag.
   */
  async updateConfig(enabled: boolean): Promise<VascoConfig> {
    const response = await api.put<{ config: VascoConfig }>(ENDPOINTS.VASCO_CONFIG, { enabled });
    return response.config;
  },
};

// ============================================================================
// ANALYTICS
// ============================================================================

export const analyticsApi = {
  /**
   * Get analytics summary (last 7 days).
   */
  async getSummary(): Promise<AnalyticsSummary> {
    try {
      const response = await api.get<AnalyticsSummary>(ENDPOINTS.ANALYTICS_SUMMARY);
      return response;
    } catch (error) {
      logger.error('Failed to fetch analytics summary', error);
      throw error;
    }
  },
};

// ============================================================================
// FEEDBACK
// ============================================================================

export const feedbackApi = {
  /**
   * Get recent feedback entries.
   */
  async getRecent(limit = 50): Promise<FeedbackEntry[]> {
    try {
      const response = await api.get<{ feedback: FeedbackEntry[] }>(
        `${ENDPOINTS.FEEDBACK_LIST}?limit=${limit}`,
      );
      return response.feedback;
    } catch (error) {
      logger.error('Failed to fetch feedback', error);
      throw error;
    }
  },
};

// ============================================================================
// HANDOFFS
// ============================================================================

export const handoffApi = {
  /**
   * Get all handoff requests.
   */
  async getAll(status?: HandoffStatus): Promise<HandoffRequest[]> {
    try {
      const url = status ? `${ENDPOINTS.HANDOFFS_LIST}?status=${status}` : ENDPOINTS.HANDOFFS_LIST;
      const response = await api.get<{ handoffs: HandoffRequest[] }>(url);
      return response.handoffs;
    } catch (error) {
      logger.error('Failed to fetch handoffs', error);
      throw error;
    }
  },

  /**
   * Update a handoff request status.
   */
  async updateStatus(id: string, status: HandoffStatus): Promise<HandoffRequest> {
    const response = await api.put<{ handoff: HandoffRequest }>(ENDPOINTS.HANDOFF_UPDATE(id), {
      status,
    });
    return response.handoff;
  },
};

// ============================================================================
// KNOWLEDGE INDEX
// ============================================================================

export const ragIndexApi = {
  /**
   * Get current index status. Returns null only when the request itself
   * fails; an index that has never been built comes back with `indexed: false`
   * so the UI can still show how much is waiting to be indexed.
   */
  async getStatus(): Promise<KnowledgeIndexStatus | null> {
    try {
      const r = await api.get<Partial<KnowledgeIndexStatus>>(ENDPOINTS.RAG_INDEX);
      return {
        indexed: !!r.indexed,
        articles: r.articles ?? [],
        kbEntries: r.kbEntries ?? [],
        totalChunks: r.totalChunks ?? 0,
        lastFullIndex: r.lastFullIndex ?? null,
        lastUpdated: r.lastUpdated ?? r.lastFullIndex ?? null,
        publishedArticleCount: r.publishedArticleCount ?? 0,
        activeKbCount: r.activeKbCount ?? 0,
        pendingArticles: r.pendingArticles ?? 0,
        pendingKbEntries: r.pendingKbEntries ?? 0,
        staleSources: r.staleSources ?? 0,
      };
    } catch (error) {
      logger.error('Failed to fetch knowledge index status', error);
      return null;
    }
  },

  /**
   * One bounded step of a rebuild. The server does as much as fits in one
   * request and answers `done: false` while work is left.
   */
  async rebuildStep(skip: string[] = []): Promise<IndexStepResult> {
    return await api.post<IndexStepResult>(ENDPOINTS.RAG_INDEX, { skip });
  },

  /**
   * Rebuild the whole index — every published article and every live KB
   * entry — by calling `rebuildStep` until the server says it is done.
   * Unchanged sources are not re-embedded, so a rebuild with nothing new is
   * one quick step. Sources that fail are reported once and not retried.
   */
  async triggerReindex(onProgress?: (progress: RebuildProgress) => void): Promise<IndexResult> {
    const startedAt = Date.now();
    const skip: string[] = [];
    const errors: string[] = [];
    let reembedded = 0;
    let last: IndexStepResult | null = null;

    // Far more steps than any real index needs; a guard against a server that
    // never reports progress, not a budget.
    for (let step = 1; step <= 200; step++) {
      const r = await ragIndexApi.rebuildStep([...skip]);
      last = r;
      reembedded += r.reembedded ?? 0;
      errors.push(...(r.errors ?? []));
      skip.push(...(r.failedKeys ?? []));
      onProgress?.({ step, reembedded, remaining: r.remaining ?? 0 });
      // A server without steps answers once, with no `done` field.
      if (r.done !== false) break;
      // No progress at all in a step means something is wrong; stop rather than spin.
      if ((r.reembedded ?? 0) === 0 && (r.failedKeys ?? []).length === 0) break;
    }

    return {
      articlesIndexed: last?.articlesIndexed ?? 0,
      kbEntriesIndexed: last?.kbEntriesIndexed ?? 0,
      totalChunks: last?.totalChunks ?? 0,
      errors,
      durationMs: Date.now() - startedAt,
    };
  },

  /**
   * Clear the article index.
   */
  async clearIndex(): Promise<void> {
    await api.delete(ENDPOINTS.RAG_INDEX);
  },
};

// ============================================================================
// KNOWLEDGE BASE (Phase 2)
// ============================================================================

export const kbApi = {
  /**
   * Get all KB entries.
   */
  async getAll(): Promise<KBEntry[]> {
    try {
      const response = await api.get<{ entries: KBEntry[] }>(ENDPOINTS.KB_LIST);
      return response.entries;
    } catch (error) {
      logger.error('Failed to fetch KB entries', error);
      throw error;
    }
  },

  /**
   * Get KB summary stats.
   */
  async getStats(): Promise<KBStats> {
    try {
      const response = await api.get<{ stats: KBStats }>(ENDPOINTS.KB_STATS);
      return response.stats;
    } catch (error) {
      logger.error('Failed to fetch KB stats', error);
      throw error;
    }
  },

  /**
   * Get a single KB entry by ID.
   */
  async getEntry(id: string): Promise<KBEntry> {
    const response = await api.get<{ entry: KBEntry }>(ENDPOINTS.KB_DETAIL(id));
    return response.entry;
  },

  /**
   * Create a new KB entry. The server syncs a live entry into Vasco's index
   * before answering and reports how that went alongside the entry.
   */
  async create(input: CreateKBEntryInput): Promise<KBSaveResult> {
    const response = await api.post<KBSaveResult>(ENDPOINTS.KB_LIST, input);
    return { entry: response.entry, index: response.index };
  },

  /**
   * Update an existing KB entry (same index sync as create).
   */
  async update(id: string, input: UpdateKBEntryInput): Promise<KBSaveResult> {
    const response = await api.put<KBSaveResult>(ENDPOINTS.KB_DETAIL(id), input);
    return { entry: response.entry, index: response.index };
  },

  /**
   * Re-fetch a linked web page now. A failed fetch comes back as
   * `refresh.ok: false` with the previous copy still in use.
   */
  async refresh(id: string): Promise<KBRefreshResult> {
    return await api.post<KBRefreshResult>(ENDPOINTS.KB_REFRESH(id), {});
  },

  /**
   * Delete a KB entry (hard delete).
   */
  async remove(id: string): Promise<void> {
    await api.delete(ENDPOINTS.KB_DETAIL(id));
  },
};

// ============================================================================
// PROMPTS (Phase 3)
// ============================================================================

export const promptApi = {
  async getBundle(
    agentId: string,
    context: PromptContext,
  ): Promise<{ active: string | null; draft: string | null; versions: PromptVersion[] }> {
    return await api.get(ENDPOINTS.PROMPT_BUNDLE(agentId, context));
  },
  /** `from` is the saved text the edit started from; the server refuses to replace a newer one. */
  async saveDraft(
    agentId: string,
    context: PromptContext,
    prompt: string,
    from: string,
  ): Promise<void> {
    await api.put(ENDPOINTS.PROMPT_DRAFT(agentId, context), { prompt, from });
  },
  async publish(agentId: string, context: PromptContext): Promise<PromptVersion> {
    const res = await api.post<{ version: PromptVersion }>(
      ENDPOINTS.PROMPT_PUBLISH(agentId, context),
      {},
    );
    return res.version;
  },
  async rollback(
    agentId: string,
    context: PromptContext,
    versionId: string,
  ): Promise<PromptVersion> {
    const res = await api.post<{ version: PromptVersion }>(
      ENDPOINTS.PROMPT_ROLLBACK(agentId, context),
      { versionId },
    );
    return res.version;
  },
  async seedIfMissing(
    agentId: string,
    context: PromptContext,
    seedPrompt: string,
  ): Promise<{ active: string | null; draft: string | null; versions: PromptVersion[] }> {
    return await api.post(ENDPOINTS.PROMPT_SEED(agentId, context), { seedPrompt });
  },
};
