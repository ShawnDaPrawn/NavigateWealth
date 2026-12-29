/**
 * What was changed in a colleague's access, when and by whom, newest first.
 * Stands at the bottom of their Permissions tab.
 */
import type { ElementType, ReactNode } from 'react';
import { History, KeyRound, ShieldMinus, ShieldPlus } from 'lucide-react';
import { Badge } from '../../../../ui/badge';
import { Button } from '../../../../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../../../ui/card';
import { Skeleton } from '../../../../ui/skeleton';
import { cn } from '../../../../ui/utils';
import { moduleConfig } from '../../../layout/config';
import type { AdminModule } from '../../../layout/types';
import { formatDayTime } from '../../../../../shared/formatting/format';
import type { PermissionChange } from '../api';
import { MODULE_CAPABILITIES } from '../constants';
import { usePermissionAudit, usePersonnel } from '../hooks';

const CHANGES: Record<
  PermissionChange['type'],
  { icon: ElementType; color: string; words: (what: string, action: string) => string }
> = {
  access_granted: {
    icon: ShieldPlus,
    color: 'text-green-700 bg-green-50',
    words: (what) => `${what} switched on`,
  },
  access_revoked: {
    icon: ShieldMinus,
    color: 'text-red-700 bg-red-50',
    words: (what) => `${what} switched off`,
  },
  capability_added: {
    icon: KeyRound,
    color: 'text-blue-700 bg-blue-50',
    words: (what, action) => `${what}: ${action} allowed`,
  },
  capability_removed: {
    icon: KeyRound,
    color: 'text-orange-700 bg-orange-50',
    words: (what, action) => `${what}: ${action} taken away`,
  },
};

/** "Calendar switched on", "Clients: Export allowed". */
function changeInWords({ module, type, capability }: PermissionChange): string {
  const what = moduleConfig[module as AdminModule]?.label ?? module;
  const action =
    MODULE_CAPABILITIES[module as AdminModule]?.find(({ key }) => key === capability)?.label ??
    capability ??
    '';
  return CHANGES[type].words(what, action);
}

function HistoryCard({ children, count }: { children: ReactNode; count?: number }) {
  return (
    <Card className="border-dashed">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <History className="h-4 w-4" aria-hidden="true" />
          Permission History
          {count ? (
            <Badge variant="secondary" className="ml-auto text-[11px]">
              {count === 1 ? '1 change' : `${count} changes`}
            </Badge>
          ) : null}
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

interface PermissionAuditTrailProps {
  personnelId: string;
  enabled?: boolean;
}

export function PermissionAuditTrail({ personnelId, enabled = true }: PermissionAuditTrailProps) {
  const {
    data: entries = [],
    isLoading,
    isError,
    refetch,
  } = usePermissionAudit(personnelId, enabled);
  const { data: team } = usePersonnel();
  const nameOf = (id: string) => {
    const person = team?.find((member) => member.id === id);
    if (!person) return team ? 'somebody who is no longer on the team' : '';
    return `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim() || person.email;
  };

  if (isLoading) {
    return (
      <HistoryCard>
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-10" />
          ))}
        </div>
      </HistoryCard>
    );
  }

  if (entries.length === 0) {
    return (
      <HistoryCard>
        {isError ? (
          <div role="alert" className="flex items-center justify-center gap-3 py-2 text-xs">
            The permission history did not load.
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <p className="py-4 text-center text-xs text-muted-foreground">
            No permission changes have been recorded yet.
          </p>
        )}
      </HistoryCard>
    );
  }

  return (
    <HistoryCard count={entries.length}>
      <ol className="relative">
        <span className="absolute bottom-0 left-[11px] top-0 w-px bg-gray-200" aria-hidden="true" />
        {entries.map((entry) => {
          const name = nameOf(entry.changedByPersonnelId);
          return (
            <li key={entry.id} className="relative space-y-1.5 pb-4 pl-8 last:pb-0">
              <span
                className="absolute left-1.5 top-1 z-10 h-[13px] w-[13px] rounded-full border-2 border-purple-300 bg-white"
                aria-hidden="true"
              />
              <p className="text-xs text-muted-foreground">
                {formatDayTime(entry.timestamp)}
                {name && ` by ${name}`}
              </p>
              <ul className="flex flex-wrap gap-1">
                {entry.changes.map((change) => {
                  const { icon: Icon, color } = CHANGES[change.type];
                  return (
                    <li
                      key={`${change.module}-${change.type}-${change.capability ?? ''}`}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
                        color,
                      )}
                    >
                      <Icon className="h-3 w-3" aria-hidden="true" />
                      {changeInWords(change)}
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ol>
    </HistoryCard>
  );
}
