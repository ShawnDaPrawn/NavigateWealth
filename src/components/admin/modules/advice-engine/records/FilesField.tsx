/** Files the record is made from: drop them in or choose them, and take one out again. */
import { useId, useRef, useState } from 'react';
import { FileText, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { formatFileSize } from '../../../../../shared/formatting/format';
import { cn } from '../../../../ui/utils';
import { SOURCE_ACCEPT, sourceProblem } from './sourceFile';

export interface ListedFile {
  key: string;
  name: string;
  bytes: number;
  /** Said beside it: "No text in it". */
  remark?: string;
  onOpen?: () => void;
  /** Left out where it stays. */
  onRemove?: () => void;
}

export function FilesField({
  files,
  onAdd,
  busy,
}: {
  files: ListedFile[];
  /** Left out where no more can be added. */
  onAdd?: (files: File[]) => void;
  /** Said in place of the invitation while files are on their way. */
  busy?: string;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const id = useId();

  const take = (chosen: FileList | null) => {
    const list = [...(chosen ?? [])];
    for (const problem of list.map(sourceProblem)) if (problem) toast.error(problem);
    const good = list.filter((file) => !sourceProblem(file));
    if (good.length > 0) onAdd?.(good);
  };

  return (
    <div className="grid gap-2">
      {onAdd && (
        <label
          htmlFor={id}
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setOver(false);
            if (!busy) take(event.dataTransfer.files);
          }}
          className={cn(
            'flex cursor-pointer items-center gap-3 rounded-[6px] border border-dashed border-nw-line-heavy px-4 py-3.5 text-sm text-nw-text-2 transition-colors hover:border-nw-violet hover:bg-nw-violet-tint',
            'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-nw-violet',
            over && 'border-nw-violet bg-nw-violet-tint',
          )}
        >
          <Upload className="size-5 shrink-0 text-nw-violet" aria-hidden="true" />
          <span className="min-w-0" aria-live="polite">
            {busy || (
              <>
                <span className="font-semibold text-nw-ink">Add files</span> PDF, Word or a picture,
                up to 15 MB each
              </>
            )}
          </span>
          <input
            ref={field}
            id={id}
            type="file"
            multiple
            accept={SOURCE_ACCEPT}
            disabled={!!busy}
            className="sr-only"
            onChange={(event) => {
              take(event.target.files);
              // Let the same file be chosen again.
              event.target.value = '';
            }}
          />
        </label>
      )}
      {files.length > 0 && (
        <ul aria-label="Files" className="m-0 grid list-none gap-1 p-0">
          {files.map(({ key, name, bytes, remark, onOpen, onRemove }) => (
            <li key={key} className="flex min-h-10 items-center gap-2.5 text-sm">
              <FileText className="size-4 shrink-0 text-nw-text-3" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                {onOpen ? (
                  <button
                    type="button"
                    onClick={onOpen}
                    className="max-w-full text-left font-medium [overflow-wrap:anywhere] text-nw-violet underline-offset-2 hover:underline"
                  >
                    {name}
                  </button>
                ) : (
                  <span className="font-medium [overflow-wrap:anywhere] text-nw-ink">{name}</span>
                )}
                <span className="block text-[12.5px] text-nw-text-3">
                  {[formatFileSize(bytes), remark].filter(Boolean).join(' · ')}
                </span>
              </span>
              {onRemove && (
                <button
                  type="button"
                  aria-label={`Remove ${name}`}
                  onClick={onRemove}
                  className="grid size-10 shrink-0 place-items-center rounded-[4px] text-nw-text-3 transition-colors hover:bg-nw-paper-2 hover:text-nw-ink"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
