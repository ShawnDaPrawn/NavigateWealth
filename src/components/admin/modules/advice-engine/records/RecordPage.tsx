/** One Record of Advice, a page with its own address (?record=<id>). */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { recordReference } from '../../../../../shared/advice-records/record';
import {
  adviceRecordsApi,
  AdviceRecordsApiError,
  type ShownRecord,
} from '../../../../../utils/advice-records/adviceRecordsApi';
import { saveFile } from '../../../../../utils/platform/saveFile';
import { adviceEngineKeys } from '../../../../../utils/queryKeys';
import { Skeleton } from '../../../../ui/skeleton';
import { DsPage, ErrorState } from '../../../layout/page';
import { BackLink } from '../../../layout/page/FilterControls';
import { DraftRecord } from './DraftRecord';
import { FinishedRecord } from './FinishedRecord';
import { namesLine } from './namesLine';

const MISSING = 404;

function Opened({
  first,
  writeNow,
  onOpen,
  onClose,
}: {
  first: ShownRecord;
  writeNow: boolean;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [shown, setShown] = useState(first);
  /** Goes up when the draft has to start again from what the server has. */
  const [loaded, setLoaded] = useState(0);
  const { record } = shown;

  const listChanged = () =>
    void client.invalidateQueries({ queryKey: adviceEngineKeys.records.lists() });
  const replace = (next: ShownRecord) => {
    setShown(next);
    setLoaded((now) => now + 1);
    listChanged();
  };
  const leaveTo = (go: () => void) => () => {
    listChanged();
    go();
  };
  const download = async () => {
    const draft = record.status === 'draft' ? ' draft' : '';
    const name = `${recordReference(record.number)} ${namesLine(record.clientNames)}${draft}.pdf`;
    saveFile(await adviceRecordsApi.pdf(record.id), name);
  };

  return record.status === 'final' ? (
    <FinishedRecord
      shown={shown}
      onShown={replace}
      onDownload={download}
      onOpen={onOpen}
      onClose={leaveTo(onClose)}
    />
  ) : (
    <DraftRecord
      key={loaded}
      shown={shown}
      writeNow={writeNow && loaded === 0}
      onShown={replace}
      onDownload={download}
      onDeleted={leaveTo(onClose)}
      onClose={leaveTo(onClose)}
    />
  );
}

export function RecordPage({
  id,
  writeNow,
  onOpen,
  onClose,
}: {
  id: string;
  writeNow: boolean;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  // Read anew each time it is opened, also after a reload: the page keeps its
  // own copy from there on.
  const record = useQuery({
    queryKey: adviceEngineKeys.records.record(id),
    queryFn: () => adviceRecordsApi.get(id),
    ...{ gcTime: 0, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false },
    meta: { persist: false },
    retry: (tries, error) =>
      tries < 2 && !(error instanceof AdviceRecordsApiError && error.status === MISSING),
  });
  if (record.data) {
    return <Opened first={record.data} writeNow={writeNow} onOpen={onOpen} onClose={onClose} />;
  }
  return (
    <DsPage>
      <BackLink label="Back to records" onClick={onClose} />
      {record.isError ? (
        <ErrorState
          title={
            record.error instanceof AdviceRecordsApiError && record.error.status === MISSING
              ? 'This record does not exist, or you do not have access to it'
              : 'The record did not load'
          }
          details={record.error.message}
          onRetry={() => void record.refetch()}
        />
      ) : (
        <div className="grid gap-4" aria-label="Loading the record" role="status">
          <Skeleton className="h-16 max-w-md" />
          <Skeleton className="h-64" />
        </div>
      )}
    </DsPage>
  );
}
