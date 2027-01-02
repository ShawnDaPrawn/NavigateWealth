/** The top of a record: who it is for, where it stands, and what can be done with it. */
import type { ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { formatDay, SA_TIME } from '../../../../../shared/formatting/format';
import { recordReference, type AdviceRecord } from '../../../../../shared/advice-records/record';
import type { SigningState } from '../../../../../shared/advice-records/signing';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import { DsButton } from '../../../layout/page';
import { namesLine } from './namesLine';
import { StandPill } from './StandPill';

export interface MenuAction {
  label: string;
  onSelect: () => void;
  destructive?: boolean;
}

export function RecordHeader({
  record,
  adviserName,
  signing,
  saved,
  actions,
  menu,
}: {
  record: AdviceRecord;
  adviserName: string;
  signing?: SigningState | null;
  /** "Saved", "Saving". */
  saved?: string;
  actions: ReactNode;
  menu: MenuAction[];
}) {
  const final = record.status === 'final';
  const byline = [
    recordReference(record.number),
    `Version ${record.version}`,
    adviserName,
    final && record.finalisedAt ? `Finished ${formatDay(record.finalisedAt, SA_TIME)}` : '',
  ];
  return (
    <div className="relative flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
      <div className="grid min-w-0 justify-items-start gap-2">
        <div className="flex items-center gap-3">
          <StandPill status={record.status} signing={signing} />
          {saved && (
            <span className="text-[13px] text-nw-text-3" role="status">
              {saved}
            </span>
          )}
        </div>
        <h1 className="pr-12 text-[26px] leading-tight font-semibold tracking-tight [overflow-wrap:anywhere] text-nw-ink lg:pr-0">
          {namesLine(record.clientNames)}
        </h1>
        <p className="m-0 text-sm [overflow-wrap:anywhere] text-nw-text-3">
          {byline.filter(Boolean).join(' · ')}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end">
        {actions}
        {/* On a phone it sits top right: the buttons fill the width. */}
        {menu.length > 0 && (
          <div className="max-lg:absolute max-lg:-top-1 max-lg:right-0">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <DsButton variant="ghost" aria-label="More actions" className="px-2.5">
                  <MoreHorizontal aria-hidden="true" />
                </DsButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {menu.map(({ label, onSelect, destructive }) => (
                  <DropdownMenuItem
                    key={label}
                    onSelect={onSelect}
                    className={
                      destructive ? 'text-red-600 focus:bg-red-50 focus:text-red-700' : undefined
                    }
                  >
                    {label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>
    </div>
  );
}
