/**
 * "Benefit names in <Provider>'s documents" on a provider's page: the names
 * the provider gives its benefits in policy documents, and which of our
 * benefits each one means. Document AI applies them when it reads a document,
 * so a named benefit is not guessed. "Read documents again" re-reads every
 * one of the provider's policy documents with the names as they are now.
 * Model in `providerTerms.ts`; moved here from Document AI.
 */
import { useState } from 'react';

import { Input } from '../../../../ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select';
import { DsButton } from '../../../layout/page';
import { useBulkReextract } from '../hooks/useBulkReextract';
import { useProviderTerms } from '../hooks/useProviderTerms';
import { arrivedText } from '../providerPage';
import { BENEFIT_OPTIONS, termRows, withTerm, withoutTerm } from '../providerTerms';
import { BulkReextractDialog } from './BulkReextractDialog';

export function ProviderTermsCard({
  providerId,
  providerName,
}: {
  providerId: string;
  providerName: string;
}) {
  const { mappings, rows, updatedAt, loading, failed, save, saving } = useProviderTerms(
    providerId,
    providerName,
  );
  const bulk = useBulkReextract();
  const [edits, setEdits] = useState<Record<string, string> | null>(null);
  const [newTerm, setNewTerm] = useState('');
  const [newKey, setNewKey] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const editing = edits !== null;
  const shown = editing ? termRows(edits) : rows;
  const callsIt = `${providerName} calls it`;

  const stopEditing = () => {
    setEdits(null);
    setNewTerm('');
    setNewKey('');
    setProblem(null);
  };

  const add = () => {
    if (!edits) return;
    if (!newTerm.trim() || !newKey) {
      setProblem(`Type the name ${providerName} uses and choose which of our benefits it means.`);
      return;
    }
    setEdits(withTerm(edits, newTerm, newKey));
    setNewTerm('');
    setNewKey('');
    setProblem(null);
  };

  const onSave = async () => {
    if (!edits) return;
    try {
      await save(edits);
    } catch {
      return; // The toast says why; the edits stay so nothing typed is lost.
    }
    stopEditing();
  };

  return (
    <section className="ds-card overflow-hidden" aria-labelledby="provider-terms">
      <div className="flex flex-wrap items-center gap-3 border-b border-nw-line px-4 py-3">
        <div className="min-w-[200px] flex-1">
          <h2 id="provider-terms" className="text-sm font-semibold text-nw-ink">
            Benefit names in {providerName}'s documents
          </h2>
          <p className="ds-meta mt-0.5">
            Used when AI reads a policy document, so a named benefit is not guessed
          </p>
        </div>
        {rows && !editing && (
          <DsButton size="sm" onClick={() => setEdits({ ...mappings })}>
            Edit names
          </DsButton>
        )}
      </div>

      {loading ? (
        <p className="px-4 py-6 text-sm text-nw-text-3">Loading the benefit names…</p>
      ) : failed || !shown ? (
        <p className="px-4 py-6 text-sm text-amber-800">
          The benefit names could not be loaded. Reload the page to try again.
        </p>
      ) : (
        <>
          {shown.length === 0 && !editing ? (
            <p className="px-4 py-6 text-sm text-nw-text-3">
              No benefit names yet. When AI reads a {providerName} document, it works out which of
              our benefits each one means.
            </p>
          ) : (
            <table className="w-full text-[14px]">
              <thead>
                <tr className="border-b border-nw-line text-left">
                  <th scope="col" className="ds-lbl px-4 py-2.5">
                    {callsIt}
                  </th>
                  <th scope="col" className="ds-lbl px-4 py-2.5">
                    Our benefit
                  </th>
                  {editing && (
                    <th scope="col" className="w-[90px]">
                      <span className="sr-only">Remove</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => (
                  <tr key={row.term} className="border-b border-nw-line-soft last:border-b-0">
                    <td className="px-4 py-2.5 font-medium text-nw-ink">{row.term}</td>
                    <td className="px-4 py-2.5 text-nw-text-2">{row.benefit}</td>
                    {editing && (
                      <td className="px-4 py-1.5 text-right">
                        <DsButton
                          size="sm"
                          variant="ghost"
                          aria-label={`Remove ${row.term}`}
                          onClick={() => setEdits(withoutTerm(edits, row.term))}
                        >
                          Remove
                        </DsButton>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {editing && (
            // The add row: the name and our benefit side by side from sm up.
            <div className="grid gap-2 border-t border-nw-line-soft px-4 py-3 sm:grid-cols-[1fr_1fr_auto] sm:items-center sm:gap-3">
              <Input
                aria-label={`New name: ${callsIt}`}
                placeholder={`A benefit name ${providerName} uses`}
                value={newTerm}
                onChange={(e) => setNewTerm(e.target.value)}
                className="h-8 text-[13px]"
              />
              <Select value={newKey} onValueChange={setNewKey}>
                <SelectTrigger className="h-8 text-[13px]" aria-label="New name: our benefit">
                  <SelectValue placeholder="Which of our benefits" />
                </SelectTrigger>
                <SelectContent>
                  {BENEFIT_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <DsButton size="sm" onClick={add}>
                Add
              </DsButton>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-nw-line-soft px-4 py-3">
            {editing ? (
              <>
                <DsButton variant="primary" onClick={() => void onSave()} disabled={saving}>
                  {saving ? 'Saving' : 'Save names'}
                </DsButton>
                <DsButton onClick={stopEditing} disabled={saving}>
                  Cancel
                </DsButton>
                {problem && (
                  <p role="alert" className="w-full text-sm text-red-700">
                    {problem}
                  </p>
                )}
              </>
            ) : (
              <>
                {updatedAt && (
                  <span className="ds-meta">Last changed: {arrivedText(updatedAt)}</span>
                )}
                <span className="grow" />
                {shown.length > 0 && (
                  <DsButton
                    size="sm"
                    disabled={bulk.dialog.isBulkExtracting}
                    onClick={() => void bulk.start(providerId, providerName)}
                  >
                    {bulk.findingFor(providerId) ? 'Finding documents' : 'Read documents again'}
                  </DsButton>
                )}
              </>
            )}
          </div>
        </>
      )}
      <BulkReextractDialog {...bulk.dialog} />
    </section>
  );
}
