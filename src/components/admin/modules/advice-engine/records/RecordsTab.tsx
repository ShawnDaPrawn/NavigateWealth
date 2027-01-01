/**
 * Records of Advice: the list, a new one, or an open one. Which of them is in
 * the address (?record=new, ?record=<id>), so Back and a pasted link work.
 */
import { useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { useBreadcrumbTrail } from '../../../layout/page';
import type { ChosenClient } from './ClientChoice';
import { NewRecord } from './NewRecord';
import { RecordList } from './RecordList';
import { RecordPage } from './RecordPage';
import { RECORD_PARAM, useOpenRecord } from './useOpenRecord';

const NEW = 'new';

export function RecordsTab() {
  const [, setSearchParams] = useSearchParams();
  const open = useOpenRecord();
  /** The client whose page this was started from, if it was. */
  const client: ChosenClient | null = useLocation().state?.adviceFor ?? null;
  /** The one that was just started: the assistant writes it as it opens. */
  const [toWrite, setToWrite] = useState<string | null>(null);
  const go = (to: string | null, replace = false) =>
    setSearchParams(
      (current) => {
        const params = new URLSearchParams(current);
        if (to) params.set(RECORD_PARAM, to);
        else params.delete(RECORD_PARAM);
        return params;
      },
      { replace },
    );
  const list = { label: 'Records of Advice', onClick: () => go(null) };
  useBreadcrumbTrail(
    open ? [list, { label: open === NEW ? 'New' : 'Record' }] : [{ label: list.label }],
  );

  if (!open) return <RecordList onOpen={(id) => go(id)} onNew={() => go(NEW)} />;
  if (open === NEW) {
    return (
      <NewRecord
        client={client}
        onStarted={(id, write) => {
          setToWrite(write ? id : null);
          // Back from the record goes to the list, not to the filled-in form.
          go(id, true);
        }}
        onClose={() => go(null)}
      />
    );
  }
  return (
    <RecordPage
      key={open}
      id={open}
      writeNow={toWrite === open}
      onOpen={(id) => go(id)}
      onClose={() => {
        setToWrite(null);
        go(null);
      }}
    />
  );
}
