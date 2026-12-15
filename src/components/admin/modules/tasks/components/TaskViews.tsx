import { ChevronDown } from 'lucide-react';
import { DsButton, DsSegmented } from '../../../layout/page';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import { TASK_VIEWS, type getOwnerWorkload } from '../taskOwnership';

export function TaskViews({
  scope,
  onChange,
  owners,
}: {
  scope: string;
  onChange: (value: string) => void;
  owners: ReturnType<typeof getOwnerWorkload>;
}) {
  const current = scope.startsWith('owner-') ? owners.get(scope.slice(6)) : undefined;
  return (
    <div className="ds-toolbar">
      <DsSegmented label="Task ownership" value={scope} onChange={onChange} options={TASK_VIEWS} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <DsButton className="!h-auto min-h-10 max-w-full !whitespace-normal py-1">
            <span className="min-w-0 break-words">
              {current ? 'Owner · ' + current.name : 'Workload by owner'}
            </span>
            <ChevronDown aria-hidden="true" />
          </DsButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-80 w-64 overflow-y-auto">
          {Array.from(owners, ([id, owner]) => (
            <DropdownMenuItem
              key={id}
              aria-label={`${owner.name} ${owner.open} open`}
              onSelect={() => onChange('owner-' + id)}
              className="gap-3"
            >
              <span className="min-w-0 flex-1 break-words">{owner.name}</span>
              <span className="ds-meta tabular-nums">{owner.open} open</span>
            </DropdownMenuItem>
          ))}
          {!owners.size && <DropdownMenuItem disabled>No eligible owners</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
