/**
 * The advice contracts, for a super admin: the library, or one that is being
 * changed or added (?contract=<id>, ?contract=new).
 */
import { useSearchParams } from 'react-router';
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
  if (open === NEW || entry) {
    return <ContractEditor key={open} entry={entry} onClose={() => go(null)} />;
  }
  return (
    <DsPage>
      <BackLink label="Back to contracts" onClick={() => go(null)} />
      {contracts.isPending ? (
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
