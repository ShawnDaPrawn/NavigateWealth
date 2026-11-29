/**
 * Overview → File reviews: a sample of an adviser's client files checked
 * against the same list each time. Findings become an entry in the Breaches
 * and non-compliance register (the server adds it).
 */
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '../../../../ui/button';
import { Textarea } from '../../../../ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table';
import { DsButton, DsCard, DsCardHead, DsMeta, DsPill, DsState } from '../../../layout/page';
import { fileReviewFindings, type FileReview } from '../../../../../shared/compliance';
import { complianceApi, errorText } from '../api';
import { useComplianceAccess, useComplianceMutation, useFileReviews } from '../hooks';
import type { CompliancePages } from '../pages';
import { formatDate, plural } from '../format';
import { Field, LoadFailed, LoadingRows } from '../parts';
import { FileReviewRun } from './FileReviewRun';
import { cleanFiles, parseChecks } from './fileReviews';

function ResultPill({ review }: { review: FileReview }) {
  const findings = fileReviewFindings(review);
  if (!findings) return <DsPill tone="ok">Clean</DsPill>;
  return <DsPill tone={findings > 1 ? 'bad' : 'warn'}>{plural(findings, 'finding')}</DsPill>;
}

export function FileReviewsView({ pages }: { pages: CompliancePages }) {
  const query = useFileReviews();
  const access = useComplianceAccess();
  const [running, setRunning] = useState(false);
  const [viewing, setViewing] = useState<FileReview | null>(null);
  const [editingChecks, setEditingChecks] = useState(false);

  if (query.isLoading) {
    return (
      <DsCard>
        <LoadingRows rows={5} label="Loading file reviews" />
      </DsCard>
    );
  }
  if (query.isError || !query.data) {
    return (
      <DsCard>
        <LoadFailed what="File reviews" onRetry={() => void query.refetch()} />
      </DsCard>
    );
  }

  const { reviews, checks } = query.data;

  if (running) {
    return (
      <FileReviewRun
        checks={checks}
        onClose={() => setRunning(false)}
        onOpenBreaches={() => pages.openRegister('breaches')}
      />
    );
  }

  return (
    <>
      <DsCard aria-label="File reviews" className="overflow-hidden">
        <DsCardHead
          title={
            <span className="flex flex-col gap-0.5">
              <span>File reviews</span>
              <DsMeta className="font-normal">
                A sample of each adviser’s client files, checked against the same list every time.
                Findings are added to the Breaches and non-compliance register for follow-up.
              </DsMeta>
            </span>
          }
          actions={
            access.canCreate ? (
              <DsButton
                size="sm"
                variant="primary"
                className="max-sm:min-h-[44px]"
                onClick={() => setRunning(true)}
              >
                Start a review
              </DsButton>
            ) : null
          }
        />
        {reviews.length === 0 ? (
          <DsState title="No file reviews yet">
            Pick an adviser and a few of their client files, and tick anything that is missing or
            wrong.
          </DsState>
        ) : (
          <>
            {/* Tablet and up: a table. */}
            <div className="hidden sm:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Reviewed</TableHead>
                    <TableHead>Period</TableHead>
                    <TableHead>Adviser</TableHead>
                    <TableHead className="text-right">Files</TableHead>
                    <TableHead className="text-right">Clean</TableHead>
                    <TableHead>Result</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reviews.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-medium text-nw-ink">
                        {formatDate(r.createdAt)}
                        <DsMeta className="block font-normal">{r.createdBy}</DsMeta>
                      </TableCell>
                      <TableCell>{r.period}</TableCell>
                      <TableCell>{r.adviser}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.files.length}</TableCell>
                      <TableCell className="text-right tabular-nums">{cleanFiles(r)}</TableCell>
                      <TableCell>
                        <ResultPill review={r} />
                      </TableCell>
                      <TableCell className="text-right">
                        <DsButton
                          size="sm"
                          variant="ghost"
                          onClick={() => setViewing(r)}
                          aria-label={`Open the ${r.period} review of ${r.adviser}`}
                        >
                          Open
                        </DsButton>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {/* Phone: one row per review. */}
            <ul className="sm:hidden">
              {reviews.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => setViewing(r)}
                    className="ds-todo-row min-h-[44px] w-full text-left"
                  >
                    <span className="grow">
                      <b className="text-sm text-nw-ink">
                        {r.adviser} · {r.period}
                      </b>
                      <DsMeta className="block">
                        {formatDate(r.createdAt)} · {plural(r.files.length, 'file')},{' '}
                        {cleanFiles(r)} clean
                      </DsMeta>
                    </span>
                    <ResultPill review={r} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </DsCard>

      <DsCard aria-label="Checklist">
        <DsCardHead
          as="h3"
          title="What each file is checked for"
          actions={
            access.canEdit ? (
              <DsButton
                size="sm"
                variant="ghost"
                className="max-sm:min-h-[44px]"
                onClick={() => setEditingChecks(true)}
              >
                Edit the checklist
              </DsButton>
            ) : null
          }
        />
        <ol>
          {checks.map((check, i) => (
            <li key={check} className="ds-todo-row text-sm">
              <span className="w-5 shrink-0 tabular-nums text-nw-text-3">{i + 1}</span>
              <span className="grow text-nw-ink">{check}</span>
            </li>
          ))}
        </ol>
      </DsCard>

      {viewing && <ReviewDialog review={viewing} onClose={() => setViewing(null)} />}
      {editingChecks && <ChecksDialog checks={checks} onClose={() => setEditingChecks(false)} />}
    </>
  );
}

function ReviewDialog({ review, onClose }: { review: FileReview; onClose: () => void }) {
  const findings = fileReviewFindings(review);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {review.adviser} · {review.period}
          </DialogTitle>
          <DialogDescription>
            Reviewed {formatDate(review.createdAt)} by {review.createdBy || 'unknown'}.{' '}
            {plural(review.files.length, 'file')}, {cleanFiles(review)} clean,{' '}
            {plural(findings, 'finding')}.
          </DialogDescription>
        </DialogHeader>
        <ul className="grid gap-3">
          {review.files.map((file, i) => (
            <li key={`${file.client}-${i}`} className="rounded-[4px] border border-nw-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <b className="text-sm font-semibold text-nw-ink">{file.client}</b>
                {file.failed.length ? (
                  <DsPill tone="warn">{plural(file.failed.length, 'finding')}</DsPill>
                ) : (
                  <DsPill tone="ok">Clean</DsPill>
                )}
              </div>
              {file.failed.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-sm text-nw-text-2">
                  {file.failed.map((index) => (
                    <li key={index}>{review.checks[index] ?? `Check ${index + 1}`}</li>
                  ))}
                </ul>
              )}
              {file.note && (
                <p className="mt-2 whitespace-pre-wrap break-words text-[13px] text-nw-text-2">
                  <span className="font-medium text-nw-ink">Note for the adviser:</span> {file.note}
                </p>
              )}
            </li>
          ))}
        </ul>
        {findings > 0 && (
          <p className="text-[13px] text-nw-text-3">
            These findings were added to the Breaches and non-compliance register when the review
            was finished.
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ChecksDialog({ checks, onClose }: { checks: string[]; onClose: () => void }) {
  const [text, setText] = useState(checks.join('\n'));
  const [error, setError] = useState('');
  const save = useComplianceMutation(complianceApi.saveFileChecks);
  const parsed = parseChecks(text);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Checklist for file reviews</DialogTitle>
          <DialogDescription>
            One check per line. Reviews already finished keep the list they were done with.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError('');
            if (parsed.length === 0) return setError('Keep at least one check.');
            if (parsed.length > 40) return setError('A review can have 40 checks at most.');
            save.mutate(parsed, {
              onSuccess: () => {
                toast.success('Checklist saved');
                onClose();
              },
              onError: (err) => setError(errorText(err)),
            });
          }}
        >
          <Field label="Checks" htmlFor="file-checks" hint={plural(parsed.length, 'check')}>
            <Textarea
              id="file-checks"
              rows={10}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              Save list
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
