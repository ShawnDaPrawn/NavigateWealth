/**
 * What a record asks, explains, compares, prices and discloses for each kind of
 * advice. None of it is required of the adviser.
 */
import { useState } from 'react';
import { Plus } from 'lucide-react';
import {
  ADVICE_GROUPS,
  type AdviceContract,
  type ContractEntry,
} from '../../../../../shared/advice-records/contract';
import { matchesTyped } from '../../../../../shared/utils/matchesTyped';
import { Skeleton } from '../../../../ui/skeleton';
import { DsButton, DsCard, DsPill, ErrorState } from '../../../layout/page';
import { Fold } from './Fold';
import { useContractEntries } from './useContracts';

function Points({ title, points }: { title: string; points: readonly string[] }) {
  if (points.length === 0) return null;
  return (
    <div className="grid gap-1.5">
      <h3 className="m-0 text-[13px] font-semibold text-nw-text-2">{title}</h3>
      <ul className="m-0 grid list-disc gap-1 pl-5 text-sm leading-6 text-nw-ink">
        {points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
    </div>
  );
}

function Contract({ contract }: { contract: AdviceContract }) {
  return (
    <>
      <Points title="Asks" points={contract.questions.map(({ ask }) => ask)} />
      <Points title="Explains" points={contract.covers} />
      <Points title="Compares, the old with the new" points={contract.compares} />
      <Points title="Shows the cost of" points={contract.costs} />
      <Points title="Discloses, word for word" points={contract.disclosures} />
      <Points title="Useful files" points={contract.documents} />
      <Points title="Rules it follows" points={contract.rules} />
    </>
  );
}

/** What sets it apart from the library as it came. */
function EntryPill({ from, hidden }: ContractEntry) {
  if (hidden) return <DsPill className="shrink-0">Hidden</DsPill>;
  if (from === 'library') return null;
  return (
    <DsPill tone="brand" className="shrink-0">
      {from === 'own' ? 'Added' : 'Changed'}
    </DsPill>
  );
}

export function ContractLibrary({ onEdit }: { onEdit: (id: string) => void }) {
  const contracts = useContractEntries();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  if (contracts.isError) {
    return (
      <ErrorState
        title="The contracts did not load"
        details={contracts.error.message}
        onRetry={() => void contracts.refetch()}
      />
    );
  }
  if (!contracts.data) return <Skeleton className="h-64" aria-label="Loading the contracts" />;
  const found = contracts.data.filter(({ contract: { title, about, group } }) =>
    matchesTyped(query, [title, about, group]),
  );
  return (
    <div className="grid gap-5">
      <DsCard>
        <div className="ds-toolbar">
          <input
            type="search"
            aria-label="Search contracts"
            placeholder="Search contracts"
            className="ds-input max-sm:w-full"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <DsButton variant="primary" className="sm:ml-auto" onClick={() => onEdit('new')}>
            <Plus aria-hidden="true" />
            New contract
          </DsButton>
        </div>
      </DsCard>
      {found.length === 0 && (
        <p role="status" className="m-0 text-sm text-nw-text-2">
          No contract matches.
        </p>
      )}
      {ADVICE_GROUPS.map((group) => {
        const list = found.filter(({ contract }) => contract.group === group);
        if (list.length === 0) return null;
        return (
          <section key={group} aria-label={group} className="grid gap-2.5">
            <h2 className="ds-h2 m-0">{group}</h2>
            {list.map((entry) => {
              const { contract } = entry;
              return (
                <Fold
                  key={contract.id}
                  id={`contract-${contract.id}`}
                  title={contract.title}
                  about={contract.about}
                  mark={<EntryPill {...entry} />}
                  level={3}
                  open={open === contract.id}
                  onToggle={() => setOpen(open === contract.id ? null : contract.id)}
                >
                  <Contract contract={contract} />
                  <DsButton className="justify-self-start" onClick={() => onEdit(contract.id)}>
                    Edit contract
                  </DsButton>
                </Fold>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
