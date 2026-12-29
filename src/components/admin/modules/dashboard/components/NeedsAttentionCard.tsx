import { usePendingCounts } from '../../../hooks/usePendingCounts';
import { useCurrentUserPermissions } from '../../personnel/shell';
import type { AdminModule } from '../../../layout/types';
import { DsSection } from '../../../layout/page';
import { formatNumber } from '../../../../../shared/formatting/format';

interface NeedsAttentionCardProps {
  onModuleChange?: (module: string) => void;
  /** Tasks due today, without the overdue ones the Due today card also lists. */
  tasksDueToday: number;
  /** The Due today request failed, so the count is unknown. */
  tasksDueTodayFailed?: boolean;
  /** The Due today request has not answered yet. */
  tasksDueTodayLoading?: boolean;
}

interface AttentionTile {
  module: AdminModule;
  count: number;
  /** The count could not be loaded: show "—", not a misleading 0. */
  failed?: boolean;
  /** The count has not arrived yet, so it shows "—" too. */
  loading?: boolean;
  label: (n: number) => string;
  caption: string;
  destination: string;
  /** Shown in red when there is anything waiting (open issues). */
  urgent?: boolean;
}

/**
 * Needs your attention (DB-Main board): the sidebar's waiting counts as four
 * tiles, each one click from its list; a list that the person cannot open has
 * no tile. Shares the sidebar's query, so it costs no extra request.
 */
export function NeedsAttentionCard({
  onModuleChange,
  tasksDueToday,
  tasksDueTodayFailed = false,
  tasksDueTodayLoading = false,
}: NeedsAttentionCardProps) {
  const counts = usePendingCounts();
  const { can } = useCurrentUserPermissions();

  const all: AttentionTile[] = [
    {
      module: 'applications',
      count: counts.applications?.count ?? 0,
      failed: counts.applications?.failed,
      loading: counts.applications?.loading,
      label: (n) => (n === 1 ? 'Application to review' : 'Applications to review'),
      caption: 'Pending review',
      destination: 'Applications',
    },
    {
      module: 'submissions',
      count: counts.submissions?.count ?? 0,
      failed: counts.submissions?.failed,
      loading: counts.submissions?.loading,
      label: (n) => (n === 1 ? 'New submission' : 'New submissions'),
      caption: 'Not picked up yet',
      destination: 'Submissions',
    },
    {
      module: 'tasks',
      count: tasksDueToday,
      failed: tasksDueTodayFailed,
      loading: tasksDueTodayLoading,
      label: (n) => (n === 1 ? 'Task due today' : 'Tasks due today'),
      caption: 'Due today',
      destination: 'To-Do',
    },
    {
      module: 'issues',
      count: counts.issues?.count ?? 0,
      failed: counts.issues?.failed,
      loading: counts.issues?.loading,
      label: (n) => (n === 1 ? 'Open issue' : 'Open issues'),
      caption: 'Unresolved',
      destination: 'Issue Manager',
      urgent: true,
    },
  ];
  const tiles = all.filter((tile) => can(tile.module));
  if (tiles.length === 0) return null;

  return (
    <DsSection title="Needs your attention" titleId="needs-your-attention">
      <div className="ds-stats">
        {tiles.map((tile) => (
          <button
            key={tile.module}
            type="button"
            onClick={() => onModuleChange?.(tile.module)}
            className="ds-att"
          >
            <span
              className="v"
              style={
                tile.urgent && tile.count > 0 && !tile.failed ? { color: '#b91c1c' } : undefined
              }
            >
              {tile.failed || tile.loading ? '—' : formatNumber(tile.count)}
            </span>
            <span className="k">{tile.label(tile.count)}</span>
            <span className="m">
              <span>{tile.failed ? "Couldn't load" : tile.caption}</span> → {tile.destination}
            </span>
          </button>
        ))}
      </div>
    </DsSection>
  );
}
