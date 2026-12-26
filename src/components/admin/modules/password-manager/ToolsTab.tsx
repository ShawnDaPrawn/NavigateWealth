/** What agents can do on the hub: each tool in plain words, and who has it switched on. */
import {
  DsCard,
  DsCardBody,
  DsCardHead,
  DsMeta,
  DsPill,
  DsSection,
  type DsTone,
} from '../../layout/page';
import {
  hubAreas,
  hubSwitches,
  hubTools,
  type HubArea,
  type HubTool,
} from '../../../../shared/agent-hub-tools';
import { useAgents } from './hooks';

const RULES = [
  ['Its own sign-in.', 'Each agent connects as itself, so every change says who made it.'],
  ['Off until you say.', 'A new tool is off for every agent until you switch it on.'],
  ['Written down.', 'What an agent reads and changes is in Activity.'],
  ['Checked first.', 'Changes are checked before they are saved, and a person approves the work.'],
  ['One stop switch.', 'Pause all, under Agents, stops every tool at once.'],
];

/** Side by side on a wide screen; the order reads down each column. */
const COLUMNS: HubArea[][] = [
  ['tasks'],
  ['skills', 'submissions'],
  ['clients', 'logins', 'platform'],
];

const DOES: Record<HubTool['does'], { label: string; tone: DsTone }> = {
  reads: { label: 'Reads', tone: 'neutral' },
  writes: { label: 'Writes', tone: 'info' },
  asks: { label: 'Asks you', tone: 'warn' },
};

export function ToolsTab() {
  return (
    <div className="grid gap-5">
      <DsCard>
        <DsCardHead title="Every tool follows the same five rules" />
        <DsCardBody>
          <ul className="grid gap-4 text-[13px] text-nw-text-2 sm:grid-cols-2 xl:grid-cols-5">
            {RULES.map(([rule, meaning]) => (
              <li key={rule}>
                <strong className="font-semibold text-nw-ink">{rule}</strong> {meaning}
              </li>
            ))}
          </ul>
        </DsCardBody>
      </DsCard>

      <DsSection title="On the hub" titleId="hub-tools">
        <DsMeta>Switch them on or off for one agent under Agents → Change.</DsMeta>
        <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
          {COLUMNS.map((areas) => (
            <div key={areas[0]} className="grid min-w-0 gap-3">
              {areas.map((area) => (
                <AreaCard key={area} area={area} />
              ))}
            </div>
          ))}
        </div>
      </DsSection>
    </div>
  );
}

function AreaCard({ area }: { area: HubArea }) {
  const agents = useAgents().data?.items.filter((a) => a.status !== 'revoked');
  const tools = hubTools.filter((t) => t.area === area);
  const older = tools.filter((t) => t.older);
  const switches = [...new Set(tools.flatMap((t) => t.switch ?? []))];
  return (
    <DsCard aria-labelledby={'hub-' + area}>
      <DsCardHead title={<span id={'hub-' + area}>{hubAreas[area]}</span>} />
      <ul className="divide-y divide-nw-line-soft px-5">
        {tools
          .filter((t) => !t.older)
          .map((t) => (
            <li key={t.name} className="flex items-start justify-between gap-3 py-2.5">
              <span className="min-w-0">
                <code className="text-[13px] font-medium break-words text-nw-ink">{t.name}</code>
                <span className="block text-[13px] text-nw-text-3">{t.about}</span>
              </span>
              <DsPill tone={DOES[t.does].tone} className="shrink-0">
                {DOES[t.does].label}
              </DsPill>
            </li>
          ))}
      </ul>
      <div className="grid gap-1 border-t border-nw-line px-5 py-3 text-[13px] text-nw-text-2">
        {area === 'tasks' && <p>No tool can complete a task.</p>}
        {older.length > 0 && (
          <p>Older names that still work: {older.map((t) => t.name).join(', ')}.</p>
        )}
        {switches.length === 0 && <p>On for every connected agent.</p>}
        {agents &&
          switches.map((s) => {
            const names = agents.filter(hubSwitches[s].isOn).map((a) => a.name);
            return (
              <p key={s}>
                <strong className="font-semibold text-nw-ink">{hubSwitches[s].label}:</strong>{' '}
                {names.length ? 'on for ' + names.join(', ') : 'off for every agent'}
              </p>
            );
          })}
      </div>
    </DsCard>
  );
}
