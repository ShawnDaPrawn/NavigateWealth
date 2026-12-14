/**
 * Wills tab — the wills the rules held for an adviser.
 *
 * A will the rules class as needing an adviser is drafted and then held: the
 * client is told an adviser is reading it, and cannot read it yet. This is
 * the adviser's list of them across every client, the one waiting longest
 * first. Each opens as a page of its own (?tab=wills&will=<id>), where the
 * adviser reads it and issues it to the client.
 *
 * Guidelines: §8.5, §8.6
 */
import { ChevronRight, Inbox, Loader2 } from 'lucide-react';

import type { HeldWill } from '../../../../../utils/wills/willsApi';
import { ErrorState } from '../../../layout/page';
import { useHeldWills } from '../hooks';
import { HeldWillPage } from './HeldWillPage';
import { draftedOn, waitingFor } from './heldWillDates';

interface HeldWillsProps {
  /** The will open as a page, from the address; null for the list. */
  openId: string | null;
  onOpen: (id: string | null) => void;
}

export function HeldWills({ openId, onOpen }: HeldWillsProps) {
  if (openId) return <HeldWillPage id={openId} onBack={() => onOpen(null)} />;
  return <HeldWillList onOpen={onOpen} />;
}

function HeldWillList({ onOpen }: { onOpen: (id: string) => void }) {
  const { data: wills, isLoading, isError, refetch } = useHeldWills();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-purple-600" aria-label="Loading" />
      </div>
    );
  }

  if (isError || !wills) {
    return (
      <ErrorState
        title="Couldn't load the held wills"
        description="Something went wrong while loading. Nothing has changed."
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-nw-text-3">
        Wills the rules held for an adviser to read before the client receives them.
      </p>

      {wills.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-12 text-center">
          <Inbox className="h-8 w-8 text-gray-300 mx-auto mb-3" aria-hidden="true" />
          <p className="text-sm text-gray-500">No will is waiting for an adviser.</p>
        </div>
      ) : (
        <ul className="space-y-3" aria-label="Wills waiting for an adviser">
          {wills.map((will) => (
            <li key={will.id}>
              <HeldWillCard will={will} onOpen={() => onOpen(will.id)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function HeldWillCard({ will, onOpen }: { will: HeldWill; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full bg-white rounded-xl border border-gray-100 shadow-sm p-4 sm:p-5 text-left transition-shadow hover:shadow-md hover:border-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-gray-900 break-words">{will.name}</p>
          <p className="mt-0.5 text-xs text-gray-500">
            {will.draftedAt
              ? `Drafted ${draftedOn(will.draftedAt)} · waiting ${waitingFor(will.draftedAt)}`
              : 'Not drafted yet'}
          </p>
          {will.reasons.length > 0 ? (
            <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Why it waits">
              {will.reasons.map((reason, index) => (
                <li
                  key={`${reason.code}-${reason.subjectId ?? index}`}
                  className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs text-amber-800"
                >
                  {reason.title}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <ChevronRight className="mt-0.5 h-5 w-5 shrink-0 text-gray-400" aria-hidden="true" />
      </div>
    </button>
  );
}
