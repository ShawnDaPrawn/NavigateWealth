/**
 * The Agent Hub's one skill list: procedures from the operating manual,
 * sign-in skills from the vault and what agents suggested of either, as
 * rows of the same shape. Pure, so the rules
 * for "who can use it" are tested without a screen.
 */
import type {
  LibraryRecord,
  ManualRecord,
  ManualSharing,
} from '../../../../shared/operating-manual';
import type {
  ServiceSummary,
  Skill,
  SkillSuggestion,
  ProcedureSuggestion,
  VaultConnection,
  VaultSummary,
} from '../../../../shared/password-manager';
import type { DsTone } from '../../layout/page';

export type SkillKind = 'procedure' | 'signin';

export interface SkillRow {
  id: string;
  kind: SkillKind;
  title: string;
  /** "Procedure · Investments · 5 steps" or "Sign-in skill". */
  detail: string;
  whenToUse: string;
  serviceId: string | null;
  /** The login or system the skill is for. */
  uses: string;
  /** Who reads it now. Empty when nobody does yet. */
  audience: string[];
  status: { label: string; tone: DsTone };
  /** The newest version is not published yet. */
  draft: boolean;
  /** An agent's suggestion: nobody reads it until a super admin publishes it. */
  waiting: boolean;
  updatedAt: string;
  /** Set when an agent wrote it. */
  byAgent: string | null;
  /** Lower-case text the search box matches. */
  text: string;
}

export interface SkillSources {
  procedures: readonly LibraryRecord[];
  skills: readonly Skill[];
  suggestions?: readonly SkillSuggestion[];
  procedureSuggestions?: readonly ProcedureSuggestion[];
  services: readonly ServiceSummary[];
  logins: readonly VaultSummary[];
  agents: readonly VaultConnection[];
  now?: number;
}

export function procedureStatus(r: ManualRecord): { label: string; tone: DsTone } {
  if (r.state === 'published') return { label: 'Published v' + r.version, tone: 'ok' };
  if (r.state === 'suspended') return { label: 'Suspended', tone: 'warn' };
  return r.publishedVersion
    ? { label: `Published v${r.publishedVersion}, draft v${r.version}`, tone: 'info' }
    : { label: 'Draft', tone: 'info' };
}

const plural = (n: number, one: string) => n + ' ' + one + (n === 1 ? '' : 's');

