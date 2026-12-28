/**
 * OverviewTab — the first thing an admin sees.
 *
 * Answers four questions in order: Is Vasco on (and is the will builder open
 * to clients)? How much is it being used?
 * Is anything waiting for me (leads, knowledge that is not indexed)? And where
 * does Vasco work, and what can it read there? Vasco is one assistant in three
 * places (website, client portal, team); each place gets a card saying who it
 * is for, what it can look up, which of your libraries feed it and the model
 * answering. Everything actionable links to the tab where the action lives.
 *
 * Guidelines: §7, §8.3
 */

import React from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import {
  Power,
  PowerOff,
  ArrowRight,
  AlertTriangle,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Globe,
  Loader2,
  MessageSquare,
  Search,
  UserRound,
} from 'lucide-react';
import { Switch } from '../../../../ui/switch';
import { StatCard } from '../../../layout/page';
import { cn } from '../../../../ui/utils';
import {
  useVascoSurfaces,
  useVascoConfig,
  useToggleVasco,
  useAnalyticsSummary,
  useRagIndexStatus,
  useHandoffs,
} from '../hooks';
import { VASCO_LIBRARIES } from '../../../../../shared/vasco-libraries';
import { formatDate, plural } from '../format';
import { WillBuilderSwitch } from './WillBuilderSwitch';
import type { AIManagementTab, VascoSurfaceId, VascoSurfaceInfo } from '../types';

interface OverviewTabProps {
  onNavigate: (tab: AIManagementTab) => void;
}

// ── Stat tile ──────────────────────────────────────────────────────────────
// The shared StatCard; a figure that leads somewhere is a button to that tab.
function StatTile({
  label,
  value,
  detail,
  tone = 'neutral',
  onClick,
  actionLabel,
}: {
  label: string;
  value: React.ReactNode;
  detail: React.ReactNode;
  tone?: 'neutral' | 'good' | 'warn';
  onClick?: () => void;
  actionLabel?: string;
}) {
  const meta = (
    <>
      {detail}
      {onClick && actionLabel && (
        <span className="mt-2 flex items-center gap-1 font-medium text-nw-violet-600">
          {actionLabel}
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </span>
      )}
    </>
  );
  const card = (
    <StatCard
      label={label}
      value={value}
      meta={meta}
      tone={tone === 'warn' ? 'attention' : 'default'}
    />
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="w-full rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60 [&>.ds-stat]:h-full [&>.ds-stat:hover]:border-violet-300"
      >
        {card}
      </button>
    );
  }
  return card;
}

// ── Surface card ───────────────────────────────────────────────────────────
// One of the three places Vasco works.
const SURFACE_ICON: Record<VascoSurfaceId, React.ElementType> = {
  public: Globe,
  portal: UserRound,
  team: Briefcase,
};

const LIBRARY_NAME = Object.fromEntries(
  VASCO_LIBRARIES.map((library) => [library.id, library.name]),
) as Record<string, string>;

