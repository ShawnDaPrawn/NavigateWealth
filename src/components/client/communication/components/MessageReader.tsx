/**
 * The message being read, beside the list on a desktop and the whole page on
 * a phone (design: `Messages`). The adviser's HTML is sanitised before it is
 * shown. Replies go by email or phone: the portal has no reply channel.
 *
 * Guidelines refs: §8.7, §8.8 (44px)
 */
import { useEffect, useMemo, useRef } from 'react';
import { ChevronLeft, Mail, Paperclip, Phone } from 'lucide-react';
import { formatFileSize } from '@/shared/formatting/format';
import { CATEGORY_CONFIG, CONTACT } from '../constants';
import { formatFullDate, isHtmlContent, sanitizeHtml } from '../utils';
import type { Communication, CommunicationCategory, MessageFile } from '../types';
import { LBL } from '../../../portal/ui/nw';

const ACTION = 'inline-flex min-h-[44px] items-center gap-2 rounded-md px-4 text-sm font-medium';

function MessageFileLink({ file }: { file: MessageFile }) {
  const inside = (
    <>
      <Paperclip aria-hidden="true" className="size-4 shrink-0" />
      <span className="min-w-0 wrap-anywhere">{file.name}</span>
      {!!file.size && <span className="shrink-0 text-[#5e6676]">{formatFileSize(file.size)}</span>}
    </>
  );
  const look = `${ACTION} max-w-full border border-[#b9b2a4] py-2 text-[#2f3747]`;
  // An old message may name a file that is no longer kept beside it.
  if (!file.url) return <span className={look}>{inside}</span>;
  return (
    <a
      href={file.url}
      target="_blank"
      rel="noopener noreferrer"
      className={`${look} hover:bg-[#fbfaf7]`}
    >
      {inside}
    </a>
  );
}

interface MessageReaderProps {
  communication: Communication;
  onBack: () => void;
}

export function MessageReader({ communication: comm, onBack }: MessageReaderProps) {
  const isHtml = useMemo(() => isHtmlContent(comm.message), [comm.message]);
  const html = useMemo(() => (isHtml ? sanitizeHtml(comm.message) : ''), [isHtml, comm.message]);
  const cfg = CATEGORY_CONFIG[comm.category as CommunicationCategory] ?? CATEGORY_CONFIG.General;
  const titleId = `message-${comm.id}-title`;
  const titleRef = useRef<HTMLHeadingElement>(null);

  // Opening a message moves focus to its title: on a phone the list (and the
  // row that was pressed) is hidden, so focus would otherwise be lost.
  useEffect(() => {
    titleRef.current?.focus();
  }, [comm.id]);

  return (
    <article
      aria-labelledby={titleId}
      className="flex min-w-0 flex-col gap-5 rounded-lg border border-[#e2ddd3] bg-white p-4 sm:p-6"
    >
      <button
        type="button"
        onClick={onBack}
        className="-ml-2 inline-flex min-h-[44px] items-center gap-1 self-start rounded px-2 text-sm font-medium text-[#6d28d9] hover:bg-[#f4f1fb] lg:hidden"
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
        Back to messages
      </button>
      <header className="flex flex-col gap-1.5 border-b border-[#ece7de] pb-4">
        <p className={LBL}>{cfg.label}</p>
        <h2
          id={titleId}
          ref={titleRef}
          tabIndex={-1}
          className="font-[family-name:var(--nw-font-serif)] text-[22px] leading-7 font-medium tracking-[-0.012em] text-[#0d1626] outline-none wrap-anywhere"
        >
          {comm.subject}
        </h2>
        <p className="text-sm text-[#5e6676]">
          From {comm.from} · {formatFullDate(comm.timestamp)}
        </p>
      </header>
      {isHtml ? (
        <div
          className="formatted-text text-[15px] leading-relaxed text-[#2f3747]"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : (
        <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-[#2f3747] wrap-anywhere">
          {comm.message}
        </p>
      )}
      {comm.files.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className={LBL}>Files</h3>
          <ul className="flex flex-wrap gap-2">
            {comm.files.map((file, i) => (
              <li key={i} className="max-w-full">
                <MessageFileLink file={file} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <footer className="flex flex-col gap-3 border-t border-[#ece7de] pt-4">
        <p className="text-sm text-[#2f3747]">To reply or ask about this, contact us.</p>
        <div className="flex flex-wrap gap-2">
          <a
            href={CONTACT.emailHref}
            className={`${ACTION} bg-[#6d28d9] text-white hover:bg-[#5b21b6]`}
          >
            <Mail aria-hidden="true" className="size-4" />
            Email us
            <span className="sr-only">at {CONTACT.email}</span>
          </a>
          <a
            href={CONTACT.phoneTel}
            className={`${ACTION} border border-[#b9b2a4] text-[#2f3747] hover:bg-[#fbfaf7]`}
          >
            <Phone aria-hidden="true" className="size-4" />
            Call {CONTACT.phoneNumber}
          </a>
        </div>
      </footer>
    </article>
  );
}
