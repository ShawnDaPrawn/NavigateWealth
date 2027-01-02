import { useSearchParams } from 'react-router';

/** The address parameter that names the open record; `new` while one is started. */
export const RECORD_PARAM = 'record';

/** The record the address names: a page of its own, without the module's tabs. */
export const useOpenRecord = () => useSearchParams()[0].get(RECORD_PARAM);

/** The same for the contract that is being changed; `new` while one is added. */
export const CONTRACT_PARAM = 'contract';
export const useOpenContract = () => useSearchParams()[0].get(CONTRACT_PARAM);
