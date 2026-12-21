/**
 * Every skill in one list: the procedures staff, Vasco and chosen agents
 * follow (once To-Do → Skills), the sign-in skills agents read for a login,
 * and the sign-in skills agents suggested, which wait for a super admin.
 * A procedure opens as ?procedure=<id>, a sign-in skill as ?skill=<id> and a
 * suggestion as ?suggestion=<id>.
 */
import { useMemo, useState } from 'react';
import { BookOpen, ChevronDown, KeyRound, Map as MapIcon, Plus, Search } from 'lucide-react';
import { Button } from '../../../ui/button';
import { Input } from '../../../ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../ui/dropdown-menu';
import {
  DsCard,
  DsMeta,
  DsPill,
  DsSegmented,
  DsState,
  ErrorState,
  Notice,
} from '../../layout/page';
import { FilterChip } from '../../layout/page/FilterControls';
import { useDebouncedValue } from '../../../../shared/hooks/useDebouncedValue';
import { renderPlatformGuide } from '../../../../shared/platform-guide';
import {
  useAgents,
  useLogins,
  useProcedures,
  useServices,
  useSkills,
  useProcedureSuggestions,
  useSuggestions,
} from './hooks';
import { errorText } from './api';
import { Loading } from './parts';
import { formatDate } from './format';
import { PreviewDialog } from './PreviewDialog';
import { skillRows, type SkillRow } from './skillRows';

type Show = 'all' | 'waiting' | 'drafts' | 'procedure' | 'signin';
const ALL_SYSTEMS = 'all';

const SHOW: { value: Show; label: string; keep: (r: SkillRow) => boolean }[] = [
  { value: 'all', label: 'All', keep: () => true },
  { value: 'waiting', label: 'Waiting for you', keep: (r) => r.waiting },
  { value: 'drafts', label: 'Drafts', keep: (r) => r.draft },
  { value: 'procedure', label: 'Procedures', keep: (r) => r.kind === 'procedure' },
  { value: 'signin', label: 'Sign-in skills', keep: (r) => r.kind === 'signin' },
];

function Row({ row, onOpen }: { row: SkillRow; onOpen: () => void }) {
  const Icon = row.kind === 'procedure' ? BookOpen : KeyRound;
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="grid w-full gap-2 px-5 py-3 text-left transition-colors hover:bg-nw-paper sm:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto] sm:items-start sm:gap-4"
      >
        <span className="flex min-w-0 items-start gap-3">
          <Icon className="mt-0.5 h-4 w-4 shrink-0 text-nw-violet" aria-hidden="true" />
          <span className="grid min-w-0 gap-0.5 [overflow-wrap:anywhere]">
            <span className="font-medium text-nw-ink">{row.title}</span>
            <DsMeta>{row.detail}</DsMeta>
            {row.whenToUse && <span className="text-[13px] text-nw-text-3">{row.whenToUse}</span>}
          </span>
        </span>
        <span className="min-w-0 pl-7 text-[13px] text-nw-text-2 [overflow-wrap:anywhere] sm:pl-0">
          <span className="sm:hidden">Uses: </span>
          {row.uses}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-1 pl-7 sm:pl-0">
          <span className="sr-only">Who can use it: </span>
          {row.audience.length ? (
            row.audience.map((who) => (
              <span
                key={who}
                className="rounded border border-nw-line bg-white px-2 py-0.5 text-xs text-nw-text-2"
              >
                {who}
              </span>
            ))
          ) : (
            <DsMeta>Not yet in use</DsMeta>
          )}
        </span>
        <span className="flex flex-wrap items-center gap-2 pl-7 sm:grid sm:justify-items-end sm:gap-1 sm:pl-0">
          <DsPill tone={row.status.tone}>{row.status.label}</DsPill>
          <DsMeta>
            {formatDate(row.updatedAt)}
            {row.byAgent ? ' by ' + row.byAgent : ''}
          </DsMeta>
        </span>
      </button>
    </li>
  );
}

