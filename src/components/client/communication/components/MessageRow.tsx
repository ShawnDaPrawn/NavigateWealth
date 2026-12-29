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
        selected ? 'bg-[#f4f1fb] shadow-[inset_2px_0_0_#6d28d9]' : 'hover:bg-[#fbfaf7]'
      }`}
    >
      <span
        aria-hidden="true"
        className={`mt-1.5 size-2 shrink-0 rounded-full ${comm.read ? 'bg-transparent' : 'bg-[#6d28d9]'}`}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline justify-between gap-3">
          <span
            className={`min-w-0 truncate text-sm ${comm.read ? 'text-[#2f3747]' : 'font-semibold text-[#0d1626]'}`}
          >
            {comm.from}
          </span>
          <span className="shrink-0 text-xs text-[#5e6676]">
            {formatRelativeDate(comm.timestamp)}
          </span>
        </span>
        <span
          className={`text-sm wrap-anywhere ${comm.read ? 'text-[#0d1626]' : 'font-semibold text-[#0d1626]'}`}
        >
          {comm.subject}
        </span>
        <span className="line-clamp-1 text-sm text-[#5e6676] wrap-anywhere">{preview}</span>
        <span className="text-xs text-[#5e6676]">
          {cfg.label}
          {comm.files.length > 0 &&
            ` · ${comm.files.length} ${comm.files.length === 1 ? 'file' : 'files'}`}
          {!comm.read && <span className="sr-only">, Unread</span>}
        </span>
      </span>
    </button>
  );
}
