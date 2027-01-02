/**
 * The advice contracts, for a super admin: the library, or one that is being
 * changed or added (?contract=<id>, ?contract=new).
 */
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import type { ContractEntry } from '../../../../../shared/advice-records/contract';
import { Skeleton } from '../../../../ui/skeleton';
import { DsPage, ErrorState, useBreadcrumbTrail } from '../../../layout/page';
import { BackLink } from '../../../layout/page/FilterControls';
import { ContractEditor } from './ContractEditor';
import { ContractLibrary } from './ContractLibrary';
import { useContractEntries } from './useContracts';
import { CONTRACT_PARAM, useOpenContract } from './useOpenRecord';

const NEW = 'new';

export function ContractsTab() {
  const [, setSearchParams] = useSearchParams();
  const open = useOpenContract();
  const contracts = useContractEntries();
  const go = (to: string | null) =>
    setSearchParams((current) => {
      const params = new URLSearchParams(current);
      if (to) params.set(CONTRACT_PARAM, to);
      else params.delete(CONTRACT_PARAM);
      return params;
    });
  const entry = contracts.data?.find(({ contract }) => contract.id === open) ?? null;
  const library = { label: 'RoA contracts', onClick: () => go(null) };
  const name = open === NEW ? 'New' : (entry?.contract.title ?? 'Contract');
  useBreadcrumbTrail(open ? [library, { label: name }] : [{ label: library.label }]);

  if (!open) return <ContractLibrary onEdit={go} />;
  const close = () => go(null);
  if (open === NEW) return <ContractEditor key={NEW} entry={null} onClose={close} />;
  return <OpenedContract key={open} id={open} onClose={close} />;
}

/**
 * The editor of one contract, on the newest version there is when it is opened.
 * From then on it stays with that one: a version that a colleague saves meanwhile
 * must not pass for the one these changes were made to.
 */
function OpenedContract({ id, onClose }: { id: string; onClose: () => void }) {
  const [since] = useState(() => Date.now());
  const [entry, setEntry] = useState<ContractEntry | null>(null);
  const contracts = useContractEntries({ refetchOnMount: 'always' });
  const newest =
    contracts.dataUpdatedAt >= since
      ? contracts.data?.find(({ contract }) => contract.id === id)
      : undefined;
  if (!entry && newest) setEntry(newest);
  if (entry) return <ContractEditor entry={entry} onClose={onClose} />;
  return (
    <DsPage>
      <BackLink label="Back to contracts" onClick={onClose} />
      {contracts.isFetching ? (
        <Skeleton className="h-64" aria-label="Loading the contract" />
      ) : (
        <ErrorState
          title={contracts.isError ? 'The contract did not load' : 'This contract does not exist'}
          details={contracts.error?.message}
          onRetry={() => void contracts.refetch()}
        />
      )}
    </DsPage>
  );
}
