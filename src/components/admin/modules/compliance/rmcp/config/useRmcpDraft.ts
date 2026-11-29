/**
 * The RMCP version on screen and the working copy being edited.
 *
 * Edits never touch the server until "Save draft": they live in a working copy
 * here. The copy starts from the saved draft when there is one, otherwise from
 * the live version with the number the next version will carry.
 */
import { useCallback, useMemo, useState } from 'react';
import { nextMinorVersion, type RmcpConfig } from '../../../../../../shared/compliance';
import { useComplianceAccess, useRmcp } from '../../hooks';

/** Change the working copy in place: `edit((c) => { c.settings.deputy = 'A'; })`. */
export type EditConfig = (change: (config: RmcpConfig) => void) => void;

/** The live version as the draft it would become. */
export function draftFromLive(live: RmcpConfig): RmcpConfig {
  return {
    ...structuredClone(live),
    status: 'draft',
    version: nextMinorVersion(live.version),
    approvedAt: '',
    approvedBy: '',
    changeSummary: '',
  };
}

export function useRmcpDraft() {
  const rmcp = useRmcp();
  const access = useComplianceAccess();
  const [working, setWorking] = useState<RmcpConfig | null>(null);
  const [dirty, setDirty] = useState(false);

  const live = rmcp.data?.live ?? null;
  const saved = rmcp.data?.draft ?? null;
  const viewed = working ?? saved ?? live;

  const startEditing = useCallback(() => {
    setWorking(
      (current) => current ?? (saved ? structuredClone(saved) : live && draftFromLive(live)),
    );
  }, [saved, live]);

  const edit = useCallback<EditConfig>(
    (change) => {
      setWorking((current) => {
        const base = current ?? saved ?? (live ? draftFromLive(live) : null);
        if (!base) return current;
        const next = structuredClone(base);
        change(next);
        return next;
      });
      setDirty(true);
    },
    [saved, live],
  );

  const reset = useCallback(() => {
    setWorking(null);
    setDirty(false);
  }, []);

  return useMemo(
    () => ({
      isLoading: rmcp.isLoading,
      isError: rmcp.isError,
      refetch: rmcp.refetch,
      live,
      /** The draft as the server holds it. */
      saved,
      versions: rmcp.data?.versions ?? [],
      /** What the screen shows: the working copy, else the saved draft, else live. */
      config: viewed,
      /** A working copy is open (with or without changes). */
      editing: working !== null,
      /** The working copy has changes that are not saved. */
      dirty,
      /** The fields can be changed: a draft or working copy exists and the person may edit. */
      editable: access.canEdit && (working !== null || saved !== null),
      access,
      startEditing,
      edit,
      reset,
    }),
    [
      rmcp.isLoading,
      rmcp.isError,
      rmcp.refetch,
      rmcp.data,
      live,
      saved,
      viewed,
      working,
      dirty,
      access,
      startEditing,
      edit,
      reset,
    ],
  );
}

export type RmcpDraft = ReturnType<typeof useRmcpDraft>;
