/**
 * The Our Funds page's filters. A wide screen picks an asset manager from its
 * logo and sorts from the table's headings; a phone has a list for each.
 */
import { providerLogoForName } from '../../components/shared/assets/provider-logos';
import { FundMark } from './FundMark';
import {
  countText,
  firstDirection,
  type FundFilters,
  type FundManager,
  type FundRegion,
  type FundSort,
  type FundSortKey,
} from './fundsModel';

/** Logos in the row of tiles; every other manager is under "More". */
const TILE_COUNT = 6;

export function ManagerTiles({
  managers,
  selected,
  onSelect,
}: {
  managers: readonly FundManager[];
  selected: string;
  onSelect: (manager: string) => void;
}) {
  const tiles = managers
    .filter((m) => providerLogoForName(m.name))
    .sort((a, b) => b.funds - a.funds)
    .slice(0, TILE_COUNT)
    .sort((a, b) => a.name.localeCompare(b.name));
  const more = managers.filter((m) => !tiles.includes(m));
  const inMore = more.some((m) => m.name === selected);

  return (
    <section className="nwfn-tiles" aria-label="Filter by asset manager">
      <div className="nw-wrap nwfn-tiles-grid">
        <button
          type="button"
          className="nwfn-tile"
          aria-pressed={!selected}
          onClick={() => onSelect('')}
        >
          All managers
        </button>
        {tiles.map(({ name }) => (
          <button
            key={name}
            type="button"
            className="nwfn-tile"
            aria-pressed={selected === name}
            onClick={() => onSelect(selected === name ? '' : name)}
          >
            <FundMark manager={name} />
          </button>
        ))}
        {more.length > 0 && (
          <select
            className="nwfn-tile"
            aria-label="More asset managers"
            data-on={inMore || undefined}
            value={inMore ? selected : ''}
            onChange={(e) => onSelect(e.target.value)}
          >
            <option value="">More</option>
            {more.map(({ name }) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        )}
      </div>
    </section>
  );
}

const REGIONS: ReadonlyArray<{ key: FundRegion; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'onshore', label: 'Onshore' },
  { key: 'offshore', label: 'Offshore' },
];

const SORTS: ReadonlyArray<{ key: FundSortKey; label: string }> = [
  { key: 'name', label: 'By fund name' },
  { key: 'y1', label: 'By 1 year' },
  { key: 'y3', label: 'By 3 years' },
  { key: 'si', label: 'By since inception' },
  { key: 'annualFee', label: 'By lowest fee' },
];

interface FundsToolbarProps {
  filters: FundFilters;
  counts: Record<FundRegion, number>;
  managers: readonly FundManager[];
  /** Whether there are figures to sort by. */
  figures: boolean;
  sort: FundSort | null;
  /** "12 of 60 funds". */
  countLine: string;
  onFilter: (change: Partial<FundFilters>) => void;
  onSort: (sort: FundSort | null) => void;
}

export function FundsToolbar({
  filters,
  counts,
  managers,
  figures,
  sort,
  countLine,
  onFilter,
  onSort,
}: FundsToolbarProps) {
  return (
    <div className="nwfn-bar">
      <div className="nwfn-regions" role="group" aria-label="Onshore or offshore">
        {REGIONS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={filters.region === key}
            onClick={() => onFilter({ region: key })}
          >
            {label} <span>{countText(counts[key])}</span>
          </button>
        ))}
      </div>
      <input
        type="search"
        className="nwfn-field nwfn-search"
        placeholder="Search by fund or manager"
        aria-label="Search funds"
        value={filters.search}
        onChange={(e) => onFilter({ search: e.target.value })}
      />
      <select
        className="nwfn-field nwfn-phone-only"
        aria-label="Asset manager"
        value={filters.manager}
        onChange={(e) => onFilter({ manager: e.target.value })}
      >
        <option value="">All managers</option>
        {managers.map(({ name }) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      <select
        className="nwfn-field nwfn-phone-only"
        aria-label="Sort by"
        value={sort?.key ?? ''}
        onChange={(e) => {
          const key = e.target.value as FundSortKey | '';
          onSort(key ? { key, up: firstDirection(key) } : null);
        }}
      >
        <option value="">By manager</option>
        {SORTS.filter(({ key }) => figures || key === 'name').map(({ key, label }) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
      <p className="nwfn-count" aria-live="polite">
        {countLine}
      </p>
    </div>
  );
}
