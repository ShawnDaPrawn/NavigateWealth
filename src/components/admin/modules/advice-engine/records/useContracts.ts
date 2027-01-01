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
