/** The list of registers, grouped, with what needs attention in each. */
import { useMemo, useState } from 'react';
import { ChevronRight, Download, Lock } from 'lucide-react';
import { DsButton, DsCard, DsCount, DsMeta, DsPill, DsState, Notice } from '../../../layout/page';
import { REGISTERS } from '../../../../../shared/compliance';
import { useComplianceAccess, useOverview } from '../hooks';
import type { CompliancePages } from '../pages';
import { plural } from '../format';
import { ConcernDialog } from './ConcernDialog';
import { SearchBox } from './controls';
import { searchRegisters } from './registerHelpers';
import { useRegisterDownload } from './useRegisterDownload';

export function RegistersLanding({ pages }: { pages: CompliancePages }) {
  const access = useComplianceAccess();
  const overview = useOverview();
  const download = useRegisterDownload();
  const [query, setQuery] = useState('');
  const [concern, setConcern] = useState(false);

  const attention = useMemo(
    () => new Map((overview.data?.registerAttention ?? []).map((r) => [r.registerId, r.count])),
    [overview.data],
  );
  const groups = searchRegisters(query);
  const shown = groups.reduce((sum, g) => sum + g.registers.length, 0);

  return (
    <div className="flex flex-col gap-5">
      <DsCard aria-label="Find a register">
        <div className="ds-toolbar">
          <SearchBox value={query} onChange={setQuery} label="Search registers" />
          <DsMeta>
            {shown === REGISTERS.length
              ? plural(REGISTERS.length, 'register')
              : `${shown} of ${REGISTERS.length} registers`}
          </DsMeta>
          <span className="grow" />
          <DsButton size="sm" className="max-sm:min-h-[44px]" onClick={() => setConcern(true)}>
            Raise a concern
          </DsButton>
          <DsButton
            size="sm"
            className="max-sm:min-h-[44px]"
            disabled={download.busy}
            onClick={() => void download.downloadAll(access.canApprove)}
          >
            <Download className="size-4" aria-hidden="true" />
            {download.busy ? 'Preparing' : 'Download all registers'}
          </DsButton>
        </div>
      </DsCard>

      {overview.isError && (
        <Notice
          kind="error"
          title="Couldn't read what needs attention, so no register shows a count."
          action={
            <DsButton size="sm" onClick={() => void overview.refetch()}>
              Try again
            </DsButton>
          }
        />
      )}

      {groups.length === 0 ? (
        <DsCard>
          <DsState title="No register matches">Try a different word.</DsState>
        </DsCard>
      ) : (
        groups.map(({ group, registers }) => (
          <DsCard key={group} aria-label={group} className="overflow-hidden">
            <h2 className="border-b border-nw-line-soft bg-nw-paper-3 px-[18px] py-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-nw-text-3">
              {group}
            </h2>
            <ul>
              {registers.map((r) => {
                const count = attention.get(r.id) ?? 0;
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => pages.openRegister(r.id)}
                      className="ds-todo-row min-h-[44px] w-full items-start text-left sm:items-center"
                    >
                      <span className="grow">
                        <b className="flex flex-wrap items-center gap-2 text-sm text-nw-ink">
                          {r.name}
                          {r.restricted && (
                            <Lock
                              className="size-3.5 text-nw-text-3"
                              aria-label="Compliance officer only"
                            />
                          )}
                        </b>
                        <DsMeta className="block">{r.basis}</DsMeta>
                        <span className="mt-0.5 block text-[13px] text-nw-text-2">
                          {r.guidance}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">
                        {r.source === 'reports' && (
                          <DsPill tone="info" className="max-sm:hidden">
                            Built from risk reports
                          </DsPill>
                        )}
                        {r.source === 'entities' && (
                          <DsPill tone="info" className="max-sm:hidden">
                            Built from company and trust records
                          </DsPill>
                        )}
                        {count > 0 && (
                          <DsCount attention>
                            <span className="sr-only">{r.name}: </span>
                            {count}
                            <span className="sr-only"> to check</span>
                          </DsCount>
                        )}
                        <ChevronRight className="size-4 text-nw-text-3" aria-hidden="true" />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </DsCard>
        ))
      )}

      {concern && <ConcernDialog onClose={() => setConcern(false)} />}
    </div>
  );
}
