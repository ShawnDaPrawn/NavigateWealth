import React, { useEffect, useRef, useState } from 'react';
import { Button } from '../../../../ui/button';
import { Tabs } from '../../../../ui/tabs';
import { Notice, SegmentedList, SegmentedTrigger, useUrlState } from '../../../layout/page';
import { Progress } from '../../../../ui/progress';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table';
import { toast } from 'sonner';
import {
  Download,
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  Loader2,
  Trash2,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import { Checkbox } from '../../../../ui/checkbox';
import { api } from '../../../../../utils/api/client';
import {
  downloadResults,
  downloadTemplate,
  MAX_BULK_IMPORT_ROWS,
  readClientFile,
  type ImportResult,
  type ParsedRow,
} from './clientImportFile';
import { formatNumber } from '../../../../../shared/formatting/format';

/** Clients in one request. One client takes about a second, and a long request is cut off. */
const CLIENTS_PER_REQUEST = 25;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
const ROWS_VIEWS = ['all', 'fix'] as const;
type RowsView = (typeof ROWS_VIEWS)[number];

interface BulkImportTabProps {
  onSuccess: () => void;
  onClose: () => void;
}

// ---------------------------------------------------------------------------
// Step indicator
// ---------------------------------------------------------------------------
function StepIndicator({
  number,
  active,
  complete,
}: {
  number: number;
  active: boolean;
  complete: boolean;
}) {
  return (
    <div
      className={`h-7 w-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 transition-colors ${
        complete
          ? 'bg-green-100 text-green-700'
          : active
            ? 'bg-[#6d28d9] text-white'
            : 'bg-gray-100 text-gray-400'
      }`}
    >
      {complete ? <CheckCircle2 className="h-4 w-4" /> : number}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------
export function BulkImportTab({ onSuccess, onClose }: BulkImportTabProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [parsedRows, setParsedRows] = useState<ParsedRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  /**
   * A household book routinely lists two people on one inbox. Off by default,
   * because silently linking duplicates would also swallow the ordinary mistake
   * of importing the same client twice.
   */
  const [linkDuplicateEmails, setLinkDuplicateEmails] = useState(false);
  /** How many of the rows the server has answered for. */
  const [answeredCount, setAnsweredCount] = useState(0);
  const [importResults, setImportResults] = useState<ImportResult[] | null>(null);
  /** Why the import ended before the last row, when it did. */
  const [stoppedBy, setStoppedBy] = useState<string | null>(null);
  const [templateDownloaded, setTemplateDownloaded] = useState(false);
  const [rowsView, setRowsView] = useUrlState<RowsView>('rows', 'all', ROWS_VIEWS);

  const handleDownloadTemplate = () => {
    downloadTemplate();
    setTemplateDownloaded(true);
  };

  const handleDownloadResults = () => {
    downloadResults(importResults ?? []);
    toast.success('Results downloaded');
  };

  const validCount = parsedRows.filter((r) => r.valid).length;
  const invalidCount = parsedRows.filter((r) => !r.valid).length;
  const hasFile = !!fileName;
  const hasPreview = parsedRows.length > 0;

  useEffect(() => {
    if (!isImporting) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isImporting]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Picking the same file again, now corrected, is a change too.
    e.target.value = '';
    if (!file) return;

    if (!/\.xlsx?$/i.test(file.name)) {
      toast.error('Please upload an Excel file (.xlsx)');
      return;
    }

    setFileName(file.name);
    setImportResults(null);
    try {
      const rows = await readClientFile(file);
      setParsedRows(rows);
      if (rows.length === 0) {
        toast.error('No data rows found in the spreadsheet');
      } else {
        toast.success(`Parsed ${rows.length} row(s) from ${file.name}`);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to parse Excel file');
      setParsedRows([]);
    }
  };

  const handleImport = async () => {
    const rows = parsedRows.filter((r) => r.valid);
    if (rows.length === 0) {
      toast.error('No valid rows to import');
      return;
    }

    setIsImporting(true);
    setAnsweredCount(0);
    const results: ImportResult[] = [];
    let answered = 0;
    let stopped: string | null = null;

    while (answered < rows.length && stopped === null) {
      const batch = rows.slice(answered, answered + CLIENTS_PER_REQUEST);
      try {
        const answer = await api.post<{ results: ImportResult[] }>('/admin/onboarding/bulk-add', {
          clients: batch.map((r) => r.data),
          linkDuplicateEmails,
        });
        // The server numbers the rows it was sent; people look in their sheet.
        for (const r of answer.results) {
          results.push({ ...r, row: batch[r.row - 1]?.rowNum ?? r.row });
        }
        answered += batch.length;
        setAnsweredCount(answered);
      } catch (error: unknown) {
        console.error('Bulk import error:', error);
        stopped = error instanceof Error ? error.message : 'Bulk import failed';
      }
    }

    setIsImporting(false);
    if (stopped !== null && answered === 0) {
      // Nothing is known to be added: the file stays open, ready to try again.
      toast.error(stopped);
      return;
    }

    const added = results.filter((r) => r.status === 'success').length;
    const failed = results.filter((r) => r.status === 'failed').length;
    if (added > 0) onSuccess();
    // An import that stopped says so on the page, above its results.
    if (stopped === null) {
      if (added > 0) toast.success(`Successfully imported ${added} of ${rows.length} clients`);
      if (failed > 0) toast.error(`${failed} client(s) failed to import`);
    }

    setStoppedBy(stopped);
    setImportResults([
      ...results,
      // The part that got no answer may have been added in the meantime.
      ...rows.slice(answered).map((r, i) => ({
        row: r.rowNum,
        email: r.data.emailAddress,
        name: `${r.data.firstName} ${r.data.lastName}`,
        status: 'failed' as const,
        error: i < CLIENTS_PER_REQUEST ? 'No answer: may be added already' : 'Not sent',
      })),
    ]);
  };

  const handleClear = () => {
    setParsedRows([]);
    setFileName('');
    setImportResults(null);
    setRowsView('all');
  };

  // =====================================================================
  // RESULTS VIEW
  // =====================================================================
  if (importResults) {
    const succeeded = importResults.filter((r) => r.status === 'success').length;
    const failed = importResults.filter((r) => r.status === 'failed').length;
    const skipped = importResults.filter((r) => r.status === 'skipped').length;

    return (
      <div className="space-y-5">
        {stoppedBy !== null && (
          <Notice kind="error" title="The import stopped before the last row.">
            Import the file again to add the rest: clients who are already added are skipped. What
            went wrong: {stoppedBy}
          </Notice>
        )}
        <section className="rounded-xl border border-nw-line bg-white" aria-label="Import result">
          <div className="flex items-center gap-2.5 border-b border-nw-line-2 px-5 py-4">
            {stoppedBy === null && (
              <CheckCircle2 className="h-5 w-5 text-green-600" aria-hidden="true" />
            )}
            <div>
              <h3 className="text-[15px] font-semibold text-nw-ink">
                {stoppedBy === null ? 'Import complete' : 'Import stopped'}
              </h3>
              <p className="text-sm text-nw-text-3">
                {succeeded} {succeeded === 1 ? 'client' : 'clients'} added
              </p>
            </div>
          </div>
          <div className="grid grid-cols-3 divide-x divide-nw-line-2">
            <ResultFigure label="Imported" value={succeeded} className="text-green-700" />
            <ResultFigure label="Failed" value={failed} className="text-red-700" />
            <ResultFigure
              label="Skipped (duplicates)"
              value={skipped}
              className="text-nw-amber-700"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-nw-line-2 px-5 py-3">
            <p className="text-sm text-nw-text-3">
              Download the results to see each row’s outcome.
            </p>
            <Button variant="outline" size="sm" onClick={handleDownloadResults}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download .xlsx
            </Button>
          </div>
        </section>

        <div className="overflow-hidden rounded-xl border border-nw-line bg-white">
          <div className="max-h-80 overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-14">Row</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Result</TableHead>
                  <TableHead>Application</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {importResults.map((r, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-mono text-xs text-nw-text-3">{r.row}</TableCell>
                    <TableCell className="text-sm font-medium text-nw-ink">{r.name}</TableCell>
                    <TableCell className="text-sm text-nw-text-2">{r.email}</TableCell>
                    <TableCell className="text-sm">
                      {r.status === 'success' && <span className="text-green-700">Imported</span>}
                      {r.status === 'failed' && (
                        <span className="text-red-700">{r.error || 'Failed'}</span>
                      )}
                      {r.status === 'skipped' && (
                        <span className="text-nw-amber-700">
                          {r.error || 'Skipped — email already in use'}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-nw-violet-600">
                      {r.applicationNumber || '—'}
                      {r.signInEmail && (
                        <span
                          className="block text-[10px] font-normal text-nw-text-3"
                          title={`Signs in as ${r.signInEmail}; mail goes to ${r.email}`}
                        >
                          linked: {r.signInEmail}
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>

        <div className="flex justify-end gap-2.5">
          <Button variant="outline" onClick={handleClear}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Import more
          </Button>
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    );
  }

  // =====================================================================
  // UPLOAD FLOW: template → upload → check and import
  // =====================================================================
  const step = hasPreview ? 3 : hasFile ? 2 : templateDownloaded ? 2 : 1;
  const visibleRows = rowsView === 'fix' ? parsedRows.filter((r) => !r.valid) : parsedRows;

  return (
    <div className="space-y-5">
      <ol className="flex flex-wrap items-center gap-3" aria-label="Import steps">
        {[
          { n: 1, label: 'Download template', done: templateDownloaded || hasFile },
          { n: 2, label: 'Upload completed file', done: hasPreview },
          { n: 3, label: 'Check and import', done: false },
        ].map((s, i) => (
          <li key={s.n} className="flex items-center gap-3">
            {i > 0 && <span className="h-px w-8 bg-nw-line" aria-hidden="true" />}
            <span
              className="flex items-center gap-2 text-sm"
              aria-current={step === s.n ? 'step' : undefined}
            >
              <StepIndicator number={s.n} active={step === s.n} complete={s.done} />
              <span className={step === s.n ? 'font-medium text-nw-ink' : 'text-nw-text-2'}>
                {s.label}
              </span>
            </span>
          </li>
        ))}
      </ol>

      {!hasPreview && (
        <div className="grid gap-4 md:grid-cols-2">
          <section className="rounded-xl border border-nw-line bg-white p-5">
            <h3 className="text-[15px] font-semibold text-nw-ink">1. Download the template</h3>
            <p className="mt-1 text-sm text-nw-text-3">
              Pre-formatted Excel file with all supported fields. Required: first name, last name,
              email and cellphone.
            </p>
            <Button variant="outline" size="sm" className="mt-4" onClick={handleDownloadTemplate}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download template
            </Button>
          </section>
          <section className="rounded-xl border border-nw-line bg-white p-5">
            <h3 className="text-[15px] font-semibold text-nw-ink">2. Upload the completed file</h3>
            {fileName ? (
              <p className="mt-1 flex items-center gap-2 text-sm text-green-700">
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                {fileName}
              </p>
            ) : (
              <p className="mt-1 text-sm text-nw-text-3">
                Up to {formatNumber(MAX_BULK_IMPORT_ROWS)} clients per upload, .xlsx files only.
              </p>
            )}
            <Button size="sm" className="mt-4" onClick={() => fileInputRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              {hasFile ? 'Replace file' : 'Upload file'}
            </Button>
          </section>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls"
        className="hidden"
        aria-label="Spreadsheet to import"
        onChange={handleFileChange}
      />

      {hasPreview && (
        <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
          <section className="overflow-hidden rounded-xl border border-nw-line bg-white">
            <div className="flex flex-wrap items-center gap-3 border-b border-nw-line-2 px-4 py-3">
              <FileSpreadsheet className="h-4 w-4 text-green-700" aria-hidden="true" />
              <span className="text-sm font-medium text-nw-ink">{fileName}</span>
              <span className="text-sm text-green-700">{validCount} ready</span>
              {invalidCount > 0 && (
                <span className="text-sm text-red-700">{invalidCount} need fixing</span>
              )}
              <div className="ml-auto flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isImporting}
                >
                  Replace file
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleClear}
                  disabled={isImporting}
                  aria-label="Remove file"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
            <div className="px-4 pt-3">
              <Tabs value={rowsView} onValueChange={(v) => setRowsView(v as RowsView)}>
                <SegmentedList aria-label="Rows">
                  <SegmentedTrigger value="all">All · {parsedRows.length}</SegmentedTrigger>
                  <SegmentedTrigger value="fix">Need fixing · {invalidCount}</SegmentedTrigger>
                </SegmentedList>
              </Tabs>
            </div>
            <div className="max-h-96 overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-14">Row</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>
                      ID number
                      <span className="block">Date of birth</span>
                    </TableHead>
                    <TableHead>Result</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="py-6 text-center text-sm text-nw-text-3">
                        No rows need fixing.
                      </TableCell>
                    </TableRow>
                  ) : (
                    visibleRows.map((row) => (
                      <TableRow key={row.rowNum}>
                        <TableCell className="font-mono text-xs text-nw-text-3">
                          {row.rowNum}
                        </TableCell>
                        <TableCell className="text-sm font-medium text-nw-ink">
                          {row.data.firstName} {row.data.lastName}
                        </TableCell>
                        <TableCell className="text-sm text-nw-text-2">
                          {row.data.emailAddress || '—'}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-nw-text-2">
                          {maskId(row.data.idNumber)}
                          <span className="block">{row.data.dateOfBirth || '—'}</span>
                        </TableCell>
                        <TableCell className="min-w-40 whitespace-normal text-sm">
                          {row.valid ? (
                            <span className="text-green-700">Ready</span>
                          ) : (
                            <span className="text-red-700">{row.errors.join('; ')}</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
            {invalidCount > 0 && (
              <p className="border-t border-nw-line-2 px-4 py-3 text-sm text-nw-text-3">
                Rows that need fixing are skipped. Fix them in the file and import again.
              </p>
            )}
            <div className="flex items-start gap-2.5 border-t border-nw-line-2 px-4 py-3">
              <Checkbox
                id="link-duplicate-emails"
                checked={linkDuplicateEmails}
                onCheckedChange={(v) => setLinkDuplicateEmails(v === true)}
                disabled={isImporting}
                className="mt-0.5"
              />
              <label htmlFor="link-duplicate-emails" className="cursor-pointer text-sm">
                <span className="font-medium text-nw-ink">
                  Link rows that share an existing email
                </span>
                <span className="block text-nw-text-3">
                  Adds the person as a second client on that mailbox with a sign-in alias, instead
                  of skipping the row. Leave this off if the file may list the same client twice.
                </span>
              </label>
            </div>
          </section>

          <aside className="h-fit rounded-xl border border-nw-line bg-white p-4 text-sm">
            <h3 className="font-semibold text-nw-ink">Before you import</h3>
            <p className="mt-1 text-nw-text-3">
              Every row needs a first name, last name, email address and cellphone number. Rows with
              errors are skipped; the rest import in one go.
            </p>
            <Button variant="link" className="mt-2 h-auto p-0" onClick={handleDownloadTemplate}>
              Download the template again
            </Button>
          </aside>
        </div>
      )}

      {isImporting && (
        <div className="space-y-2" role="status">
          <Progress
            aria-label="Client accounts created"
            value={(answeredCount / validCount) * 100}
            className="h-1.5"
          />
          <p className="text-center text-xs text-nw-text-3">
            Creating client accounts: {answeredCount} of {validCount} done. Keep this page open.
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-nw-line pt-4">
        {hasPreview && (
          <span className="mr-auto text-sm text-nw-text-3">
            {validCount} of {parsedRows.length} rows will be imported
          </span>
        )}
        <Button variant="outline" onClick={onClose} disabled={isImporting}>
          Cancel
        </Button>
        {hasPreview && (
          <Button onClick={handleImport} disabled={isImporting || validCount === 0}>
            {isImporting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            )}
            {isImporting
              ? 'Importing'
              : `Import ${validCount} ${validCount === 1 ? 'client' : 'clients'}`}
          </Button>
        )}
      </div>
    </div>
  );
}

function ResultFigure({
  label,
  value,
  className,
}: {
  label: string;
  value: number;
  className: string;
}) {
  return (
    <div className="p-5 text-center">
      <div className={`text-3xl font-semibold tabular-nums ${className}`}>{value}</div>
      <div className="mt-1 text-xs text-nw-text-3">{label}</div>
    </div>
  );
}

/** "900118••••84" — the middle of an ID number is never shown in a preview. */
function maskId(id?: string): string {
  if (!id) return '—';
  if (id.length <= 8) return id;
  return `${id.slice(0, 6)}••••${id.slice(-2)}`;
}
