/**
 * One message in the inbox list (design: `Messages`): who it is from, when,
 * the subject and a line of it. A button, so it opens from the keyboard.
 *
 * Guidelines refs: §8.7, §8.8 (44px)
 */
import { useMemo } from 'react';
import { CATEGORY_CONFIG } from '../constants';
import { formatRelativeDate, isHtmlContent, stripHtml } from '../utils';
import type { Communication, CommunicationCategory } from '../types';

interface MessageRowProps {
  communication: Communication;
  selected: boolean;
  onSelect: (comm: Communication) => void;
}

export function MessageRow({ communication: comm, selected, onSelect }: MessageRowProps) {
  const cfg = CATEGORY_CONFIG[comm.category as CommunicationCategory] ?? CATEGORY_CONFIG.General;
  const preview = useMemo(
    () => (isHtmlContent(comm.message) ? stripHtml(comm.message) : comm.message),
    [comm.message],
  );
  return (
    <button
      type="button"
      onClick={() => onSelect(comm)}
      data-message-id={comm.id}
      aria-current={selected ? 'true' : undefined}
      className={`flex min-h-[44px] w-full gap-3 px-4 py-3 text-left transition-colors ${
        selected ? 'bg-[#f5f3ff]' : 'hover:bg-gray-50'
      }`}
    >
      <span
        aria-hidden="true"
        className={`mt-1.5 size-2 shrink-0 rounded-full ${comm.read ? 'bg-transparent' : 'bg-[#6d28d9]'}`}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline justify-between gap-3">
          <span
            className={`min-w-0 truncate text-sm ${comm.read ? 'text-gray-700' : 'font-semibold text-gray-900'}`}
          >
            {comm.from}
          </span>
          <span className="shrink-0 text-xs text-gray-500">
            {formatRelativeDate(comm.timestamp)}
          </span>
        </span>
        <span
          className={`text-sm wrap-anywhere ${comm.read ? 'text-gray-900' : 'font-semibold text-gray-900'}`}
        >
          {comm.subject}
        </span>
        <span className="line-clamp-1 text-sm text-gray-600 wrap-anywhere">{preview}</span>
        <span className="text-xs text-gray-500">
          {cfg.label}
          {!comm.read && <span className="sr-only">, Unread</span>}
        </span>
      </span>
    </button>
  );
}