function SurfaceCard({
  surface,
  libraryCounts,
  onNavigate,
}: {
  surface: VascoSurfaceInfo;
  libraryCounts: Record<string, number>;
  onNavigate: (tab: AIManagementTab) => void;
}) {
  const Icon = SURFACE_ICON[surface.id] ?? Globe;
  const headingId = `surface-${surface.id}`;
  return (
    <article
      aria-labelledby={headingId}
      className="flex flex-col rounded-xl border border-gray-100 bg-white p-5 shadow-sm"
    >
      <div className="flex items-start gap-3">
        <div className="shrink-0 rounded-lg bg-purple-50 p-2.5">
          <Icon className="h-5 w-5 text-purple-700" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h4 id={headingId} className="text-sm font-semibold text-gray-900">
            {surface.name}
          </h4>
          <p className="text-xs text-gray-500">{surface.audience}</p>
        </div>
      </div>

      <p className="mt-3 text-sm leading-relaxed text-gray-800">{surface.promise}</p>

      <dl className="mt-4 flex-1 space-y-3 text-xs">
        <div>
          <dt className="mb-1 flex items-center gap-1.5 font-medium text-gray-500">
            <Search className="h-3 w-3" aria-hidden="true" /> Can look up
          </dt>
          <dd>
            <ul className="space-y-0.5 text-gray-700">
              {surface.reads.map((item) => (
                <li key={item} className="flex gap-1.5">
                  <span aria-hidden="true" className="text-purple-400">
                    •
                  </span>
                  {item}
                </li>
              ))}
            </ul>
          </dd>
        </div>
        <div>
          <dt className="mb-1 flex items-center gap-1.5 font-medium text-gray-500">
            <BookOpen className="h-3 w-3" aria-hidden="true" /> Reads from your libraries
          </dt>
          <dd className="flex flex-wrap gap-1.5">
            {surface.libraries.map((library) => (
              <span
                key={library}
                className="rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-gray-700"
              >
                {LIBRARY_NAME[library] ?? library}
                <span className="ml-1 tabular-nums text-gray-400">
                  {libraryCounts[library] ?? 0}
                </span>
              </span>
            ))}
          </dd>
        </div>
        <div>
          <dt className="mb-1 font-medium text-gray-500">Answering model</dt>
          <dd className="text-gray-700">
            {surface.model ? (
              <span className="font-mono">{surface.model}</span>
            ) : (
              <span className="text-amber-700">Could not be worked out</span>
            )}
            <span className="mt-0.5 block text-gray-400">
              The best your OpenAI key can serve. Pin one with the{' '}
              <span className="font-mono">{surface.modelSetting}</span> secret.
            </span>
          </dd>
        </div>
      </dl>

      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t border-gray-100 pt-3">
        <button
          type="button"
          onClick={() => onNavigate('prompts')}
          className="inline-flex items-center gap-1 text-xs font-medium text-purple-700 hover:underline"
        >
          House instructions <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onNavigate('knowledge')}
          className="inline-flex items-center gap-1 text-xs font-medium text-purple-700 hover:underline"
        >
          Libraries <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}

