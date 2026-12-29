/**
 * Net worth snapshots for the adviser's client Overview: the saved history
 * (read), the "Save snapshot" write, and the pure helpers that turn the history into a line and a change.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../../../../utils/api';
import type { ClientOverviewData } from './useClientOverviewData';

interface NetWorthSnapshotData {
  date: string;
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
  policyCount: number;
  monthlyPremiums: number;
  retirementValue?: number;
  investmentValue?: number;
  createdAt: string;
  createdBy: string;
}

interface AssetLine {
  type?: string;
  value?: number;
}
interface DebtLine {
  type?: string;
  outstandingBalance?: number;
}

/** Oldest first. */
function inOrder(snapshots: NetWorthSnapshotData[]): NetWorthSnapshotData[] {
  return [...snapshots].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The saved snapshots as an SVG path in a `width` by `height` box, oldest on
 * the left, with 4px of headroom. Null until two are saved.
 */
export function sparkline(
  snapshots: NetWorthSnapshotData[],
  width = 320,
  height = 64,
): { line: string; area: string } | null {
  const points = inOrder(snapshots);
  if (points.length < 2) return null;
  const values = points.map((s) => s.netWorth);
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const xy = values.map((v, i) => [
    (i / (values.length - 1)) * width,
    height - 2 - ((v - min) / span) * (height - 8),
  ]);
  const line = xy
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(' ');
  return { line, area: `${line} L${width} ${height} L0 ${height} Z` };
}

/** Today's net worth against the oldest saved snapshot; null with none saved. */
export function netWorthChange(
  snapshots: NetWorthSnapshotData[],
  current: number,
): { amount: number; since: string } | null {
  const first = inOrder(snapshots)[0];
  if (!first) return null;
  return { amount: current - first.netWorth, since: first.date };
}

export function useNetWorthSnapshots(overview: ClientOverviewData, clientId: string) {
  const queryClient = useQueryClient();
  const key = ['net-worth-snapshots', clientId];
  const snapshots = useQuery({
    queryKey: key,
    queryFn: async () => {
      const data = await api.get<{ success?: boolean; snapshots?: NetWorthSnapshotData[] }>(
        `/net-worth-snapshots/${clientId}`,
      );
      return Array.isArray(data?.snapshots) ? data.snapshots : [];
    },
  });
  const assets = (overview.p?.assets ?? []) as AssetLine[];
  const debts = (overview.p?.liabilities ?? []) as DebtLine[];
  const save = useMutation({
    mutationFn: () =>
      api.post(`/net-worth-snapshots/${clientId}`, {
        totalAssets: overview.totalAssets,
        totalLiabilities: overview.totalLiabilities,
        netWorth: overview.netWorth,
        policyCount: overview.allPolicies.length,
        monthlyPremiums: overview.totalAllPremiums,
        retirementValue: overview.retirementCurrentValue,
        investmentValue: overview.investmentCurrentValue,
        assetBreakdown: assets.map((a) => ({
          type: a.type || 'Other',
          value: Number(a.value) || 0,
        })),
        liabilityBreakdown: debts.map((l) => ({
          type: l.type || 'Other',
          balance: Number(l.outstandingBalance) || 0,
        })),
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  return { snapshots: snapshots.data ?? [], loading: snapshots.isPending, save };
}
