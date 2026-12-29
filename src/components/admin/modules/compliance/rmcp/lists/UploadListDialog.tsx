/** Replace a screening list with a new file, then offer to screen everyone against it. */
import { useState } from 'react';
import { Button } from '../../../../../ui/button';
import { Input } from '../../../../../ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../ui/dialog';
import type { StoredList } from '../../../../../../shared/compliance';
import { complianceApi, errorText, type ListUpload } from '../../api';
import { formatDate, today } from '../../format';
import { useComplianceMutation } from '../../hooks';
import { Facts, Field } from '../../parts';
import { count } from './listHelpers';
import { RescreenPanel } from './RescreenPanel';

/** What the reader calls each kind of file, in words. */
const FORMATS: Record<string, string> = {
  'un-xml': 'XML, in the UN’s format',
  'ofac-csv': 'CSV, in OFAC’s format',
  csv: 'CSV',
  json: 'JSON',
};

export function UploadListDialog({ list, onClose }: { list: StoredList; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [versionDate, setVersionDate] = useState(today());
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const [result, setResult] = useState<ListUpload | null>(null);
  const upload = useComplianceMutation((input: { file: File; versionDate: string }) =>
    complianceApi.uploadList(list.id, input.file, input.versionDate, setProgress),
  );

  const before = list.versionDate
    ? `Current version: ${formatDate(list.versionDate)}, ${count(list.entries)} entries.`
    : 'This list has never been loaded.';

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {result ? `${list.name} replaced` : `Upload a new version of ${list.name}`}
          </DialogTitle>
          <DialogDescription>
            {result
              ? 'The file replaced every entry on the list.'
              : `${before} The new file replaces every entry on the list.`}
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="grid gap-4">
            <Facts
              items={[
                { label: 'Read as', value: FORMATS[result.format] ?? result.format },
                { label: 'Entries on the list now', value: count(result.list.entries) },
                { label: 'Added', value: count(result.added) },
                { label: 'Removed', value: count(result.removed) },
                { label: 'Rows skipped', value: count(result.skipped) },
                { label: 'List date', value: formatDate(result.list.versionDate) },
              ]}
            />
            {result.skipped > 0 && (
              <p className="text-[13px] text-nw-text-3">
                Skipped rows had no name. Check the file if the number is higher than you expect.
              </p>
            )}
            <RescreenPanel listId={list.id} listName={list.name} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Close
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!file) {
                setError('Choose the file to upload.');
                return;
              }
              setError('');
              setProgress('Reading the file');
              upload.mutate(
                { file, versionDate },
                { onSuccess: setResult, onError: (err) => setError(errorText(err)) },
              );
            }}
          >
            <Field
              label="List file"
              htmlFor="list-file"
              hint="CSV, XML or JSON, up to 40 MB."
              error={error}
            >
              <Input
                id="list-file"
                type="file"
                accept=".csv,.xml,.json,text/csv,application/xml,text/xml,application/json"
                onClick={(e) => {
                  // A browser stays silent when the file it holds is chosen again,
                  // also when it was corrected and saved under its old name.
                  e.currentTarget.value = '';
                  setFile(null);
                }}
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setError('');
                }}
              />
            </Field>
            <div className="rounded-md border border-nw-line-soft bg-nw-paper-2 p-3 text-[13px] text-nw-text-2">
              <p className="font-semibold text-nw-ink">Files that can be read</p>
              <ul className="mt-1 list-disc pl-5">
                <li>The UN Security Council consolidated list, as XML</li>
                <li>The OFAC SDN list, as CSV</li>
                <li>Any CSV with a column called name</li>
                <li>A JSON array of entries, each with a name</li>
              </ul>
            </div>
            <Field
              label="Date the list was published"
              hint="The list’s own date, not today’s, if they differ."
              htmlFor="list-date"
            >
              <Input
                id="list-date"
                type="date"
                value={versionDate}
                max={today()}
                onChange={(e) => setVersionDate(e.target.value)}
              />
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={upload.isPending}>
                {upload.isPending ? progress || 'Reading the file' : 'Replace the list'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