export function SkillsTab({
  onOpenSkill,
  onOpenProcedure,
  onOpenSuggestion,
}: {
  onOpenSkill: (id: string, from?: { serviceId?: string }) => void;
  onOpenProcedure: (id: string) => void;
  onOpenSuggestion: (id: string, kind: SkillRow['kind']) => void;
}) {
  const [query, setQuery] = useState('');
  // Past the server's limit the full list is cut short, so words go to the
  // server too; below it the list is whole and the box filters it here.
  const library = useProcedures();
  const settled = useDebouncedValue(query.trim(), 300);
  const searched = useProcedures(library.data?.more ? settled : '');
  const procedures = library.data?.more && settled ? searched : library;
  const skills = useSkills();
  const suggestions = useSuggestions();
  const procedureSuggestions = useProcedureSuggestions();
  const services = useServices();
  const logins = useLogins();
  const agents = useAgents();
  const [show, setShow] = useState<Show>('all');
  const [system, setSystem] = useState(ALL_SYSTEMS);
  const [guideOpen, setGuideOpen] = useState(false);

  const sources = [procedures, skills, suggestions, procedureSuggestions, services, logins, agents];
  const rows = useMemo(
    () =>
      skillRows({
        procedures: procedures.data?.items ?? [],
        skills: skills.data ?? [],
        suggestions: suggestions.data?.items ?? [],
        procedureSuggestions: procedureSuggestions.data?.items ?? [],
        services: services.data ?? [],
        logins: logins.data ?? [],
        agents: agents.data?.items ?? [],
      }),
    [
      procedures.data,
      skills.data,
      suggestions.data,
      procedureSuggestions.data,
      services.data,
      logins.data,
      agents.data,
    ],
  );

  if (sources.some((s) => s.isLoading)) return <Loading what="skills" />;
  const failed = sources.filter((s) => s.error);
  if (failed.length)
    return (
      <ErrorState
        title="Skills did not load"
        description={errorText(failed[0].error)}
        onRetry={() => failed.forEach((s) => void s.refetch())}
      />
    );

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = rows.filter(
    (r) =>
      (system === ALL_SYSTEMS || r.serviceId === system) && words.every((w) => r.text.includes(w)),
  );
  const waiting = rows.filter((r) => r.waiting).length;
  // "Waiting for you" is offered only while something waits.
  const shown = SHOW.filter((s) => s.value !== 'waiting' || waiting || show === 'waiting');
  const keep = SHOW.find((s) => s.value === show)!.keep;
  const visible = found.filter(keep);
  const systemOptions = (services.data ?? []).map((s) => ({
    value: s.id,
    label: s.name,
    count: rows.filter((r) => r.serviceId === s.id).length,
  }));

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-nw-text-3"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search skills"
            aria-label="Search skills"
            className="pl-9"
          />
        </div>
        <FilterChip
          label="System"
          value={system}
          allValue={ALL_SYSTEMS}
          allLabel="All systems"
          options={systemOptions}
          onChange={setSystem}
        />
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setGuideOpen(true)}>
            <MapIcon aria-hidden="true" />
            Platform map
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button>
                <Plus aria-hidden="true" />
                New skill
                <ChevronDown aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-w-72">
              <DropdownMenuItem onSelect={() => onOpenProcedure('new')} className="grid gap-0.5">
                <span className="font-medium">Procedure</span>
                <span className="text-xs text-nw-text-3">
                  Steps staff, Vasco and chosen agents follow
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  onOpenSkill('new', system === ALL_SYSTEMS ? undefined : { serviceId: system })
                }
                className="grid gap-0.5"
              >
                <span className="font-medium">Sign-in skill</span>
                <span className="text-xs text-nw-text-3">
                  How an agent works with a system&apos;s logins
                </span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {waiting > 0 && show !== 'waiting' && (
        <Notice
          kind="attention"
          title={
            waiting === 1
              ? '1 skill suggested by an agent is waiting for you.'
              : waiting + ' skills suggested by agents are waiting for you.'
          }
          action={
            <Button variant="outline" size="sm" onClick={() => setShow('waiting')}>
              Review suggestions
            </Button>
          }
        >
          No agent follows a suggestion until a super admin publishes it.
        </Notice>
      )}

      <DsSegmented
        label="Show"
        value={show}
        onChange={setShow}
        options={shown.map((s) => ({
          value: s.value,
          label: (
            <>
              {s.label}
              <span className="tabular-nums opacity-70">{found.filter(s.keep).length}</span>
            </>
          ),
        }))}
      />

      {procedures.data?.more && (
        <Notice
          title={
            procedures === searched
              ? 'Showing the first 500 procedures that match.'
              : 'Showing the first 500 procedures.'
          }
        >
          {procedures === searched
            ? 'Add words to narrow the search.'
            : 'Search to find one that is not listed.'}
        </Notice>
      )}

      <DsCard>
        <div className="hidden gap-4 border-b border-nw-line px-5 py-2 text-xs font-medium text-nw-text-3 sm:grid sm:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto]">
          <span>Skill</span>
          <span>Login it uses</span>
          <span>Who can use it</span>
          <span className="text-right">Status</span>
        </div>
        {visible.length ? (
          <ul className="divide-y divide-nw-line">
            {visible.map((row) => (
              <Row
                key={(row.waiting ? 'suggestion-' : '') + row.kind + row.id}
                row={row}
                onOpen={() =>
                  row.waiting
                    ? onOpenSuggestion(row.id, row.kind)
                    : row.kind === 'procedure'
                      ? onOpenProcedure(row.id)
                      : onOpenSkill(row.id)
                }
              />
            ))}
          </ul>
        ) : show === 'waiting' && !waiting ? (
          <DsState icon={<BookOpen />} title="Nothing is waiting for you">
            When an agent suggests a skill, it appears here until you publish or discard it.
          </DsState>
        ) : rows.length ? (
          <DsState icon={<Search />} title="No skills match">
            Try another word, or show every system.
          </DsState>
        ) : (
          <DsState icon={<BookOpen />} title="No skills yet">
            Start with the job you most often ask an agent or a colleague to do, such as downloading
            a monthly statement from a provider.
          </DsState>
        )}
      </DsCard>

      {guideOpen && (
        <PreviewDialog
          title="Navigate Wealth platform map"
          text={renderPlatformGuide()}
          onClose={() => setGuideOpen(false)}
        />
      )}
    </div>
  );
}
