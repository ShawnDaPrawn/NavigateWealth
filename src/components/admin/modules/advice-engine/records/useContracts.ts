import { useQuery } from '@tanstack/react-query';
import { adviceRecordsApi } from '../../../../../utils/advice-records/adviceRecordsApi';
import { adviceEngineKeys } from '../../../../../utils/queryKeys';

/** The server takes no more topics than this on one record. */
export const TOPICS_MAX = 12;

/** Every kind of advice a record can be about. */
export const useContracts = () =>
  useQuery({
    queryKey: adviceEngineKeys.records.contracts(),
    queryFn: adviceRecordsApi.contracts,
    staleTime: 5 * 60_000,
  });

/**
 * Every contract with where it comes from, for a super admin. The editor works
 * on the one it was opened with, so that is never the copy of an earlier visit.
 */
export const useContractEntries = () =>
  useQuery({
    queryKey: adviceEngineKeys.records.contractEntries(),
    queryFn: adviceRecordsApi.contractEntries,
    meta: { persist: false },
  });
