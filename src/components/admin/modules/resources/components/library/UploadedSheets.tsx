/**
 * An uploaded form among several opened together: its pages as printed sheets,
 * blank or filled on the server from the chosen client, so it downloads in the
 * same PDF as the forms built here.
 *
 * It says when every page is drawn (or could not be): until then a download
 * would print the forms without it.
 */
import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ErrorState } from '../../../../layout/page';
import type { FormDefinition } from '../../types';
import type { PickedClient } from './clientRecord';
import { PdfPreview, type DrawState } from '../../../../../shared/pdf/PdfPreview';
import { useUploadedPdf } from './uploadedPdf';

/** A sheet's width, so a note in the stack is as wide as a page. */
const SHEET_WIDTH = { width: '210mm' } as const;

export default function UploadedSheets({
  form,
  client,
  onStateChange,
}: {
  form: FormDefinition;
  client: PickedClient | null;
  onStateChange?: (formId: string, state: DrawState) => void;
}) {
  const { query, bytes, filling, version } = useUploadedPdf(form, client);
  // What the preview last said, and of which bytes: new bytes are not drawn yet.
  const [drawn, setDrawn] = useState<{ bytes?: Uint8Array; state: DrawState }>({
    state: 'drawing',
  });
  const state: DrawState = query.isError
    ? 'failed'
    : !bytes || drawn.bytes !== bytes
      ? 'drawing'
      : drawn.state;

  const reportTo = useRef(onStateChange);
  reportTo.current = onStateChange;
  useEffect(() => {
    reportTo.current?.(form.id, state);
  }, [form.id, state]);

  if (query.isError) {
    return (
      <div style={SHEET_WIDTH}>
        <ErrorState
          title={filling ? `${form.name} could not be filled` : `${form.name} could not load`}
          onRetry={() => void query.refetch()}
          details={query.error instanceof Error ? query.error.message : undefined}
        />
      </div>
    );
  }

  if (!bytes) {
    return (
      <div
        style={SHEET_WIDTH}
        className="flex items-center justify-center gap-2 py-12 text-sm text-nw-text-2"
      >
        <Loader2 className="h-5 w-5 animate-spin text-nw-violet" aria-hidden="true" />
        {filling ? `Filling ${form.name}` : `Opening ${form.name}`}
      </div>
    );
  }

  return (
    <PdfPreview
      key={`${version}:${filling ? client?.id : 'blank'}`}
      bytes={bytes}
      title={form.name}
      sheets
      onStateChange={(next) => setDrawn({ bytes, state: next })}
    />
  );
}
