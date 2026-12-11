/**
 * Resources › Calculators: every calculator, grouped by planning area. Each
 * card says what the calculator does; "About" shows the question it answers,
 * what to have to hand and what comes out, before it is opened.
 */
import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import {
  CALCULATORS,
  PLANNED_CALCULATORS,
  type CalculatorCard,
} from '../../../../../shared/calculators/catalogue';
import {
  CALCULATOR_AREAS,
  type CalculatorArea,
  type PlannedCalculator,
} from '../../../../../shared/calculators/types';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/dialog';
import { DsButton, DsSection, DsSegmented, DsState, SoonBadge } from '../../../layout/page';

interface CalculatorsListProps {
  onSelectCalculator: (id: string) => void;
  /** Super admins also see the calculators that are planned but not built. */
  showPlanned?: boolean;
  /** The build list. The catalogue's own unless a test passes another. */
  planned?: ReadonlyArray<PlannedCalculator>;
}

type AreaFilter = CalculatorArea | 'all';

const LIVE: ReadonlyArray<CalculatorCard> = CALCULATORS;

function matches(text: string, query: string) {
  return text.toLowerCase().includes(query);
}

export function CalculatorsList({
  onSelectCalculator,
  showPlanned = false,
  planned = PLANNED_CALCULATORS,
}: CalculatorsListProps) {
  const [query, setQuery] = useState('');
  const [area, setArea] = useState<AreaFilter>('all');
  const [about, setAbout] = useState<CalculatorCard | null>(null);

  const needle = query.trim().toLowerCase();
  const groups = useMemo(
    () =>
      CALCULATOR_AREAS.filter((a) => area === 'all' || a.id === area)
        .map((a) => ({
          ...a,
          live: LIVE.filter(
            (c) =>
              c.area === a.id &&
              (!needle ||
                matches(c.title, needle) ||
                matches(c.summary, needle) ||
                matches(c.answers, needle) ||
                [...c.needs, ...c.gives].some((line) => matches(line, needle))),
          ),
          planned: showPlanned
            ? planned.filter(
                (c) =>
                  c.area === a.id &&
                  (!needle || matches(c.title, needle) || matches(c.summary, needle)),
              )
            : [],
        }))
        .filter((group) => group.live.length + group.planned.length > 0),
    [area, needle, showPlanned, planned],
  );

  const areaOptions = useMemo(
    () => [
      { value: 'all' as AreaFilter, label: 'All' },
      ...CALCULATOR_AREAS.filter(
        (a) =>
          LIVE.some((c) => c.area === a.id) ||
          (showPlanned && planned.some((c) => c.area === a.id)),
      ).map((a) => ({ value: a.id as AreaFilter, label: a.label })),
    ],
    [showPlanned, planned],
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="ds-toolbar">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-nw-text-3"
            aria-hidden="true"
          />
          <input
            type="search"
            className="ds-input"
            placeholder="Search calculators"
            aria-label="Search calculators"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="tab-strip max-w-full overflow-x-auto">
          <DsSegmented
            label="Planning area"
            value={area}
            onChange={setArea}
            options={areaOptions}
          />
        </div>
      </div>

      {groups.length === 0 ? (
        <section className="ds-card">
          <DsState
            title="No calculators match"
            action={
              <DsButton
                size="sm"
                onClick={() => {
                  setQuery('');
                  setArea('all');
                }}
              >
                Clear search
              </DsButton>
            }
          >
            Try a different word, or clear the search to see every calculator.
          </DsState>
        </section>
      ) : (
        groups.map((group) => (
          <DsSection key={group.id} title={group.label} titleId={`calc-area-${group.id}`}>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {group.live.map((card) => (
                <article key={card.id} className="ds-card ds-card-b flex flex-col gap-2.5">
                  <h3 className="text-[14px] font-semibold text-nw-ink">{card.title}</h3>
                  <p className="ds-meta flex-1">{card.summary}</p>
                  <div className="flex flex-wrap gap-2">
                    <DsButton
                      size="sm"
                      variant="primary"
                      onClick={() => onSelectCalculator(card.id)}
                      aria-label={`Open ${card.title}`}
                    >
                      Open
                    </DsButton>
                    <DsButton
                      size="sm"
                      variant="ghost"
                      onClick={() => setAbout(card)}
                      aria-label={`About ${card.title}`}
                    >
                      About
                    </DsButton>
                  </div>
                </article>
              ))}
              {group.planned.map((card) => (
                <article key={card.id} className="ds-card ds-card-b flex flex-col gap-2.5">
                  <h3 className="text-[14px] font-semibold text-nw-ink">{card.title}</h3>
                  <p className="ds-meta flex-1">{card.summary}</p>
                  <span className="self-start">
                    <SoonBadge />
                  </span>
                </article>
              ))}
            </div>
          </DsSection>
        ))
      )}

      <Dialog open={about !== null} onOpenChange={(open) => !open && setAbout(null)}>
        {about && (
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>{about.title}</DialogTitle>
              <DialogDescription>{about.summary}</DialogDescription>
            </DialogHeader>
            <dl className="flex flex-col gap-4 text-sm">
              <div>
                <dt className="ds-lbl">The question it answers</dt>
                <dd className="mt-1 text-nw-ink">{about.answers}</dd>
              </div>
              <AboutList label="What you need" items={about.needs} />
              <AboutList label="What you get" items={about.gives} />
            </dl>
            <DialogFooter>
              <DsButton onClick={() => setAbout(null)}>Close</DsButton>
              <DsButton
                variant="primary"
                onClick={() => {
                  const id = about.id;
                  setAbout(null);
                  onSelectCalculator(id);
                }}
              >
                Open calculator
              </DsButton>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

function AboutList({ label, items }: { label: string; items: string[] }) {
  return (
    <div>
      <dt className="ds-lbl">{label}</dt>
      <dd className="mt-1">
        <ul className="flex list-disc flex-col gap-1 pl-5 text-nw-text-2">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </dd>
    </div>
  );
}
