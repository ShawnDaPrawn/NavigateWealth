import { Badge } from '../../../../../ui/badge';
import { cn } from '../../../../../ui/utils';
import type { PortalJobPolicyItem } from '../../types';
import { artifactStatusClassNames } from './portalHelpers';

// Keep the single-document fallback for older jobs. New jobs record a
// separate result for each document, and a success can coexist with failures.
export function PolicyDocuments({
  item,
  requested,
}: {
  item: PortalJobPolicyItem;
  requested: boolean;
}) {
  return (
    <>
      {' '}
      {item.artifactStatuses?.length ? (
        item.artifactStatuses.map((artifact, index) => (
          <div key={artifact.id + ':' + index} className="mb-1">
            <span className="mr-1">{artifact.label}</span>
            <Badge
              variant="outline"
              className={cn('capitalize', artifactStatusClassNames[artifact.status])}
            >
              {artifact.status.replace(/_/g, ' ')}
            </Badge>
            {artifact.fileName && (
              <div
                className="mt-1 max-w-[180px] truncate text-xs text-gray-500"
                title={artifact.fileName}
              >
                {artifact.fileName}
              </div>
            )}
            {artifact.error && (
              <div className="mt-1 max-w-[220px] text-xs text-red-700">{artifact.error}</div>
            )}
          </div>
        ))
      ) : item.documentAttached ? (
        <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">
          Attached
        </Badge>
      ) : requested ? (
        <span className="text-xs text-amber-700">Not attached</span>
      ) : (
        <span className="text-xs text-gray-400">-</span>
      )}
      {!item.artifactStatuses?.length && item.documentFileName && (
        <div
          className="mt-1 max-w-[180px] truncate text-xs text-gray-500"
          title={item.documentFileName}
        >
          {item.documentFileName}
        </div>
      )}
    </>
  );
}