// ── Main ───────────────────────────────────────────────────────────────────
export function OverviewTab({ onNavigate }: OverviewTabProps) {
  const {
    data: vascoConfig,
    isLoading: configLoading,
    isError: configFailed,
    refetch: refetchConfig,
  } = useVascoConfig();
  const toggleVasco = useToggleVasco();
  const {
    data: analytics,
    isLoading: analyticsLoading,
    isError: analyticsFailed,
  } = useAnalyticsSummary();
  const { data: index, isFetched: indexFetched } = useRagIndexStatus();
  const { data: newLeads, isError: leadsFailed } = useHandoffs('new');
  // getStatus returns null when the request fails.
  const indexFailed = indexFetched && !index;
  const {
    data: surfaces,
    isLoading: surfacesLoading,
    isError: surfacesFailed,
    refetch: refetchSurfaces,
  } = useVascoSurfaces();

  const enabled = vascoConfig?.enabled ?? false;

  const ratings = (analytics?.totalFeedbackPositive ?? 0) + (analytics?.totalFeedbackNegative ?? 0);
  const helpfulPct =
    ratings > 0 ? Math.round(((analytics?.totalFeedbackPositive ?? 0) / ratings) * 100) : null;

  const indexedSources = (index?.articles.length ?? 0) + (index?.kbEntries.length ?? 0);
  const waiting = (index?.pendingArticles ?? 0) + (index?.pendingKbEntries ?? 0);
  const knowledgeNeedsAttention = !!index && (waiting > 0 || index.staleSources > 0);

  const chartData = (analytics?.last7Days ?? []).map((day) => ({
    date: new Date(day.date).toLocaleDateString('en-ZA', { day: '2-digit', month: 'short' }),
    Messages: day.messages,
    Conversations: day.sessions,
  }));

  return (
    <div className="space-y-6">
      {/* ── Vasco switch ─────────────────────────────────────────────── */}
      <section
        className={cn(
          'rounded-xl border shadow-sm p-5 flex flex-col sm:flex-row sm:items-center gap-4',
          enabled ? 'bg-white border-green-200' : 'bg-white border-gray-200',
        )}
        aria-labelledby="vasco-switch-heading"
      >
        <div className={cn('p-3 rounded-xl shrink-0', enabled ? 'bg-green-50' : 'bg-gray-100')}>
          {enabled ? (
            <Power className="h-6 w-6 text-green-600" />
          ) : (
            <PowerOff className="h-6 w-6 text-gray-400" />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <h2 id="vasco-switch-heading" className="text-base font-semibold text-gray-900">
            {configLoading
              ? 'Checking Vasco…'
              : configFailed
                ? "Couldn't check whether Vasco is on"
                : enabled
                  ? 'Vasco is live on the public website'
                  : 'Vasco is switched off on the public website'}
          </h2>
          <p className="text-sm text-gray-500 mt-0.5">
            {configFailed && (
              <>
                The switch is locked until its state loads.{' '}
                <button
                  type="button"
                  onClick={() => void refetchConfig()}
                  className="font-medium text-nw-violet underline-offset-2 hover:underline"
                >
                  Try again
                </button>{' '}
              </>
            )}
            This switch controls the chat widget visitors see on the website. Logged-in clients
            always have their portal assistant.
            {vascoConfig && (
              <span className="text-gray-400">
                {' '}
                Last changed {formatDate(vascoConfig.updatedAt)}.
              </span>
            )}
          </p>
        </div>
        <label className="flex items-center gap-3 shrink-0 cursor-pointer">
          <span className="text-sm font-medium text-gray-700">
            {configFailed ? '—' : enabled ? 'On' : 'Off'}
          </span>
          <Switch
            checked={enabled}
            onCheckedChange={(checked) => toggleVasco.mutate(checked)}
            disabled={toggleVasco.isPending || configLoading || configFailed}
            aria-label="Vasco public website chat"
          />
        </label>
      </section>

      {/* ── Will builder switch ──────────────────────────────────────── */}
      <WillBuilderSwitch />

      {/* ── Stat tiles ───────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 xl:[&>*:last-child:nth-child(odd)]:col-span-1">
        <StatTile
          label="Conversations, last 7 days"
          value={analyticsLoading ? '…' : analyticsFailed ? '—' : (analytics?.totalSessions ?? 0)}
          detail={
            analyticsLoading
              ? ''
              : analyticsFailed
                ? "Couldn't load"
                : plural(analytics?.totalMessages ?? 0, 'message')
          }
        />
        <StatTile
          label="Answers rated helpful"
          value={analyticsLoading ? '…' : helpfulPct === null ? '—' : `${helpfulPct}%`}
          detail={
            analyticsFailed
              ? "Couldn't load"
              : analyticsLoading
                ? ''
                : ratings === 0
                  ? 'No ratings yet'
                  : `from ${plural(ratings, 'rating')}`
          }
          tone={helpfulPct !== null && helpfulPct >= 70 ? 'good' : 'neutral'}
          onClick={() => onNavigate('feedback')}
          actionLabel="Read feedback"
        />
        <StatTile
          label="Leads waiting for a call"
          value={leadsFailed ? '—' : newLeads ? newLeads.length : '…'}
          detail={
            leadsFailed
              ? "Couldn't load"
              : !newLeads
                ? ''
                : newLeads.length > 0
                  ? 'Visitors who asked to speak to an adviser'
                  : 'Nobody is waiting right now'
          }
          tone={newLeads && newLeads.length > 0 ? 'warn' : 'neutral'}
          onClick={() => onNavigate('leads')}
          actionLabel="Open leads"
        />
        <StatTile
          label="Knowledge Vasco can use"
          value={index ? indexedSources : indexFailed ? '—' : '…'}
          detail={
            !index ? (
              indexFailed ? (
                "Couldn't load"
              ) : (
                ''
              )
            ) : knowledgeNeedsAttention ? (
              <span className="inline-flex items-center gap-1 text-amber-700">
                <AlertTriangle className="h-3 w-3" />
                {waiting > 0
                  ? `${plural(waiting, 'source')} waiting to be indexed`
                  : `${plural(index.staleSources, 'stale source')} to remove`}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-green-700">
                <CheckCircle2 className="h-3 w-3" />
                {`${plural(index.articles.length, 'article')} · ${plural(index.kbEntries.length, 'entry', 'entries')}`}
              </span>
            )
          }
          tone={knowledgeNeedsAttention ? 'warn' : 'neutral'}
          onClick={() => onNavigate('knowledge')}
          actionLabel="Manage knowledge"
        />
      </div>

      {/* ── Usage ────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 bg-white rounded-xl border border-gray-100 shadow-sm p-5">
          <h3 className="text-sm font-semibold text-gray-900 mb-1">
            Conversations over the last 7 days
          </h3>
          <p className="text-xs text-gray-500 mb-4">
            Public website only. One conversation can hold many messages.
          </p>
          {analyticsLoading ? (
            <div className="h-56 flex items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-purple-600" />
            </div>
          ) : analyticsFailed ? (
            <div className="h-56 flex items-center justify-center text-sm text-gray-500">
              Couldn&apos;t load the conversation figures.
            </div>
          ) : chartData.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-sm text-gray-500">
              No conversations yet.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 12 }} stroke="#9aa3b2" />
                  <YAxis tick={{ fontSize: 12 }} stroke="#9aa3b2" allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid #e2ddd3',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Area
                    type="monotone"
                    dataKey="Messages"
                    stroke="#5b21b6"
                    fill="#5b21b6"
                    fillOpacity={0.1}
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="Conversations"
                    stroke="#1d4ed8"
                    fill="#1d4ed8"
                    fillOpacity={0.1}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="bg-white rounded-xl border border-gray-100 shadow-sm p-5">
          <div className="flex items-center gap-2 mb-1">
            <MessageSquare className="h-4 w-4 text-gray-500" />
            <h3 className="text-sm font-semibold text-gray-900">What people ask about</h3>
          </div>
          <p className="text-xs text-gray-500 mb-4">Most common topics in the last 7 days.</p>
          {analytics && analytics.topTopics.length > 0 ? (
            <ol className="space-y-3">
              {analytics.topTopics.slice(0, 8).map((topic, idx) => {
                const max = analytics.topTopics[0].count;
                const pct = max > 0 ? (topic.count / max) * 100 : 0;
                return (
                  <li key={topic.topic} className="flex items-center gap-3">
                    <span className="text-xs text-gray-400 w-4 text-right tabular-nums">
                      {idx + 1}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-medium text-gray-700 truncate">
                          {topic.topic}
                        </span>
                        <span className="text-xs text-gray-500 ml-2 shrink-0 tabular-nums">
                          {topic.count}
                        </span>
                      </div>
                      <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-purple-500 rounded-full"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="text-sm text-gray-500 py-6 text-center">
              {analyticsFailed ? "Couldn't load the topics." : 'No topics recorded yet.'}
            </p>
          )}
        </section>
      </div>

      {/* ── Where Vasco works ────────────────────────────────────────── */}
      <section aria-labelledby="surfaces-heading" className="space-y-3">
        <div>
          <h3 id="surfaces-heading" className="text-sm font-semibold text-gray-900">
            Where Vasco works
          </h3>
          <p className="mt-0.5 text-xs text-gray-500">
            One assistant in three places. Each reads only what its audience may see: your libraries
            for general and technical material, and the platform itself for client and practice
            figures.
          </p>
        </div>

        {surfaces && !surfaces.configured && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              No OpenAI key is set, so Vasco cannot answer anywhere. Add{' '}
              <span className="font-mono">OPENAI_API_KEY</span> under Supabase → Edge Functions →
              Secrets.
            </span>
          </div>
        )}

        {surfacesLoading ? (
          <div className="flex items-center justify-center rounded-xl border border-gray-100 bg-white py-10 shadow-sm">
            <Loader2 className="h-5 w-5 animate-spin text-purple-600" />
          </div>
        ) : surfacesFailed || !surfaces ? (
          <div className="rounded-xl border border-gray-100 bg-white p-6 text-center text-sm text-gray-500 shadow-sm">
            Couldn&apos;t load where Vasco works.{' '}
            <button
              type="button"
              onClick={() => void refetchSurfaces()}
              className="font-medium text-nw-violet underline-offset-2 hover:underline"
            >
              Try again
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {surfaces.surfaces.map((surface) => (
              <SurfaceCard
                key={surface.id}
                surface={surface}
                libraryCounts={surfaces.libraries}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
