/**
 * The open draft: what the adviser sees is changed at once and saved by itself a
 * moment later. Saves go one at a time, each on the revision the one before it
 * gave, so that two people on one record cannot overwrite each other unseen.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AdviceRecord,
  AdviceRecordContent,
} from '../../../../../shared/advice-records/record';
import {
  adviceRecordsApi,
  AdviceRecordsApiError,
} from '../../../../../utils/advice-records/adviceRecordsApi';

/** Long enough not to save every letter. */
const SAVE_AFTER_MS = 900;

export type SaveState =
  | 'saved'
  | 'saving'
  /** Not saved: no connection, or a text that is too long. Tried again with the next change. */
  | 'failed'
  /** Somebody else changed it. Nothing more is saved from here. */
  | 'changed';

export type ContentChange = (content: AdviceRecordContent) => AdviceRecordContent;

export function useRecordDraft(record: AdviceRecord) {
  const [content, setContent] = useState(record.content);
  const [revision, setRevision] = useState(record.revision);
  const [state, setState] = useState<SaveState>('saved');
  const [problem, setProblem] = useState('');

  const now = useRef({
    content: record.content,
    stored: record.content,
    revision: record.revision,
  });
  const timer = useRef<number | undefined>(undefined);
  const saving = useRef<Promise<boolean> | null>(null);
  const stopped = useRef(false);
  const left = useRef(false);

  /** Saves what is not saved yet. False when that did not work. */
  const save = useCallback(async (): Promise<boolean> => {
    window.clearTimeout(timer.current);
    if (stopped.current) return false;
    if (saving.current) {
      await saving.current;
      return save();
    }
    const sent = now.current.content;
    if (sent === now.current.stored) return true;
    // Somebody who leaves without a save has chosen to discard the rest.
    if (left.current) return false;
    setState('saving');
    saving.current = adviceRecordsApi
      .save(record.id, now.current.revision, sent)
      .then(({ revision: next }) => {
        now.current.stored = sent;
        now.current.revision = next;
        setRevision(next);
        setState(now.current.content === sent ? 'saved' : 'saving');
        return true;
      })
      .catch((error: unknown) => {
        const changed = error instanceof AdviceRecordsApiError && error.status === 409;
        stopped.current = changed;
        setState(changed ? 'changed' : 'failed');
        setProblem(error instanceof Error ? error.message : 'The last change is not saved yet.');
        return false;
      })
      .finally(() => {
        saving.current = null;
      });
    return (await saving.current) && save();
  }, [record.id]);

  const change = useCallback(
    (how: ContentChange) => {
      now.current.content = how(now.current.content);
      setContent(now.current.content);
      if (stopped.current) return;
      setState('saving');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void save(), SAVE_AFTER_MS);
    },
    [save],
  );

  /** The server's newest copy: the assistant wrote in it, or it was opened again. */
  const take = useCallback((stored: AdviceRecord) => {
    window.clearTimeout(timer.current);
    now.current = {
      ...{ content: stored.content, stored: stored.content, revision: stored.revision },
    };
    stopped.current = false;
    setContent(stored.content);
    setRevision(stored.revision);
    setState('saved');
  }, []);

  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
      window.clearTimeout(timer.current);
    };
  }, []);

  return {
    ...{ content, revision, state, problem, change, save, take },
    unsaved: state !== 'saved',
    /** The revision to act on right after a save, before the page is drawn again. */
    revisionNow: () => now.current.revision,
  };
}

export type RecordDraft = ReturnType<typeof useRecordDraft>;
