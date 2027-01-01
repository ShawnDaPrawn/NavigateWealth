/**
 * Advice Engine Module - Type Definitions
 *
 * Comprehensive type system for the AI-powered advice engine.
 * Covers:
 * - Message and conversation types
 * - Client search and selection
 * - AI chat interactions
 * - API requests and responses
 *
 * @module advice-engine/types
 */

// The barrel every consumer imports from — each slice lives under types/.
export type * from './types/messaging';
export type * from './types/clients';
export type * from './types/chat';
export type * from './types/ui';
export type * from './types/hooks';
