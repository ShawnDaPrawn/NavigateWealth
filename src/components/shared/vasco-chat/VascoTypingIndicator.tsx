/**
 * VascoTypingIndicator — Bouncing dots shown while waiting for a response.
 *
 * Given a `label`, it also says what Vasco is doing ("Reading your policies"),
 * so a lookup that takes a few seconds reads as work rather than as a stall.
 *
 * @module shared/vasco-chat/VascoTypingIndicator
 */

import { VascoAvatar } from './VascoAvatar';

export interface VascoTypingIndicatorProps {
  /** What Vasco is doing right now. Omit for the plain dots. */
  label?: string;
}

export function VascoTypingIndicator({ label }: VascoTypingIndicatorProps = {}) {
  return (
    <div className="flex gap-3 justify-start">
      <VascoAvatar size="sm" />
      <div
        data-vasco="answer"
        className="bg-white border border-gray-200 rounded-2xl rounded-bl-none px-5 py-4 shadow-xs"
      >
        <div className="flex items-center gap-1.5" role="status" aria-live="polite">
          <div
            className="h-1.5 w-1.5 bg-gray-400 rounded-full animate-bounce"
            style={{ animationDelay: '0ms' }}
          />
          <div
            className="h-1.5 w-1.5 bg-gray-400 rounded-full animate-bounce"
            style={{ animationDelay: '150ms' }}
          />
          <div
            className="h-1.5 w-1.5 bg-gray-400 rounded-full animate-bounce"
            style={{ animationDelay: '300ms' }}
          />
          {label ? (
            <span className="ml-1.5 text-xs text-gray-500">{label}…</span>
          ) : (
            <span className="sr-only">Vasco is thinking</span>
          )}
        </div>
      </div>
    </div>
  );
}
