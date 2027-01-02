/** A part of the record that opens and closes: its name, where it stands, its fields. */
import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../../../ui/utils';
import { DsCard, DsPill } from '../../../layout/page';

export function Fold({
  id,
  title,
  about,
  open,
  onToggle,
  gaps,
  mark,
  level = 2,
  children,
}: {
  id: string;
  title: string;
  /** One line under the title while it is closed. */
  about?: string;
  open: boolean;
  onToggle: () => void;
  /** How many answers are still open in it. */
  gaps?: number;
  /** Beside the title, whether it is open or not. */
  mark?: ReactNode;
  /** The heading it is under the page's own. */
  level?: 2 | 3;
  children: ReactNode;
}) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <DsCard id={id} className="scroll-mt-20">
      <Heading className="m-0 rounded-[inherit]">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          onClick={onToggle}
          className={cn(
            'flex w-full items-center gap-3 rounded-[inherit] px-[20px] py-4 text-left transition-colors hover:bg-nw-paper focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-nw-violet max-sm:px-[14px]',
            open && 'rounded-b-none',
          )}
        >
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] leading-[22px] font-semibold text-nw-ink">
              {title}
            </span>
            {!open && about && (
              <span className="line-clamp-1 text-[13px] font-normal text-nw-text-3">{about}</span>
            )}
          </span>
          {mark}
          {gaps !== undefined && (
            <DsPill tone={gaps > 0 ? 'warn' : 'ok'} className="shrink-0">
              {gaps > 0 ? `${gaps} open` : 'Complete'}
            </DsPill>
          )}
          <ChevronDown
            aria-hidden="true"
            className={cn(
              'size-4 shrink-0 text-nw-text-3 transition-transform',
              open && 'rotate-180',
            )}
          />
        </button>
      </Heading>
      {open && (
        <div
          id={`${id}-body`}
          className="grid gap-5 border-t border-nw-line-soft px-[20px] py-5 max-sm:px-[14px]"
        >
          {children}
        </div>
      )}
    </DsCard>
  );
}
