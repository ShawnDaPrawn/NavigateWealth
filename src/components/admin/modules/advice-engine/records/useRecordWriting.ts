/** Has the assistant write in the open draft, and says how that went. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { adviceRecordsApi } from '../../../../../utils/advice-records/adviceRecordsApi';
import type { RecordDraft } from './useRecordDraft';

const MISSED =
  'The assistant could not write all of it. What it did write is in the record. Try again for the rest.';

export function useRecordWriting(id: string, draft: RecordDraft, writeNow: boolean) {
  const [busy, setBusy] = useState(writeNow);
  const [problem, setProblem] = useState('');
  /** Goes up when the list of open points has to be made anew. */
  const [round, setRound] = useState(0);
  const { save, take } = draft;

  const write = useCallback(
    async ({ parts, again }: { parts?: string[]; again?: boolean }) => {
      setBusy(true);
      setProblem('');
      try {
        if (!(await save())) {
          setProblem('The last change is not saved yet, so nothing was written.');
          return;
        }
        const written = await adviceRecordsApi.write(id, parts, again);
        take(written.record);
        if (written.failed.length > 0) setProblem(MISSED);
      } catch (error) {
        setProblem(error instanceof Error ? error.message : 'The assistant did not answer.');
      } finally {
        setRound((now) => now + 1);
        setBusy(false);
      }
    },
    [id, save, take],
  );

  const started = useRef(false);
  useEffect(() => {
    if (!writeNow || started.current) return;
    started.current = true;
    void write({});
  }, [writeNow, write]);

  return { busy, problem, round, write, relist: () => setRound((now) => now + 1) };
}
