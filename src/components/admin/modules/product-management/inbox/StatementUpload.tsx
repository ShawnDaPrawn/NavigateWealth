/**
 * "Upload statements" (design PM-Inbox): one PDF at a time, with whose it is
 * (provider and product), read by AI on the server. What it read waits in the
 * Inbox like any other arrival; the review opens as soon as it is read.
 *
 * Only the provider and product are asked: the policy is found by the policy
 * number the statement carries, so nothing about the client is typed in here.
 */
import React, { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/dialog';
import { Label } from '../../../../ui/label';
import { DsButton, Notice } from '../../../layout/page';
import { useProviders } from '../hooks/useProviders';
import { structureName } from '../productStructures';
import { isPortalAutomationCategory } from '../types';
import { useUploadStatement } from './useInbox';

const SELECT =
  'h-9 w-full rounded-md border border-nw-line bg-white px-3 text-sm text-nw-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60';

const MAX_BYTES = 20 * 1024 * 1024;

export function StatementUpload({
  open,
  onOpenChange,
  onRead,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the new run's id once the statement is read. */
  onRead: (runId: string) => void;
}) {
  const { providers, isLoading } = useProviders();
  const upload = useUploadStatement();
  const [providerId, setProviderId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const sorted = useMemo(
    () => [...providers].sort((a, b) => a.name.localeCompare(b.name)),
    [providers],
  );
  const products = useMemo(
    () =>
      (sorted.find((provider) => provider.id === providerId)?.categoryIds ?? []).filter(
        isPortalAutomationCategory,
      ),
    [sorted, providerId],
  );

  const reset = () => {
    setProviderId('');
    setCategoryId('');
    setFile(null);
    setProblem(null);
    upload.reset();
  };

  const close = (next: boolean) => {
    if (upload.isPending) return;
    if (!next) reset();
    onOpenChange(next);
  };

  const chooseFile = (chosen: File | null) => {
    setProblem(null);
    if (chosen && chosen.size > MAX_BYTES) {
      setFile(null);
      setProblem('The statement is larger than 20 MB.');
      return;
    }
    setFile(chosen);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!file || !providerId || !categoryId) return;
    setProblem(null);
    try {
      const runId = await upload.mutateAsync({ file, providerId, categoryId });
      reset();
      onOpenChange(false);
      onRead(runId);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The statement could not be read.');
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-[480px]">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Upload a statement</DialogTitle>
            <DialogDescription>
              AI reads it and finds the policy by its number. Nothing changes until someone accepts
              it in the Inbox.
            </DialogDescription>
          </DialogHeader>

          {problem && <Notice kind="error" title={problem} />}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="statement-provider">Provider</Label>
            <select
              id="statement-provider"
              className={SELECT}
              value={providerId}
              disabled={isLoading || upload.isPending}
              onChange={(event) => {
                setProviderId(event.target.value);
                setCategoryId('');
              }}
            >
              <option value="">{isLoading ? 'Loading providers' : 'Choose a provider'}</option>
              {sorted.map((provider) => (
                <option key={provider.id} value={provider.id}>
                  {provider.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="statement-product">Product</Label>
            <select
              id="statement-product"
              className={SELECT}
              value={categoryId}
              disabled={!providerId || upload.isPending}
              onChange={(event) => setCategoryId(event.target.value)}
            >
              <option value="">
                {providerId && products.length === 0
                  ? 'This provider has no products'
                  : 'Choose a product'}
              </option>
              {products.map((id) => (
                <option key={id} value={id}>
                  {structureName(id)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="statement-file">Statement (PDF, up to 20 MB)</Label>
            <input
              id="statement-file"
              type="file"
              accept="application/pdf,.pdf"
              disabled={upload.isPending}
              onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
              className="text-sm text-nw-text-2 file:mr-3 file:rounded-md file:border file:border-nw-line file:bg-white file:px-3 file:py-1.5 file:text-sm file:text-nw-ink"
            />
          </div>

          <DialogFooter>
            <DsButton type="button" onClick={() => close(false)} disabled={upload.isPending}>
              Cancel
            </DsButton>
            <DsButton
              type="submit"
              variant="primary"
              disabled={!file || !providerId || !categoryId || upload.isPending}
            >
              {upload.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {upload.isPending ? 'Reading the statement' : 'Read statement'}
            </DsButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
