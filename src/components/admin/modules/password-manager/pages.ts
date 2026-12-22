/** The pages that open inside the Agent Hub, kept in the address bar. */
import { useSearchParams } from 'react-router';

export type Tab = 'agents' | 'skills' | 'logins' | 'tools' | 'activity';
/** The tab the hub opens on; its address carries no `tab`. */
export const DEFAULT_TAB: Tab = 'agents';

/** Address parameters for the pages that open inside the module. */
export const PAGE_PARAMS = [
  'login',
  'skill',
  'skillService',
  'skillLogin',
  'procedure',
  'suggestion',
  'procedureSuggestion',
] as const;

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
/** A procedure address: `new` or the procedure's id. Anything else opens the list. */
const procedureId = (raw: string | null) => (raw === 'new' || UUID.test(raw ?? '') ? raw : null);

export function useModulePages() {
  const [params, setParams] = useSearchParams();
  const open = (next: Partial<Record<(typeof PAGE_PARAMS)[number], string>>, tab?: Tab) =>
    setParams((current) => {
      const p = new URLSearchParams(current);
      for (const k of PAGE_PARAMS) p.delete(k);
      for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
      if (tab) {
        if (tab === DEFAULT_TAB) p.delete('tab');
        else p.set('tab', tab);
      }
      return p;
    });
  return {
    loginId: params.get('login'),
    skillId: params.get('skill'),
    skillService: params.get('skillService'),
    skillLogin: params.get('skillLogin'),
    procedureId: procedureId(params.get('procedure')),
    /** A skill an agent suggested, opened for review. */
    suggestionId: UUID.test(params.get('suggestion') ?? '') ? params.get('suggestion') : null,
    /** A procedure an agent suggested, opened for review. */
    procedureSuggestionId: UUID.test(params.get('procedureSuggestion') ?? '')
      ? params.get('procedureSuggestion')
      : null,
    openLogin: (id: string) => open({ login: id }, 'logins'),
    openSkill: (id: string, from?: { serviceId?: string; loginId?: string }) =>
      open({ skill: id, skillService: from?.serviceId, skillLogin: from?.loginId }),
    openProcedure: (id: string) => open({ procedure: id }, 'skills'),
    openSuggestion: (id: string, kind: 'procedure' | 'signin' = 'signin') =>
      open(kind === 'procedure' ? { procedureSuggestion: id } : { suggestion: id }, 'skills'),
    close: () => open({}),
  };
}
