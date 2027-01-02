/**
 * Advice Engine Hooks - Index
 *
 * Centralized exports for all advice engine hooks.
 *
 * @module advice-engine/hooks
 */

export { useAIChat } from './useAIChat';
export { useClientSearch } from './useClientSearch';
export { useChatHistory } from './useChatHistory';

// Re-export types for convenience
export type {
  UseAIChatOptions,
  UseAIChatReturn,
  UseClientSearchReturn,
  UseChatHistoryReturn,
} from '../types';