export function skillRows({
  procedures,
  skills,
  suggestions = [],
  procedureSuggestions = [],
  services,
  logins,
  agents,
  now = Date.now(),
}: SkillSources): SkillRow[] {
  const serviceName = new Map(services.map((s) => [s.id, s.name]));
  const login = new Map(logins.map((l) => [l.id, l]));
  const live = agents.filter((a) => a.status === 'active' && Date.parse(a.expiresAt) > now);
  const liveAgent = new Map(live.map((a) => [a.id, a]));
  // Vasco and agents read the published version (operating_manual_search):
  // an agent only within its connection's systems.
  const reaches = (sharing: ManualSharing) => [
    ...(sharing.vasco ? ['Vasco'] : []),
    ...sharing.agentIds.flatMap((id) => {
      const agent = liveAgent.get(id);
      const inReach =
        agent &&
        (agent.serviceIds === null ||
          sharing.serviceId === null ||
          agent.serviceIds.includes(sharing.serviceId));
      return inReach ? [agent.name] : [];
    }),
  ];

  const procedureRows = procedures.map((r): SkillRow => {
    // A draft that was never published, or a suspended one, reaches nobody.
    // A draft over a publication reaches staff and whom the published version
    // names (`live`), not whom the draft names.
    const inUse = r.state === 'published' || (r.state === 'draft' && r.publishedVersion !== null);
    const sharing = r.state === 'published' ? r : r.live;
    const audience = inUse ? ['Staff', ...(sharing ? reaches(sharing) : [])] : [];
    const detail = ['Procedure', r.category, plural(r.steps.length, 'step')].filter(Boolean);
    return {
      id: r.id,
      kind: 'procedure',
      title: r.title,
      detail: detail.join(' · '),
      whenToUse: r.whenToUse,
      serviceId: r.serviceId,
      uses: r.serviceId ? (serviceName.get(r.serviceId) ?? 'A removed system') : 'Any system',
      audience,
      status: procedureStatus(r),
      draft: r.state === 'draft',
      waiting: false,
      updatedAt: r.updatedAt,
      byAgent: null,
      text: [r.title, r.category, r.whenToUse, ...r.steps].join(' ').toLowerCase(),
    };
  });

  const signInRows = skills.map((s): SkillRow => {
    const own = s.credentialId ? login.get(s.credentialId) : undefined;
    const service = serviceName.get(s.serviceId) ?? 'a removed system';
    // Agents read a login's skills when the login is not hidden from AI and
    // its service is in the agent's reach (vault-policy.ts `canSee`).
    const readable = s.credentialId
      ? own !== undefined && own.aiUse !== 'off'
      : logins.some((l) => l.serviceId === s.serviceId && l.aiUse !== 'off');
    const audience = readable
      ? live
          .filter((a) => a.serviceIds === null || a.serviceIds.includes(s.serviceId))
          .map((a) => a.name)
      : [];
    return {
      id: s.id,
      kind: 'signin',
      title: s.name,
      detail: 'Sign-in skill',
      whenToUse: s.whenToUse,
      serviceId: s.serviceId,
      uses: s.credentialId ? (own?.name ?? 'A removed login') : 'Every ' + service + ' login',
      audience,
      status: { label: 'Published', tone: 'ok' },
      draft: false,
      waiting: false,
      updatedAt: s.updatedAt,
      byAgent: s.updatedBy.startsWith('AI agent') ? s.updatedBy : null,
      text: [s.name, s.whenToUse, s.instructions].join(' ').toLowerCase(),
    };
  });

  const suggestedRows = suggestions.map((s): SkillRow => ({
    id: s.id,
    kind: 'signin',
    title: s.name,
    detail: 'Sign-in skill · suggested by ' + s.connectionName + (s.replaces ? ' · a change' : ''),
    whenToUse: s.whenToUse,
    serviceId: s.serviceId,
    uses: s.credentialId ? (login.get(s.credentialId)?.name ?? 'A removed login') : 'Every login',
    audience: [],
    status: { label: 'Waiting for you', tone: 'warn' },
    draft: false,
    waiting: true,
    updatedAt: s.suggestedAt,
    byAgent: s.connectionName,
    text: [s.name, s.whenToUse, s.instructions, s.connectionName].join(' ').toLowerCase(),
  }));

  // A suggested change keeps the procedure's system: the agent never sets it.
  const procedureById = new Map(procedures.map((p) => [p.id, p]));
  const suggestedProcedureRows = procedureSuggestions.map((s): SkillRow => {
    const serviceId = (s.procedureId && procedureById.get(s.procedureId)?.serviceId) || null;
    return {
      id: s.id,
      kind: 'procedure',
      title: s.title,
      detail: 'Procedure · suggested by ' + s.connectionName + (s.procedureId ? ' · a change' : ''),
      whenToUse: s.whenToUse,
      serviceId,
      uses: serviceId ? (serviceName.get(serviceId) ?? 'A removed system') : 'Any system',
      audience: [],
      status: { label: 'Waiting for you', tone: 'warn' },
      draft: false,
      waiting: true,
      updatedAt: s.suggestedAt,
      byAgent: s.connectionName,
      text: [s.title, s.category, s.whenToUse, ...s.steps, s.connectionName]
        .join(' ')
        .toLowerCase(),
    };
  });

  // What waits for a person comes first, newest first; then the rest by title.
  return [
    ...[...suggestedRows, ...suggestedProcedureRows].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    ),
    ...[...procedureRows, ...signInRows].sort((a, b) =>
      a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }),
    ),
  ];
}
