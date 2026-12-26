/**
 * Adding figures by hand: the request to give Claude or ChatGPT, and a box for
 * its reply. The figures pass the same checks as a fact sheet read by the
 * monthly check, then wait on the Monthly update page like the rest.
 *
 * For the funds whose sheet the monthly check cannot read, or that have no
 * link yet; the list can be widened to every fund.
 *
 * See docs/architecture/fund-library.md, "Adding figures by hand".
 */
import { useMemo, useState } from 'react';

import { figuresRequest } from '@/shared/funds/pasted';
import type { Fund } from '@/shared/funds/fund';
import { Textarea } from '../../../../ui/textarea';
import { DsButton, Notice, PageHeader, useBreadcrumbTrail } from '../../../layout/page';
import { BackLink } from './BackLink';
import { Refusals, type Refusal } from './Refusals';
import { useFundDrafts } from './useFundDrafts';
import { useFundLibrary } from './useFundLibrary';

/** A sheet from before the start of last month: a newer one should be out. */
function isBehind(fund: Fund, now = new Date()): boolean {
  if (!fund.factSheetDate) return true;
  const lastMonth = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, 1));
  return fund.factSheetDate < lastMonth.toISOString().slice(0, 10);
}

export function PasteFigures({ onBack }: { onBack: () => void }) {
  useBreadcrumbTrail([{ label: 'Monthly update', onClick: onBack }, { label: 'Add by hand' }]);
  const { funds, isLoading } = useFundLibrary();
  const { drafts, paste, isPasting } = useFundDrafts();
  const [everyFund, setEveryFund] = useState(false);
  const [copied, setCopied] = useState(false);
  const [text, setText] = useState('');
  const [added, setAdded] = useState<number | null>(null);
  const [refused, setRefused] = useState<Refusal[]>([]);
  const [failed, setFailed] = useState<string | null>(null);

  const active = useMemo(() => funds.filter((f) => !f.archived), [funds]);
  const behind = useMemo(() => {
    const waiting = new Set(drafts.map((d) => d.fund.id));
    return active.filter((f) => isBehind(f) && !waiting.has(f.id));
  }, [active, drafts]);
  const listed = everyFund ? active : behind;
  const request = useMemo(() => figuresRequest(listed), [listed]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(request);
      setCopied(true);
    } catch {
      setFailed('The browser did not allow copying. Select the text and copy it.');
    }
  };

  const check = async () => {
    setFailed(null);
    setAdded(null);
    setRefused([]);
    try {
      const answer = await paste(text);
      setAdded(answer.added);
      setRefused(
        answer.refused.map((r) => ({
          key: `${r.line}-${r.fund}`,
          what: r.fund ? `Line ${r.line}, ${r.fund}` : `Line ${r.line}`,
          reason: r.reason,
        })),
      );
      if (answer.refused.length === 0) setText('');
    } catch (e) {
      setFailed((e as Error).message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <BackLink label="Monthly update" onClick={onBack} />
        <PageHeader title="Add figures by hand" />
      </div>

      {failed && <Notice kind="error" title={failed} />}
      {added !== null && added > 0 && (
        <Notice
          title={`${added} ${added === 1 ? 'fund has' : 'funds have'} new figures to approve.`}
          action={
            <DsButton size="sm" onClick={onBack}>
              Open monthly update
            </DsButton>
          }
        />
      )}
      <Refusals title="Not added" refused={refused} />

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <section className="ds-card p-4 md:p-5">
          <h2 className="text-base font-semibold text-nw-ink">1. Give this to Claude or ChatGPT</h2>
          <p className="ds-meta mt-1">
            {isLoading
              ? 'Loading the funds'
              : listed.length === 0
                ? 'No fund has a newer fact sheet due.'
                : `Lists ${listed.length} ${listed.length === 1 ? 'fund' : 'funds'}${
                    everyFund ? '.' : ' with a newer fact sheet due.'
                  }`}
          </p>
          <Textarea
            readOnly
            aria-label="Request for Claude or ChatGPT"
            value={request}
            className="mt-3 h-64 resize-y font-mono text-xs leading-5 md:h-96"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <DsButton onClick={() => void copy()} disabled={listed.length === 0}>
              {copied ? 'Copied' : 'Copy'}
            </DsButton>
            <DsButton
              variant="ghost"
              onClick={() => {
                setEveryFund((v) => !v);
                setCopied(false);
              }}
            >
              {everyFund ? 'List only funds that are due' : 'List every fund'}
            </DsButton>
          </div>
        </section>
        <section className="ds-card p-4 md:p-5">
          <h2 className="text-base font-semibold text-nw-ink">2. Paste the reply</h2>
          <Textarea
            aria-label="Reply from Claude or ChatGPT"
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="mt-3 h-64 resize-y font-mono text-xs leading-5 md:h-[26rem]"
          />
          <DsButton
            variant="primary"
            className="mt-3"
            disabled={!text.trim() || isPasting}
            onClick={() => void check()}
          >
            {isPasting ? 'Checking' : 'Check the figures'}
          </DsButton>
        </section>
      </div>
    </div>
  );
}
