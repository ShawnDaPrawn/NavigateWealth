/**
 * The document as the client gets it, drawn from the PDF itself. While a newer
 * one is drawn the last one stays in its place, so the page does not blink each
 * time a change is saved.
 */
import { lazy, Suspense, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { adviceRecordsApi } from '../../../../../utils/advice-records/adviceRecordsApi';
import { adviceEngineKeys } from '../../../../../utils/queryKeys';
import type { DrawState } from '../../../../shared/pdf/PdfPreview';
import { cn } from '../../../../ui/utils';
import { Skeleton } from '../../../../ui/skeleton';
import { ErrorState } from '../../../layout/page';

// pdf.js is large, and the list of records does not need it.
const PdfPreview = lazy(() =>
  import('../../../../shared/pdf/PdfPreview').then((m) => ({ default: m.PdfPreview })),
);

const Loading = () => (
  <Skeleton className="aspect-[210/297] w-full" aria-label="Loading the document" />
);

interface Drawn {
  revision: number;
  bytes: Uint8Array;
}

export function RecordPreview({
  id,
  revision,
  title,
}: {
  id: string;
  /** Goes up with every save; a new one is a new document. */
  revision: number;
  title: string;
}) {
  const pdf = useQuery({
    queryKey: adviceEngineKeys.records.pdf(id, revision),
    queryFn: async (): Promise<Drawn> => ({
      revision,
      bytes: new Uint8Array(await (await adviceRecordsApi.pdf(id)).arrayBuffer()),
    }),
    staleTime: Infinity,
    gcTime: 60_000,
  });
  /** What is shown, and after it the newer one that is still being drawn. */
  const [drawings, setDrawings] = useState<Drawn[]>([]);

  useEffect(() => {
    const newest = pdf.data;
    if (!newest) return;
    setDrawings(([shown]) =>
      shown && shown.revision !== newest.revision ? [shown, newest] : [newest],
    );
  }, [pdf.data]);

  const drawn = (revisionDrawn: number) => (state: DrawState) => {
    if (state === 'drawing') return;
    setDrawings((list) =>
      list.length > 1 && list[1].revision === revisionDrawn ? list.slice(1) : list,
    );
  };

  if (drawings.length === 0) {
    return pdf.isError ? (
      <ErrorState
        title="The document did not load"
        details={pdf.error.message}
        onRetry={() => void pdf.refetch()}
      />
    ) : (
      <Loading />
    );
  }
  return (
    <Suspense fallback={<Loading />}>
      {drawings.map((one, at) => (
        <div key={one.revision} className={cn(at > 0 && 'hidden')}>
          <PdfPreview bytes={one.bytes} title={title} onStateChange={drawn(one.revision)} />
        </div>
      ))}
    </Suspense>
  );
}
