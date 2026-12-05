/**
 * Vasco Chat — Shared Component Library
 *
 * Barrel export for all shared Vasco chat primitives.
 * Used by both the public AskVascoPage and the logged-in AIAdvisorPage.
 *
 * @module shared/vasco-chat
 */

export { VascoAvatar } from './VascoAvatar';
export { VascoChatMessage } from './VascoChatMessage';
export type { VascoChatMessageProps } from './VascoChatMessage';
export { VascoTypingIndicator } from './VascoTypingIndicator';
export type { VascoTypingIndicatorProps } from './VascoTypingIndicator';
export { VascoStreamingBubble } from './VascoStreamingBubble';
export type { VascoStreamingBubbleProps } from './VascoStreamingBubble';
export { VascoChatInput } from './VascoChatInput';
export type { VascoChatInputProps } from './VascoChatInput';
export { VascoChatArtifacts } from './VascoChatArtifacts';
export { VascoSessionWorkspace } from './VascoSessionWorkspace';
export { VascoInlineChatCard } from './VascoInlineChatCard';
export type { VascoInlineChatCardProps } from './VascoInlineChatCard';
export { useVascoStream, VascoStreamError } from './useVascoStream';
export type {
  UseVascoStreamOptions,
  UseVascoStreamReturn,
  StreamResult,
  VascoStreamCallOverrides,
} from './useVascoStream';
export type {
  VascoChatMessage as VascoChatMessageType,
  VascoCitation,
  VascoStreamEvent,
  VascoChatArtifact,
  VascoChatSessionSummary,
} from './types';
