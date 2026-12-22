/**
 * Agent Hub data. Everything is small (the vault holds tens of logins and the
 * manual tens of procedures), so each list loads whole and every change
 * refreshes what it touched.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { procedureApi, vaultApi } from './api';

export const passwordManagerKeys = {
  all: ['password-manager'] as const,
  logins: () => [...passwordManagerKeys.all, 'logins'] as const,
  services: () => [...passwordManagerKeys.all, 'services'] as const,
  skills: () => [...passwordManagerKeys.all, 'skills'] as const,
  suggestions: () => [...passwordManagerKeys.all, 'suggestions'] as const,
  procedureSuggestions: () => [...passwordManagerKeys.all, 'procedure-suggestions'] as const,
  agents: () => [...passwordManagerKeys.all, 'agents'] as const,
  approvals: () => [...passwordManagerKeys.all, 'approvals'] as const,
  events: (actor: string) => [...passwordManagerKeys.all, 'events', actor] as const,
  procedures: () => [...passwordManagerKeys.all, 'procedures'] as const,
  procedureList: (words: string) => [...passwordManagerKeys.procedures(), 'list', words] as const,
  procedure: (id: string) => [...passwordManagerKeys.procedures(), id] as const,
  procedureOptions: () => [...passwordManagerKeys.all, 'procedure-options'] as const,
};

const fresh = { staleTime: 15_000, retry: 1 } as const;

export const useLogins = () =>
  useQuery({ queryKey: passwordManagerKeys.logins(), queryFn: vaultApi.logins, ...fresh });
export const useServices = () =>
  useQuery({ queryKey: passwordManagerKeys.services(), queryFn: vaultApi.services, ...fresh });
export const useSkills = () =>
  useQuery({ queryKey: passwordManagerKeys.skills(), queryFn: vaultApi.skills, ...fresh });
/** Skills agents suggested, checked every minute like the approvals they sit beside. */
export const useSuggestions = () =>
  useQuery({
    queryKey: passwordManagerKeys.suggestions(),
    queryFn: vaultApi.suggestions,
    refetchInterval: 60_000,
    retry: 1,
  });
export const useProcedureSuggestions = () =>
  useQuery({
    queryKey: passwordManagerKeys.procedureSuggestions(),
    queryFn: vaultApi.procedureSuggestions,
    refetchInterval: 60_000,
    retry: 1,
  });
export const useAgents = () =>
  useQuery({ queryKey: passwordManagerKeys.agents(), queryFn: vaultApi.agents, ...fresh });
export const useApprovals = () =>
  useQuery({
    queryKey: passwordManagerKeys.approvals(),
    queryFn: vaultApi.approvals,
    refetchInterval: 30_000,
    retry: 1,
  });

/** Procedures, as in To-Do before, are never kept in the browser's saved cache. */
const unsaved = {
  gcTime: 0,
  retry: false,
  meta: { persist: false },
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const;

/**
 * Every procedure, up to the server's limit. `words` asks the server to search
 * them, for a library past that limit; the last list stays on screen meanwhile.
 */
export const useProcedures = (words = '') =>
  useQuery({
    ...unsaved,
    queryKey: passwordManagerKeys.procedureList(words),
    queryFn: () => procedureApi.library(words),
    placeholderData: keepPreviousData,
  });
export const useProcedure = (id: string | null) =>
  useQuery({
    ...unsaved,
    queryKey: passwordManagerKeys.procedure(id ?? ''),
    enabled: Boolean(id) && id !== 'new',
    queryFn: () => procedureApi.read(id!),
  });

/** The services and agents a procedure can name, and the save. */
export function useProcedureEditor() {
  const client = useQueryClient();
  const options = useQuery({
    ...unsaved,
    queryKey: passwordManagerKeys.procedureOptions(),
    queryFn: procedureApi.options,
  });
  const save = useMutation({
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    mutationFn: procedureApi.save,
    onSuccess: () => client.invalidateQueries({ queryKey: passwordManagerKeys.procedures() }),
  });
  return { options, save };
}

/** Refreshes the whole module after a change; the lists are tiny. */
export function useRefresh() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: passwordManagerKeys.all });
}

/** A change that refreshes everything when it succeeds. */
export function useVaultMutation<A, R>(fn: (args: A) => Promise<R>) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: fn, onSuccess: () => refresh() });
}
