import { Link } from 'react-router';
import { APIError } from '../../../../../utils/api/client';
import { Skeleton } from '../../../../ui/skeleton';
import { DsButton, DsMeta, DsSection } from '../../../layout/page';
import { STATUS_DISPLAY_LABELS } from '../constants';
import { useClientTasks } from '../hooks/useTaskClient';
import { taskAddress } from '../taskLink';

export function ClientTasks({ clientId }: { clientId: string }) {
  const query = useClientTasks(clientId);
  if (!query || (query.error instanceof APIError && [403, 404].includes(query.error.statusCode)))
    return null;
  if (query.isError)
    return (
      <div role="alert">
        Could not load linked tasks.{' '}
        <DsButton size="sm" onClick={() => void query.refetch()}>
          Retry tasks
        </DsButton>
      </div>
    );
  if (!query.data) return <Skeleton className="h-12" aria-label="Loading linked tasks" />;
  const { tasks, more } = query.data;
  return (
    <DsSection title="Linked tasks" className="min-w-0 text-sm [overflow-wrap:anywhere]">
      {!tasks.length && <DsMeta>No linked tasks.</DsMeta>}
      <ul className="max-h-64 divide-y divide-nw-line overflow-y-auto">
        {tasks.map(({ id, title, status }) => (
          <li key={id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <Link
              className="min-w-0 flex-1 basis-48 font-medium text-nw-violet hover:underline"
              to={'?' + taskAddress(id)}
            >
              {title}
            </Link>
            <DsMeta>{STATUS_DISPLAY_LABELS[status]}</DsMeta>
          </li>
        ))}
      </ul>
      {more && <DsMeta>Showing the 50 most recently linked tasks.</DsMeta>}
    </DsSection>
  );
}
