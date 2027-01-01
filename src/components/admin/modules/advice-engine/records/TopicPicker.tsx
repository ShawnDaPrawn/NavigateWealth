/** What the advice is about: every kind of advice there is, by group, to tick. */
import { useState } from 'react';
import { Check } from 'lucide-react';
import { ADVICE_GROUPS, type AdviceContract } from '../../../../../shared/advice-records/contract';
import { matchesTyped } from '../../../../../shared/utils/matchesTyped';
import { Input } from '../../../../ui/input';
import { cn } from '../../../../ui/utils';

export function TopicPicker({
  contracts,
  chosen,
  onToggle,
}: {
  contracts: readonly AdviceContract[];
  /** Contract ids. */
  chosen: readonly string[];
  onToggle: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const found = contracts.filter(({ title, about, group }) =>
    matchesTyped(query, [title, about, group]),
  );
  return (
    <div className="grid gap-5">
      <Input
        type="search"
        aria-label="Search topics"
        placeholder="Search topics"
        className="sm:max-w-xs"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {found.length === 0 && (
        <p role="status" className="m-0 text-sm text-nw-text-2">
          No topic matches.
        </p>
      )}
      {ADVICE_GROUPS.map((group) => {
        const topics = found.filter((contract) => contract.group === group);
        if (topics.length === 0) return null;
        return (
          <div key={group} role="group" aria-label={group} className="grid gap-2">
            <p className="m-0 text-[13px] font-semibold text-nw-text-2">{group}</p>
            <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(min(100%,250px),1fr))]">
              {topics.map(({ id, title, about }) => {
                const on = chosen.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => onToggle(id)}
                    className={cn(
                      'flex items-start gap-2.5 rounded-[6px] border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nw-violet',
                      on
                        ? 'border-nw-violet bg-nw-violet-tint'
                        : 'border-nw-line bg-white hover:border-nw-line-heavy hover:bg-nw-paper',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'mt-0.5 grid size-4 shrink-0 place-items-center rounded-[3px] border',
                        on ? 'border-nw-violet bg-nw-violet text-white' : 'border-nw-line-heavy',
                      )}
                    >
                      {on && <Check className="size-3" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-nw-ink">{title}</span>
                      <span className="block text-[13px] leading-[18px] text-nw-text-3 max-sm:hidden">
                        {about}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
