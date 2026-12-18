/**
 * The message being read, beside the list on a desktop and the whole page on
 * a phone (design: `Messages`). The adviser's HTML is sanitised before it is
 * shown. Replies go by email or phone: the portal has no reply channel.
 *
 * Guidelines refs: §8.7, §8.8 (44px)
 */
import { useEffect, useMemo, useRef } from 'react';
import { ChevronLeft, Mail, Phone } from 'lucide-react';
import { CATEGORY_CONFIG, CONTACT } from '../constants';
import { formatFullDate, isHtmlContent, sanitizeHtml } from '../utils';
import type { Communication, CommunicationCategory } from '../types';
import { LBL } from '../../../portal/ui/nw';

const HTML_STYLES = `
          .comm-html-content {
            word-break: break-word;
            overflow-wrap: break-word;
          }
          .comm-html-content h1,
          .comm-html-content h2,
          .comm-html-content h3 {
            font-weight: 600;
            color: #111827;
            margin-top: 1rem;
            margin-bottom: 0.5rem;
            line-height: 1.3;
          }
          .comm-html-content h1 { font-size: 1.125rem; }
          .comm-html-content h2 { font-size: 1rem; }
          .comm-html-content h3 { font-size: 0.875rem; }
          .comm-html-content p {
            margin-bottom: 0.5rem;
            line-height: 1.6;
          }
          .comm-html-content ul,
          .comm-html-content ol {
            margin-bottom: 0.75rem;
            padding-left: 1.5rem;
          }
          .comm-html-content ul { list-style-type: disc; }
          .comm-html-content ol { list-style-type: decimal; }
          .comm-html-content li {
            margin-bottom: 0.25rem;
            line-height: 1.5;
            font-size: 0.875rem;
          }
          .comm-html-content a {
            color: #6d28d9;
            text-decoration: underline;
            word-break: break-all;
          }
          .comm-html-content a:hover {
            color: #5b21b6;
          }
          .comm-html-content blockquote {
            border-left: 3px solid #d1d5db;
            padding-left: 1rem;
            margin: 0.75rem 0;
            color: #4b5563;
            font-style: italic;
          }
          .comm-html-content strong,
          .comm-html-content b {
            font-weight: 600;
          }
          .comm-html-content em,
          .comm-html-content i {
            font-style: italic;
          }
          .comm-html-content img {
            max-width: 100%;
            height: auto;
            border-radius: 0.375rem;
            margin: 0.5rem 0;
          }
          .comm-html-content table {
            width: 100%;
            border-collapse: collapse;
            margin-bottom: 0.75rem;
          }
          .comm-html-content td,
          .comm-html-content th {
            border: 1px solid #e5e7eb;
            padding: 0.5rem;
            text-align: left;
            font-size: 0.875rem;
          }
          .comm-html-content th {
            background-color: #f9fafb;
            font-weight: 600;
          }
          .comm-html-content hr {
            border: none;
            border-top: 1px solid #e5e7eb;
            margin: 1rem 0;
          }
          .comm-html-content br + br {
            display: block;
            content: "";
            margin-top: 0.5rem;
          }
`;

const ACTION = 'inline-flex min-h-[44px] items-center gap-2 rounded-md px-4 text-sm font-medium';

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
          className="comm-html-content text-sm leading-relaxed text-[#2f3747] wrap-anywhere"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : (
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#2f3747] wrap-anywhere">
          {comm.message}
        </p>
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
      <style>{HTML_STYLES}</style>
    </article>
  );
}
