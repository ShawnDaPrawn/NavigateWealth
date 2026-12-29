import type { ReactNode } from 'react';
import { Skeleton } from '../../../../ui/skeleton';
import type { AdminModule } from '../../../layout/types';
import { DsCard, DsCardBody } from '../../../layout/page';
import { useCurrentUserPermissions } from '../../personnel/shell';

/**
 * A card of another module: left out for somebody who cannot open the module,
 * and a placeholder until that is known. The card reads the module's data as
 * soon as it is drawn, which the server refuses to those without access.
 */
export function ModuleCard({ module, children }: { module: AdminModule; children: ReactNode }) {
  const { can, isLoading } = useCurrentUserPermissions();
  if (!can(module)) return null;
  if (!isLoading) return <>{children}</>;
  return (
    <DsCard aria-busy="true">
      <DsCardBody className="space-y-3">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-4 w-2/3" />
      </DsCardBody>
    </DsCard>
  );
}
