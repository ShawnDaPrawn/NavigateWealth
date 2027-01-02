/** What the record is made from: the files and the adviser's own notes, and the assistant. */
import { useState } from 'react';
import { toast } from 'sonner';
import type { AdviceRecordContent } from '../../../../../shared/advice-records/record';
import {
  adviceRecordsApi,
  type RecordFile,
  type ShownRecord,
} from '../../../../../utils/advice-records/adviceRecordsApi';
import { saveFile } from '../../../../../utils/platform/saveFile';
import { DsButton, DsCard, DsCardBody, DsCardHead } from '../../../layout/page';
import { TextField } from './fields';
import { FilesField } from './FilesField';
import { readSource } from './sourceFile';
import type { ContentChange } from './useRecordDraft';

const NO_TEXT = 'No text in it, so the assistant cannot read it';

const said = (error: unknown) =>
  error instanceof Error ? error.message : 'That did not work. Try again.';

export function SourcesCard({
  recordId,
  content,
  files,
  onFiles,
  onChange,
  onWrite,
  busy,
}: {
  recordId: string;
  content: AdviceRecordContent;
  files: RecordFile[];
  onFiles: (files: RecordFile[]) => void;
  /** Left out for a finished record. */
  onChange?: (change: ContentChange) => void;
  onWrite?: () => void;
  busy: boolean;
}) {
  const [adding, setAdding] = useState('');

  const during = async (work: () => Promise<ShownRecord>) => {
    try {
      onFiles((await work()).files);
    } catch (error) {
      toast.error(said(error));
    }
  };
  const add = async (chosen: File[]) => {
    for (const [at, one] of chosen.entries()) {
      setAdding(
        chosen.length > 1 ? `Adding file ${at + 1} of ${chosen.length}` : 'Adding the file',
      );
      await during(async () => {
        const { file, text } = await readSource(one);
        return adviceRecordsApi.addFile(recordId, file, text);
      });
    }
    setAdding('');
  };
  const open = async ({ id, name }: RecordFile) => {
    try {
      saveFile(await adviceRecordsApi.file(recordId, id), name);
    } catch (error) {
      toast.error(said(error));
    }
  };

  const title = onChange ? 'Files and notes' : 'Files';

  return (
    <DsCard aria-label={title}>
      <DsCardHead
        title={title}
        actions={
          onWrite && (
            <DsButton size="sm" disabled={busy || !!adding} onClick={onWrite}>
              Fill in what is empty
            </DsButton>
          )
        }
      />
      <DsCardBody className="grid gap-4">
        <FilesField
          onAdd={onChange && ((chosen) => void add(chosen))}
          busy={adding}
          files={files.map((file) => ({
            key: file.id,
            ...{ name: file.name, bytes: file.bytes },
            remark: file.read ? undefined : NO_TEXT,
            onOpen: () => void open(file),
            onRemove:
              file.removable && onChange
                ? () => void during(() => adviceRecordsApi.removeFile(recordId, file.id))
                : undefined,
          }))}
        />
        {!onChange && files.length === 0 && (
          <p className="m-0 text-sm text-nw-text-2">No files were added.</p>
        )}
        {onChange && (
          <TextField
            label="Your notes, for the assistant only"
            value={content.notes}
            onChange={(notes) => onChange((now) => ({ ...now, notes }))}
          />
        )}
      </DsCardBody>
    </DsCard>
  );
}
