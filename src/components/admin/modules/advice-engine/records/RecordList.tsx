/** Every Record of Advice the colleague may see, the last changed first. */
import { useState } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, MoreHorizontal, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { formatDay, SA_TIME } from '../../../../../shared/formatting/format';
import {
  recordReference,
  type AdviceRecordSummary,
} from '../../../../../shared/advice-records/record';
import { useDebouncedValue } from '../../../../../shared/hooks/useDebouncedValue';
import { adviceRecordsApi } from '../../../../../utils/advice-records/adviceRecordsApi';
import { adviceEngineKeys } from '../../../../../utils/queryKeys';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import { Skeleton } from '../../../../ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table';
import { DsButton, DsCard, DsPill, DsState, ErrorState, useConfirm } from '../../../layout/page';
import { namesLine } from './namesLine';

function StatusPill({ status }: Pick<AdviceRecordSummary, 'status'>) {
  return status === 'final' ? (
    <DsPill tone="ok">Finished</DsPill>
  ) : (
    <DsPill tone="info">Draft</DsPill>
  );
}

function Row({
  record,
  onOpen,
  onDelete,
}: {
  record: AdviceRecordSummary;
  onOpen: () => void;
  onDelete?: () => void;
}) {
  const reference = [
    recordReference(record.number),
    record.version > 1 ? `version ${record.version}` : '',
  ]
    .filter(Boolean)
    .join(', ');
  const names = namesLine(record.clientNames);
  const changed = formatDay(record.updatedAt, SA_TIME);
  return (
    <TableRow className="cursor-pointer align-top" onClick={onOpen}>
      <TableCell className="whitespace-normal">
        <button
          type="button"
          className="block text-left max-sm:min-h-11"
          onClick={(event) => {
            event.stopPropagation();
            onOpen();
          }}
        >
          <span className="block font-semibold text-nw-ink">{names}</span>
          <span className="block text-[13px] text-nw-text-3">{reference}</span>
        </button>
        {/* On a phone the other columns fold under the name. */}
        <div className="mt-1.5 grid justify-items-start gap-1.5 text-[13px] text-nw-text-3 md:hidden">
          <span>{record.topics.join(', ')}</span>
          <span className="flex flex-wrap items-center gap-2">
            <StatusPill status={record.status} />
            {changed}
          </span>
        </div>
      </TableCell>
      <TableCell className="hidden whitespace-normal md:table-cell">
        {record.topics.join(', ')}
      </TableCell>
      <TableCell className="hidden md:table-cell">
        <StatusPill status={record.status} />
      </TableCell>
      <TableCell className="hidden whitespace-normal lg:table-cell">{record.adviserName}</TableCell>
      <TableCell className="hidden md:table-cell">{changed}</TableCell>
      <TableCell className="w-12 text-right" onClick={(event) => event.stopPropagation()}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`Actions for ${reference}`}
              className="inline-grid size-11 place-items-center rounded-[4px] text-nw-text-2 transition-colors hover:bg-nw-paper-2 hover:text-nw-ink sm:size-8"
            >
              <MoreHorizontal className="size-4" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onOpen}>Open</DropdownMenuItem>
            {onDelete && (
              <DropdownMenuItem
                className="text-red-600 focus:bg-red-50 focus:text-red-700"
                onSelect={onDelete}
              >
                Delete draft
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </TableCell>
    </TableRow>
  );
}

export function RecordList({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const client = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();
  const [query, setQuery] = useState('');
  const q = useDebouncedValue(query.trim(), 300);
  const pages = useInfiniteQuery({
    queryKey: adviceEngineKeys.records.list(q),
    queryFn: ({ pageParam }) => adviceRecordsApi.list({ q, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, all) =>
      last.more ? all.reduce((sum, { items }) => sum + items.length, 0) : undefined,
    placeholderData: (before) => before,
  });
  const records = pages.data?.pages.flatMap(({ items }) => items) ?? [];

  const remove = async (record: AdviceRecordSummary) => {
    const ok = await confirm({
      title: `Delete this draft for ${namesLine(record.clientNames)}?`,
      description: 'The draft and the files on it are deleted. This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    try {
      await adviceRecordsApi.remove(record.id);
      toast.success('Draft deleted');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The draft was not deleted.');
    }
    await client.invalidateQueries({ queryKey: adviceEngineKeys.records.lists() });
  };

  const newButton = (
    <DsButton variant="primary" onClick={onNew}>
      <Plus aria-hidden="true" />
      New record
    </DsButton>
  );

  if (pages.isError && !pages.data) {
    return (
      <ErrorState
        title="The records did not load"
        details={pages.error.message}
        onRetry={() => void pages.refetch()}
      />
    );
  }
  const empty = !!pages.data && records.length === 0;
  return (
    <DsCard>
      <div className="ds-toolbar">
        <input
          type="search"
          aria-label="Search records"
          placeholder="Search by client or reference"
          className="ds-input max-sm:w-full"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <span className="grow" />
        {newButton}
      </div>
      {!pages.data ? (
        <div className="grid gap-2 p-5" role="status" aria-label="Loading the records">
          {Array.from({ length: 5 }, (_, at) => (
            <Skeleton key={at} className="h-12" />
          ))}
        </div>
      ) : empty ? (
        <DsState icon={<FileText />} title={q ? 'No record matches' : 'No Records of Advice yet'} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Client</TableHead>
              <TableHead className="hidden md:table-cell">Advice</TableHead>
              <TableHead className="hidden md:table-cell">Status</TableHead>
              <TableHead className="hidden lg:table-cell">Adviser</TableHead>
              <TableHead className="hidden md:table-cell">Changed</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {records.map((record) => (
              <Row
                key={record.id}
                record={record}
                onOpen={() => onOpen(record.id)}
                onDelete={record.status === 'draft' ? () => void remove(record) : undefined}
              />
            ))}
          </TableBody>
        </Table>
      )}
      {pages.hasNextPage && (
        <div className="flex justify-center border-t border-nw-line-soft p-3">
          <DsButton
            size="sm"
            disabled={pages.isFetchingNextPage}
            onClick={() => void pages.fetchNextPage()}
          >
            {pages.isFetchingNextPage ? 'Loading' : 'Show more'}
          </DsButton>
        </div>
      )}
      {confirmDialog}
    </DsCard>
  );
}
