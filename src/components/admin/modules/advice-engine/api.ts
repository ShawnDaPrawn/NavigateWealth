/**
 * Advice Engine Module - API Layer
 *
 * Centralized API client for all advice engine operations.
 * Provides type-safe methods for:
 * - AI chat interactions
 * - Client search
 * - Chat history management
 *
 * @module advice-engine/api
 */

import { api } from '../../../../utils/api/client';
import { logger } from '../../../../utils/logger';
import { getErrorMessage } from '../../../../utils/errorUtils';
import { ENDPOINTS } from './constants';
import type {
  ChatRequest,
  ChatResponse,
  ApiKeyStatus,
  SearchClientRequest,
  SearchClientResponse,
  HistoryData,
  Personnel,
} from './types';

// ============================================================================
// Personnel API
// ============================================================================

/**
 * Personnel API
 * Handles personnel/advisor data fetching
 */
export const personnelApi = {
  /**
   * Get all personnel
   *
   * @returns List of personnel
   */
  async getPersonnel(): Promise<Personnel[]> {
    try {
      const response = await api.get<{ data: Personnel[] }>(ENDPOINTS.PERSONNEL_LIST);
      return response.data || [];
    } catch (error) {
      logger.error('Failed to get personnel', error);
      throw error;
    }
  },
};

// ============================================================================
// AI Intelligence API
// ============================================================================

/**
 * AI Intelligence API
 * Handles AI chat, history, and client search
 */
export const aiIntelligenceApi = {
  /**
   * Get API key status
   *
   * @returns API key status
   * @throws {APIError} If request fails
   *
   * @example
   * const status = await aiIntelligenceApi.getStatus();
   * if (status.configured) {
   *   console.log('API key is configured');
   * }
   */
  async getStatus(): Promise<ApiKeyStatus> {
    // A failed status request is a failed load, not "the key is missing":
    // rethrow so the screen shows the shared error instead of the key warning.
    try {
      return await api.get<ApiKeyStatus>(ENDPOINTS.AI_STATUS);
    } catch (error) {
      logger.error('Failed to get API key status', error);
      throw error;
    }
  },

  /**
   * Send a chat message to the AI
   *
   * @param request - Chat request data
   * @returns AI response
   * @throws {APIError} If request fails or API key is invalid
   *
   * @example
   * const response = await aiIntelligenceApi.sendMessage({
   *   message: 'What are the client\'s active policies?',
   *   clientId: 'client-123',
   *   conversationHistory: [...previousMessages]
   * });
   * console.log(response.reply);
   */
  async sendMessage(request: ChatRequest): Promise<ChatResponse> {
    try {
      const response = await api.post<ChatResponse>(ENDPOINTS.AI_CHAT, {
        message: request.message,
        clientId: request.clientId || null,
        conversationHistory: request.conversationHistory || [],
      });

      return response;
    } catch (error) {
      logger.error('Failed to send chat message', error);

      const message = getErrorMessage(error);
      // Handle specific error cases
      if (message.includes('API key') || message.includes('401')) {
        throw new Error('⚠️ OpenAI API Key Issue\n\nThe OpenAI API key needs to be updated.', {
          cause: error,
        });
      }
      if (message.includes('403')) {
        throw new Error('Access denied. Admin privileges required.', { cause: error });
      }

      throw error;
    }
  },

  /**
   * Get chat history
   *
   * @returns Chat history data
   * @throws {APIError} If request fails
   *
   * @example
   * const history = await aiIntelligenceApi.getHistory();
   * history.messages.forEach(msg => {
   *   console.log(`${msg.query} -> ${msg.reply}`);
   * });
   */
  async getHistory(): Promise<HistoryData> {
    try {
      const response = await api.get<HistoryData>(ENDPOINTS.AI_HISTORY);
      return response;
    } catch (error) {
      logger.error('Failed to get chat history', error);
      throw error;
    }
  },

  /**
   * Clear chat history
   *
   * @throws {APIError} If request fails
   *
   * @example
   * await aiIntelligenceApi.clearHistory();
   * console.log('Chat history cleared');
   */
  async clearHistory(): Promise<void> {
    try {
      await api.delete(ENDPOINTS.AI_HISTORY);
    } catch (error) {
      logger.error('Failed to clear chat history', error);
      throw error;
    }
  },

  /**
   * Search for clients
   *
   * @param searchTerm - Search query
   * @param limit - Maximum results (default: 10)
   * @returns Search results
   * @throws {APIError} If request fails
   *
   * @example
   * const results = await aiIntelligenceApi.searchClients('John Smith');
   * console.log(`Found ${results.clients.length} clients`);
   */
  async searchClients(searchTerm: string, limit: number = 10): Promise<SearchClientResponse> {
    try {
      // Don't search if term is too short
      if (!searchTerm || searchTerm.length < 2) {
        return { clients: [], totalCount: 0 };
      }

      const request: SearchClientRequest = {
        searchTerm,
        limit,
      };

      const response = await api.post<SearchClientResponse>(ENDPOINTS.AI_SEARCH_CLIENTS, request);

      return response;
    } catch (error) {
      // The search is a client's name or email: it stays out of the log.
      logger.error('Failed to search clients', error);
      throw error;
    }
  },
};

// ============================================================================
// Consolidated Advice Engine API
// ============================================================================

/**
 * Main Advice Engine API
 * Consolidated interface for all advice engine operations
 */
export const adviceEngineApi = {
  /** AI Intelligence API */
  ai: aiIntelligenceApi,

  /** Personnel API */
  personnel: personnelApi,
};

// Default export
export default adviceEngineApi;
