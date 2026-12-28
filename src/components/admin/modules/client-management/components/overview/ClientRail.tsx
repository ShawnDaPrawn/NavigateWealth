/**
 * The right-hand rail of the adviser's client Overview: who the client is,
 * their balance sheet, their family, the papers still missing and the latest
 * activity. Short reference cards, read at a glance beside the work column.
 */
import { useState, type ReactNode } from 'react';
import { RELATIONSHIP_OPTIONS, answerLabel } from '@/shared/client-profile';
import { cn } from '../../../../../ui/utils';
import { DsButton } from '../../../../layout/page';
import { calcAge, fmt, fmtDate, fmtDateTime } from '../clientOverview/format';
import { glanceFacts } from '../clientOverview/recordSummary';
import type { ClientOverviewData } from '../clientOverview/useClientOverviewData';

type Overview = ClientOverviewData;

const money = (n: number) => fmt(Math.round(n)).replace('R ', 'R\u00a0');

const UNKNOWN = new Set(['Not recorded', 'Not completed']);

function RailCard({
  id,
  title,
  aside,
  children,
}: {
  id: string;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="ds-card min-w-0 overflow-hidden" aria-labelledby={id}>
      <div className="flex min-h-[52px] items-center justify-between gap-3 border-b border-nw-line-soft px-5 py-2">
        <h2 id={id} className="ds-h2 !text-[14px]">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function ClientCard({ overview, onOpen }: { overview: Overview; onOpen?: () => void }) {
  const facts = glanceFacts(overview.p, overview.age);
  return (
    <RailCard
      id="overview-client-title"
      title="Client"
      aside={
        onOpen && (
          <DsButton size="sm" variant="ghost" className="-mr-2 print:hidden" onClick={onOpen}>
            Open personal details
          </DsButton>
        )
      }
    >
      <dl className="px-5 py-2">
        {facts.map((fact) => (
          <div key={fact.label} className="flex items-baseline justify-between gap-4 py-[5px]">
            <dt className="shrink-0 text-[13px] text-nw-muted">{fact.label}</dt>
            <dd
              className={cn(
                'min-w-0 break-words text-right text-[13px]',
                UNKNOWN.has(fact.value) ? 'text-nw-muted' : 'font-medium text-nw-ink',
              )}
            >
              {fact.value}
            </dd>
          </div>
        ))}
      </dl>
    </RailCard>
  );
}

interface AssetLine {
  id?: string;
  name?: string;
  type?: string;
  value?: number;
}
interface DebtLine {
  id?: string;
  name?: string;
  type?: string;
  outstandingBalance?: number;
  monthlyPayment?: number;
  interestRate?: number;
}

function Line({ label, sub, value }: { label: string; sub?: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-[5px] text-[13px]">
      <span className="flex min-w-0 flex-col">
        <span className="break-words text-nw-text">{label}</span>
        {sub && <span className="ds-meta !text-[12px]">{sub}</span>}
      </span>
      <span className="shrink-0 tabular-nums text-nw-ink">{value}</span>
    </div>
  );
}

function BalanceSheetCard({ overview }: { overview: Overview }) {
  const assets = (overview.p?.assets ?? []) as AssetLine[];
  const debts = (overview.p?.liabilities ?? []) as DebtLine[];
  const total = overview.totalAssets + overview.totalLiabilities;
  return (
    <RailCard id="overview-balance-title" title="Balance sheet">
      <div className="px-5 py-3">
        {total > 0 && (
          <div
            className="mb-3 flex h-2 gap-0.5 overflow-hidden rounded-full"
            role="img"
            aria-label={`Debt is ${Math.round((overview.totalLiabilities / Math.max(overview.totalAssets, 1)) * 100)}% of assets`}
          >
            <span
              className="bg-nw-ink"
              style={{ width: `${(overview.totalAssets / total) * 100}%` }}
            />
            <span
              className="bg-[#d3ccbf]"
              style={{ width: `${(overview.totalLiabilities / total) * 100}%` }}
            />
          </div>
        )}
        <div className="flex items-baseline justify-between py-1">
          <span className="ds-lbl flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-nw-ink" aria-hidden="true" />
            Assets
          </span>
          <span className="font-semibold tabular-nums text-nw-ink">
            {money(overview.totalAssets)}
          </span>
        </div>
        {assets.length === 0 ? (
          <p className="ds-meta py-1">No assets recorded.</p>
        ) : (
          assets.map((a, i) => (
            <Line
              key={a.id ?? i}
              label={a.name || a.type || 'Asset'}
              value={money(Number(a.value) || 0)}
            />
          ))
        )}
        <div className="mt-2 flex items-baseline justify-between border-t border-nw-line-soft pb-1 pt-3">
          <span className="ds-lbl flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-[#d3ccbf]" aria-hidden="true" />
            Debt
          </span>
          <span className="font-semibold tabular-nums text-nw-ink">
            {money(overview.totalLiabilities)}
          </span>
        </div>
        {debts.length === 0 ? (
          <p className="ds-meta py-1">No debt recorded.</p>
        ) : (
          debts.map((l, i) => (
            <Line
              key={l.id ?? i}
              label={l.name || l.type || 'Debt'}
              sub={
                (l.monthlyPayment ?? 0) > 0
                  ? `${money(Number(l.monthlyPayment))} pm${(l.interestRate ?? 0) > 0 ? ` at ${l.interestRate}%` : ''}`
                  : undefined
              }
              value={money(Number(l.outstandingBalance) || 0)}
            />
          ))
        )}
        {overview.totalMonthlyDebt > 0 && (
          <div className="mt-2 flex justify-between rounded-md bg-nw-paper-3 px-3 py-2 text-[13px]">
            <span className="text-nw-muted">Debt repayments</span>
            <span className="font-semibold tabular-nums text-nw-ink">
              {money(overview.totalMonthlyDebt)} pm
            </span>
          </div>
        )}
      </div>
    </RailCard>
  );
}

interface FamilyMember {
  id: string;
  fullName: string;
  relationship?: string;
  dateOfBirth?: string;
  isFinanciallyDependent?: boolean;
  isIncludedInEstatePlanning?: boolean;
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');

function FamilyCard({ overview }: { overview: Overview }) {
  const members = (overview.p?.familyMembers ?? []) as FamilyMember[];
  const dependent = members.filter((m) => m.isFinanciallyDependent).length;
  return (
    <RailCard
      id="overview-family-title"
      title="Family"
      aside={
        members.length > 0 ? (
          <span className="ds-meta">
            {dependent === 0 ? 'No dependants' : `${dependent} dependent`}
          </span>
        ) : undefined
      }
    >
      {members.length === 0 ? (
        <p className="ds-meta px-5 py-4">No family recorded. Add them on Personal details.</p>
      ) : (
        <ul className="px-5 py-2">
          {members.map((m) => {
            const age = calcAge(m.dateOfBirth);
            return (
              <li key={m.id} className="flex items-center gap-3 py-2">
                <span
                  aria-hidden="true"
                  className="grid size-8 shrink-0 place-items-center rounded-full bg-nw-paper-2 text-[11px] font-semibold text-nw-text"
                >
                  {initials(m.fullName)}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[13px] font-semibold text-nw-ink">
                    {m.fullName}
                  </span>
                  <span className="ds-meta !text-[12px]">
                    {[
                      answerLabel(RELATIONSHIP_OPTIONS, m.relationship),
                      age !== null ? `${age}` : null,
                      m.isIncludedInEstatePlanning ? 'in estate plan' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                {m.isFinanciallyDependent && <span className="ds-pill info">Dependent</span>}
              </li>
            );
          })}
        </ul>
      )}
    </RailCard>
  );
}

/** What is missing leads; what is on file waits behind one button. */
function DocumentsCard({ overview }: { overview: Overview }) {
  const [showOnFile, setShowOnFile] = useState(false);
  const docs = overview.documentChecklist.filter((d) => d.status !== 'not-applicable');
  const onFile = docs.filter((d) => d.status === 'available');
  // Identity and income papers by name; a missing policy document or needs
  // analysis is counted, since "Needs attention" and "The plan" name those.
  const missing = docs.filter(
    (d) => d.status !== 'available' && (d.category === 'fica' || d.category === 'income'),
  );
  const missingPolicies = docs.filter((d) => d.status !== 'available' && d.category === 'policies');
  const missingFnas = docs.filter((d) => d.status !== 'available' && d.category === 'fna');
  const counted = [
    { label: 'Policy documents', count: missingPolicies.length },
    { label: 'Needs analyses', count: missingFnas.length },
  ].filter((c) => c.count > 0);
  const share = docs.length > 0 ? onFile.length / docs.length : 0;
  return (
    <RailCard
      id="overview-docs-title"
      title="Documents"
      aside={
        docs.length > 0 ? (
          <span className="ds-meta tabular-nums">
            {onFile.length} of {docs.length} on file
          </span>
        ) : undefined
      }
    >
      <div className="px-5 py-3">
        {docs.length > 0 && (
          <span
            className={cn('ds-meter block', share === 1 ? 'ok' : share >= 0.5 ? 'warn' : 'bad')}
            role="img"
            aria-label={`${onFile.length} of ${docs.length} documents on file`}
          >
            <i style={{ width: `${Math.max(share * 100, 2)}%` }} />
          </span>
        )}
        {missing.length + counted.length === 0 ? (
          <p className="ds-meta pt-3">Everything expected is on file.</p>
        ) : (
          <ul className="pt-2" aria-label="Missing documents">
            {missing.map((doc) => (
              <li key={doc.id} className="flex items-center gap-2.5 py-[5px] text-[13px]">
                <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-[#b45309]" />
                <span className="min-w-0 flex-1 text-nw-text">{doc.label}</span>
                <span className="text-[12px] font-medium text-[#92400e]">Missing</span>
              </li>
            ))}
            {counted.map((c) => (
              <li key={c.label} className="flex items-center gap-2.5 py-[5px] text-[13px]">
                <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-[#b45309]" />
                <span className="min-w-0 flex-1 text-nw-text">{c.label}</span>
                <span className="text-[12px] font-medium tabular-nums text-[#92400e]">
                  {c.count} missing
                </span>
              </li>
            ))}
          </ul>
        )}
        {showOnFile && (
          <ul className="mt-2 border-t border-nw-line-soft pt-2" aria-label="Every document">
            {docs.map((doc) => {
              const ok = doc.status === 'available';
              return (
                <li key={doc.id} className="flex items-center gap-2.5 py-[5px] text-[13px]">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'size-1.5 shrink-0 rounded-full',
                      ok ? 'bg-[#15803d]' : 'bg-[#b45309]',
                    )}
                  />
                  <span className="min-w-0 flex-1 text-nw-text">{doc.label}</span>
                  <span
                    className={cn(
                      'text-[12px] font-medium',
                      ok ? 'text-[#15803d]' : 'text-[#92400e]',
                    )}
                  >
                    {ok ? 'On file' : 'Missing'}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {docs.length > 0 && (
        <div className="border-t border-nw-line-soft px-3 py-1.5 print:hidden">
          <DsButton size="sm" variant="ghost" onClick={() => setShowOnFile((v) => !v)}>
            {showOnFile ? 'Hide the list' : 'Show every document'}
          </DsButton>
        </div>
      )}
    </RailCard>
  );
}

function ActivityCard({ overview }: { overview: Overview }) {
  const events = overview.enrichedActivityEvents;
  return (
    <RailCard id="overview-activity-title" title="Recent activity">
      {overview.loadingActivity ? (
        <p className="ds-meta px-5 py-4">Loading activity</p>
      ) : events.length === 0 ? (
        <p className="ds-meta px-5 py-4">No activity recorded yet.</p>
      ) : (
        <ol className="px-5 py-3">
          {overview.visibleEvents.map((event) => (
            <li key={event.id} className="relative flex gap-3 pb-3 last:pb-0">
              <span
                aria-hidden="true"
                className={cn(
                  'mt-[5px] size-2 shrink-0 rounded-full',
                  event.success === false ? 'bg-[#b91c1c]' : 'bg-nw-line-strong',
                )}
              />
              <span className="flex min-w-0 flex-col">
                <span className="text-[13px] text-nw-ink">
                  <span className="font-semibold">{event.label}</span>
                  {event.detail && <span className="text-nw-text">: {event.detail}</span>}
                </span>
                <span className="flex flex-wrap items-center gap-x-2">
                  <span className="ds-meta !text-[12px]" title={fmtDateTime(event.timestamp)}>
                    {fmtDate(event.timestamp)}
                  </span>
                  {event.success === false && (
                    <span className="text-[12px] font-semibold text-[#b91c1c]">Failed</span>
                  )}
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {events.length > overview.visibleEvents.length || overview.activityExpanded ? (
        <div className="border-t border-nw-line-soft px-3 py-1.5 print:hidden">
          <DsButton
            size="sm"
            variant="ghost"
            onClick={() => overview.setActivityExpanded(!overview.activityExpanded)}
          >
            {overview.activityExpanded ? 'Show fewer' : `Show all ${events.length}`}
          </DsButton>
        </div>
      ) : null}
    </RailCard>
  );
}

export function ClientRail({
  overview,
  onOpenPersonal,
}: {
  overview: Overview;
  onOpenPersonal?: () => void;
}) {
  return (
    <aside className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-1" aria-label="Client record">
      <ClientCard overview={overview} onOpen={onOpenPersonal} />
      <BalanceSheetCard overview={overview} />
      <FamilyCard overview={overview} />
      <DocumentsCard overview={overview} />
      <ActivityCard overview={overview} />
    </aside>
  );
}
