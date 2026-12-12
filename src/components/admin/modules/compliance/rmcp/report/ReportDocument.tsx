/**
 * The finalised risk report as four A4-proportioned pages. On a phone each
 * page takes the width of the screen and its tables stack; on paper each part
 * starts a new sheet.
 */
import type { CSSProperties, ReactNode } from 'react';
import { cn } from '../../../../../ui/utils';
import {
  BAND_COLOUR,
  REPORT_PAGE_TITLES,
  TONE_COLOUR,
  type CheckTone,
  type Pair,
  type ReportModel,
} from './reportModel';
import { BRAND_LOGO } from '@/shared/brand/brandLogo';

export const REPORT_LOGO = BRAND_LOGO.svg.light;
const PAGES = 4;

const CAP = 'block text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[#5E6676]';
const KEEP = 'break-inside-avoid';

/** A round mark: done, needs attention, or not applicable. */
function Check({ tone }: { tone: CheckTone }) {
  return (
    <span
      aria-hidden="true"
      className="mt-0.5 inline-flex size-3.5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
      style={{ background: TONE_COLOUR[tone] }}
    >
      {tone === 'ok' ? '✓' : tone === 'na' ? '–' : '!'}
    </span>
  );
}

function H2({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-2.5 break-after-avoid border-b border-[#E2DDD3] pb-1.5 font-serif text-[17px] font-medium leading-[22px] text-[#0D1626]">
      {children}
    </h3>
  );
}

const P = ({ children, className }: { children: ReactNode; className?: string }) => (
  <p className={cn('m-0 text-xs leading-[19px] text-[#2F3747]', className)}>{children}</p>
);

const Note = ({ children }: { children: ReactNode }) => (
  <div className={cn('rounded bg-[#F6F4EF] px-3.5 py-3 text-xs leading-[18px]', KEEP)}>
    {children}
  </div>
);

/** A table that becomes a list of stacked rows on a phone. */
function DocTable({
  columns,
  head,
  rows,
  label,
}: {
  /** CSS grid template for the columns, from a tablet up. */
  columns: string;
  head: string[];
  rows: ReactNode[][];
  label: string;
}) {
  const row =
    'grid grid-cols-1 items-start gap-0.5 border-t border-[#ECE7DE] px-2.5 py-1.5 first:border-t-0 sm:grid-cols-[var(--c)] sm:gap-2.5';
  return (
    <div
      role="table"
      aria-label={label}
      className="rounded border border-[#E2DDD3] text-[11.5px] leading-4"
      style={{ '--c': columns } as CSSProperties}
    >
      <div
        role="row"
        className={cn(
          row,
          'hidden bg-[#F6F4EF] text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[#5E6676] sm:grid',
        )}
      >
        {head.map((h, i) => (
          <span role="columnheader" key={i}>
            {h}
          </span>
        ))}
      </div>
      {rows.map((cells, r) => (
        <div role="row" key={r} className={cn(row, KEEP)}>
          {cells.map((cell, c) => (
            <span
              role="cell"
              key={c}
              className={cn(
                'min-w-0 break-words',
                c === 0 && 'max-sm:font-semibold max-sm:text-[#0D1626]',
              )}
            >
              {cell}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

function Pairs({ items }: { items: Pair[] }) {
  return (
    <dl className="m-0 grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2">
      {items.map((item) => (
        <div key={item.label} className={cn('min-w-0', KEEP)}>
          <dt className={cn(CAP, 'mb-0.5')}>{item.label}</dt>
          <dd className="m-0 break-words text-[12.5px] font-semibold text-[#0D1626]">
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Sheet({
  model,
  page,
  children,
}: {
  model: ReportModel;
  page: number;
  children: ReactNode;
}) {
  const title = REPORT_PAGE_TITLES(model.staff)[page - 1];
  return (
    <section
      aria-label={`Page ${page} of ${PAGES}: ${title}`}
      data-report-sheet={page}
      className="cmp-sheet relative mx-auto flex w-full max-w-[794px] flex-col gap-[18px] bg-white px-5 py-6 text-[#1b2333] shadow-sm ring-1 ring-nw-line sm:min-h-[1123px] sm:gap-[22px] sm:px-14 sm:pb-11 sm:pt-[52px]"
    >
      <div className="flex items-start justify-between gap-5">
        <img src={REPORT_LOGO} alt="Navigate Wealth" className="h-[18px] w-auto sm:h-[22px]" />
        <div className="text-right text-[11px] leading-4 text-[#5E6676]">
          <b className="text-[#0D1626]">{model.report.number}</b>
          <br />
          {model.date} · RMCP v{model.version}
          <br />
          Confidential
        </div>
      </div>
      {children}
      <div className="mt-auto flex flex-col justify-between gap-1.5 border-t border-[#E2DDD3] pt-2.5 text-[9.5px] leading-[14px] text-[#5E6676] sm:flex-row sm:gap-5">
        <span>{model.legalBasis}</span>
        <span className="sm:whitespace-nowrap">
          {model.name} · Page {page} of {PAGES}
        </span>
      </div>
    </section>
  );
}

function PartTitle({ part, title, sub }: { part: string; title: string; sub: string }) {
  return (
    <div>
      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#6D28D9]">
        {part}
      </div>
      <h2 className="m-0 font-serif text-2xl font-medium leading-[30px] tracking-[-0.012em] text-[#0D1626]">
        {title}
      </h2>
      <div className="mt-1.5 text-xs text-[#5E6676]">{sub}</div>
    </div>
  );
}

/** The Low / Medium / High bar with a marker at the score. */
function Scale({ model }: { model: ReportModel }) {
  const { mediumFrom, highFrom, score } = model;
  return (
    <div>
      <div
        role="img"
        aria-label={`Score ${score} of 100. Medium starts at ${mediumFrom}, High at ${highFrom}.`}
        className="relative mb-[3px] flex h-2.5 gap-0.5"
      >
        <i
          className="block h-full rounded-l-[3px]"
          style={{ flex: mediumFrom, background: BAND_COLOUR.low }}
        />
        <i
          className="block h-full"
          style={{ flex: highFrom - mediumFrom, background: BAND_COLOUR.medium }}
        />
        <i
          className="block h-full rounded-r-[3px]"
          style={{ flex: 100 - highFrom, background: BAND_COLOUR.high }}
        />
        <span
          className="absolute -top-1 h-[18px] w-[3px] rounded-[1px] bg-[#0D1626] shadow-[0_0_0_2px_#fff]"
          style={{ left: `calc(${Math.max(0, Math.min(100, score))}% - 1.5px)` }}
        />
      </div>
      <div className="flex justify-between text-[9.5px] tabular-nums text-[#5E6676]">
        <span>0 Low</span>
        <span>{mediumFrom} Medium</span>
        <span>{highFrom} High</span>
        <span>100</span>
      </div>
    </div>
  );
}

function SummarySheet({ model }: { model: ReportModel }) {
  const m = model;
  return (
    <Sheet model={m} page={1}>
      <div>
        <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#6D28D9]">
          {m.eyebrow}
        </div>
        <h2 className="m-0 break-words font-serif text-[25px] font-medium leading-[30px] tracking-[-0.012em] text-[#0D1626] sm:text-[30px] sm:leading-9">
          {m.name}
        </h2>
        <div className="mt-1.5 text-xs text-[#5E6676]">{m.subtitle}</div>
      </div>

      <div className="grid grid-cols-1 overflow-hidden rounded border border-[#0D1626] sm:grid-cols-[210px_1fr]">
        <div className="flex flex-row flex-wrap items-center gap-3 bg-[#0D1626] px-[22px] py-5 text-white sm:flex-col sm:items-start sm:gap-1.5">
          <span className="basis-full text-[10px] font-semibold uppercase tracking-[0.14em] text-[#C5CAD3] sm:basis-auto">
            {m.staff ? 'Screening score' : 'Risk score'}
          </span>
          <span className="font-serif text-[46px] font-medium leading-[46px] tabular-nums sm:text-[60px] sm:leading-[58px]">
            {m.score}
            <small className="font-sans text-[17px] font-normal text-[#9AA3B2]"> / 100</small>
          </span>
          <span
            className="self-center rounded-[3px] bg-white px-2.5 py-1 text-xs font-bold uppercase tracking-[0.08em] sm:self-start"
            style={{ color: BAND_COLOUR[m.band] }}
          >
            {m.bandLabel}
          </span>
        </div>
        <div className="flex flex-col justify-between gap-3 px-[22px] py-[18px] text-[12.5px] leading-[19px]">
          <div>{m.summary}</div>
          <Scale model={m} />
        </div>
      </div>

      <div className="grid grid-cols-1 rounded border border-[#E2DDD3] sm:grid-cols-3">
        {m.outcome.map((o, i) => (
          <div
            key={o.label}
            className={cn(
              'px-3.5 py-3',
              i > 0 && 'border-t border-[#ECE7DE] sm:border-l sm:border-t-0',
            )}
          >
            <span className={cn(CAP, 'mb-[3px]')}>{o.label}</span>
            <b className="block text-[13.5px] font-semibold text-[#0D1626]">{o.value}</b>
            <span className="mt-[3px] block text-[11px] leading-4 text-[#5E6676]">{o.detail}</span>
          </div>
        ))}
      </div>

      <div>
        <H2>Checks at a glance</H2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(118px,1fr))] gap-2">
          {m.tiles.map((t) => (
            <div
              key={t.label}
              className="grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-px rounded border border-[#E2DDD3] px-2.5 py-[9px] text-[11px]"
            >
              <span className="row-span-2 flex">
                <Check tone={t.tone} />
              </span>
              <span className="text-[#5E6676]">{t.label}</span>
              <b className="col-start-2 text-xs text-[#0D1626]">{t.value}</b>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-[22px] sm:grid-cols-2">
        <div>
          <H2>What drives the score</H2>
          {m.drivers.length ? (
            m.drivers.map((d, i) => (
              <div
                key={i}
                className="grid grid-cols-[34px_1fr] gap-2 border-b border-[#ECE7DE] py-1.5 text-xs leading-[17px] last:border-b-0"
              >
                <b className="font-serif text-[17px] font-medium text-[#0D1626]">+{d.points}</b>
                <span>
                  <span className="block text-[10.5px] text-[#5E6676]">{d.question}</span>
                  {d.answer}
                </span>
              </div>
            ))
          ) : (
            <P>Every answer was in the lowest-risk range.</P>
          )}
        </div>
        <div>
          <H2>How the score is made up</H2>
          <div className="flex flex-col gap-2">
            {m.factors.map((f) => {
              const share = f.weight ? f.score / f.weight : 0;
              return (
                <div
                  key={f.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-xs"
                >
                  <span>{f.name}</span>
                  <span className="text-right font-semibold tabular-nums text-[#0D1626]">
                    {f.score.toFixed(1)} / {f.weight}
                  </span>
                  <span className="col-span-2 block h-2 overflow-hidden rounded-sm bg-[#EFEBE3]">
                    <i
                      className="block h-full"
                      style={{
                        width: `${Math.min(100, share * 100)}%`,
                        background:
                          share > 0.6
                            ? BAND_COLOUR.high
                            : share > 0.35
                              ? BAND_COLOUR.medium
                              : '#0D1626',
                      }}
                    />
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {m.report.note && (
        <div>
          <H2>Assessor’s note</H2>
          <Note>{m.report.note}</Note>
        </div>
      )}
    </Sheet>
  );
}

function AssessmentSheet({ model }: { model: ReportModel }) {
  const m = model;
  const totals: Array<[string, ReactNode]> = [
    ['Score', m.totals.score],
    ['Rating from the score', m.totals.fromScore],
    ['Overrides', m.totals.overrides],
    [
      'Final rating',
      <span
        key="final"
        className="inline-block rounded-[3px] bg-white px-[7px] py-px"
        style={{ color: BAND_COLOUR[m.band] }}
      >
        {m.totals.final}
      </span>,
    ],
  ];
  return (
    <Sheet model={m} page={2}>
      <PartTitle
        part="Part 2"
        title={m.staff ? 'Screening questions' : 'Risk assessment'}
        sub="Every question, the answer given, and its points. Factor totals are scaled by their weight."
      />
      {m.factors.map((f) => (
        <div key={f.id} className={cn('overflow-hidden rounded border border-[#E2DDD3]', KEEP)}>
          <div className="grid grid-cols-[1fr_auto_auto] items-baseline gap-3.5 bg-[#F6F4EF] px-3 py-[7px] text-[11.5px]">
            <b className="text-[#0D1626]">{f.name}</b>
            <span className="text-[10.5px] text-[#5E6676]">Weight {f.weight}%</span>
            <span className="font-semibold tabular-nums text-[#0D1626]">
              {f.score.toFixed(1)} of {f.weight}
            </span>
          </div>
          {f.questions.map((q) => {
            const share = q.max ? q.points / q.max : 0;
            return (
              <div
                key={q.number}
                className="grid grid-cols-[18px_1fr_auto] gap-2 border-t border-[#ECE7DE] px-3 py-[7px] text-xs leading-[17px]"
              >
                <span className="text-[10.5px] tabular-nums text-[#5E6676]">{q.number}</span>
                <span>
                  <span className="block text-[10.5px] text-[#5E6676]">{q.text}</span>
                  {q.answer}
                  {q.alwaysHigh && (
                    <strong className="font-semibold text-[#B91C1C]"> · always High</strong>
                  )}
                </span>
                <span
                  className="whitespace-nowrap font-semibold tabular-nums"
                  style={{
                    color:
                      share > 0.6 ? BAND_COLOUR.high : share > 0.3 ? BAND_COLOUR.medium : '#0D1626',
                  }}
                >
                  {q.points} / {q.max}
                </span>
              </div>
            );
          })}
        </div>
      ))}
      <div className={cn('grid grid-cols-2 rounded bg-[#0D1626] text-white sm:grid-cols-4', KEEP)}>
        {totals.map(([label, value]) => (
          <div key={label} className="px-3.5 py-3">
            <span className={cn(CAP, 'mb-0.5 text-[#C5CAD3]')}>{label}</span>
            <b className="text-[13.5px]">{value}</b>
          </div>
        ))}
      </div>
    </Sheet>
  );
}

const toned = (text: string, tone: CheckTone) => (
  <span className="font-semibold" style={{ color: TONE_COLOUR[tone] }}>
    {text}
  </span>
);

function ScreeningSheet({ model }: { model: ReportModel }) {
  const m = model;
  return (
    <Sheet model={m} page={3}>
      <PartTitle
        part="Part 3"
        title="Verification and screening"
        sub="What was checked, against what, and what came back."
      />
      <div>
        <H2>{m.identityTitle}</H2>
        <Pairs items={m.identity} />
        <P className="mt-2.5 text-[11px] leading-4 text-[#5E6676]">{m.identityNote}</P>
      </div>

      {m.ownership && (
        <div>
          <H2>Ownership and control</H2>
          <P className="mb-2">
            <b className="text-[#0D1626]">Beneficial owners:</b> {m.ownership.basis}.
          </P>
          {m.ownership.rows.length > 0 ? (
            <DocTable
              label="Ownership and control"
              columns="minmax(0,1.3fr) minmax(0,1fr) 70px minmax(0,1fr) minmax(0,1.2fr) minmax(0,0.9fr)"
              head={['Person', 'Role', 'Holds', 'Beneficial owner', 'Identity', 'Screening']}
              rows={m.ownership.rows.map((r) => [
                <>
                  {r.name}
                  {r.exposure && <span className="block text-[#B45309]">{r.exposure}</span>}
                </>,
                r.roles,
                r.holding || '–',
                r.beneficialOwner || 'No',
                toned(r.identity, r.identityTone),
                toned(r.screening, r.screeningTone),
              ])}
            />
          ) : (
            <P>Nobody is recorded behind this entity.</P>
          )}
          {m.ownership.gaps.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-[11.5px] leading-4 text-[#B45309]">
              {m.ownership.gaps.map((gap) => (
                <li key={gap}>{gap}</li>
              ))}
            </ul>
          )}
          <P className="mt-2 text-[11px] leading-4 text-[#5E6676]">{m.ownership.note}</P>
        </div>
      )}

      <div>
        <H2>Lists screened</H2>
        {m.lists.length > 0 && (
          <DocTable
            label="Lists screened"
            columns="minmax(0,1.5fr) minmax(0,1fr) 84px 60px minmax(0,1fr)"
            head={['List', 'Type', 'Version', 'Entries', 'Result']}
            rows={m.lists.map((l) => [
              l.name,
              l.type,
              l.version,
              l.entries,
              toned(l.result, l.tone),
            ])}
          />
        )}
        <P className="mt-2 text-[#5E6676]">{m.screeningNote}</P>
      </div>

      {m.decisions.length > 0 && (
        <div>
          <H2>Decisions on possible matches</H2>
          <DocTable
            label="Decisions on possible matches"
            columns="minmax(0,1.1fr) minmax(0,1fr) 44px minmax(0,1.1fr) minmax(0,1.4fr) minmax(0,1fr)"
            head={['List entry', 'List', 'Match', 'Decision', 'Reason', 'Decided by']}
            rows={m.decisions.map((d) => [
              d.entry,
              d.list,
              d.similarity,
              toned(d.decision, d.tone),
              d.reason,
              d.by,
            ])}
          />
        </div>
      )}

      {m.media && (
        <div>
          <H2>Adverse media</H2>
          {m.media.findings.length > 0 && (
            <DocTable
              label="Adverse media results"
              columns="110px minmax(0,1.6fr) 96px minmax(0,1fr)"
              head={['Source', 'What it says', 'AI view', 'Decision']}
              rows={m.media.findings.map((f) => [f.source, f.what, f.aiView, f.decision])}
            />
          )}
          <P className="mt-2">
            <b className="text-[#0D1626]">{m.media.status}.</b> {m.media.note}
          </P>
        </div>
      )}

      {m.staff ? (
        <div>
          <H2>Competence and integrity</H2>
          {m.competence.length ? (
            <DocTable
              label="Competence and integrity checks"
              columns="minmax(0,1.4fr) minmax(0,1fr) minmax(0,1.2fr)"
              head={['Check', 'Basis', 'Result']}
              rows={m.competence.map((c) => [c.check, c.basis, toned(c.result, c.tone)])}
            />
          ) : (
            <P>No further checks are required for this rating.</P>
          )}
        </div>
      ) : (
        <div>
          <H2>Purpose of the relationship and source of funds</H2>
          <Pairs items={m.relationship} />
        </div>
      )}
    </Sheet>
  );
}

function SignOffSheet({ model }: { model: ReportModel }) {
  const m = model;
  return (
    <Sheet model={m} page={4}>
      <PartTitle
        part="Part 4"
        title="Requirements and sign-off"
        sub={`What a ${m.bandLabel.toLowerCase().replace(' risk', '')} rating requires, and whether it is on file. ${m.requirementsMet.done} of ${m.requirementsMet.required} required items are met.`}
      />
      <DocTable
        label="Due diligence requirements"
        columns="20px minmax(0,1.3fr) 110px minmax(0,1.3fr)"
        head={['', 'Requirement', 'Basis', 'Evidence']}
        rows={m.requirements.map((r) => [
          <Check key="c" tone={r.tone} />,
          r.name + (r.need === 'optional' ? ' (optional)' : ''),
          r.basis,
          r.documentsText ? (
            <span key="e">
              {r.evidenceText}
              <span className="mt-0.5 block text-[#5E6676]">Documents: {r.documentsText}</span>
            </span>
          ) : (
            r.evidenceText
          ),
        ])}
      />
      <p className="mt-2 text-[11px] leading-snug text-[#5E6676]">{m.requirementsNote}</p>

      <div className={KEEP}>
        <H2>Declaration</H2>
        <P>{m.declaration}</P>
        <div className="mt-4 grid grid-cols-1 gap-x-7 gap-y-4 text-[11.5px] sm:grid-cols-2">
          {m.signatures.map((s, i) => (
            <div key={i} className="border-t border-[#0D1626] pt-1.5">
              <b className="text-[#0D1626]">{s.name}</b>
              <br />
              {s.line}
              {s.note && <span className="mt-1 block text-[#5E6676]">“{s.note}”</span>}
            </div>
          ))}
        </div>
        {m.signOffNote && (
          <p className="mt-3 text-[11.5px] font-semibold text-[#0D1626]">{m.signOffNote}</p>
        )}
      </div>

      <div>
        <H2>History</H2>
        {m.history.length ? (
          <DocTable
            label="History of this report"
            columns="128px minmax(0,1fr) minmax(0,.6fr)"
            head={['Date', 'What happened', 'Who']}
            rows={m.history.map((h) => [h.at, h.what, h.by])}
          />
        ) : (
          <P>Nothing has been recorded yet.</P>
        )}
      </div>

      <Note>
        <b className="text-[#0D1626]">Record keeping.</b> {m.recordKeeping}
      </Note>
    </Sheet>
  );
}

const SHEETS = [
  { id: 'summary', Page: SummarySheet },
  { id: 'assessment', Page: AssessmentSheet },
  { id: 'screening', Page: ScreeningSheet },
  { id: 'sign-off', Page: SignOffSheet },
] as const;

/** The pages of the report. `page` shows one of them (0-based); leave it out for all four. */
export function ReportSheets({ model, page }: { model: ReportModel; page?: number }) {
  const shown = page == null ? SHEETS : SHEETS.slice(page, page + 1);
  return (
    <div className="flex min-w-0 flex-col items-stretch gap-5">
      {shown.map(({ id, Page }) => (
        <Page key={id} model={model} />
      ))}
    </div>
  );
}
