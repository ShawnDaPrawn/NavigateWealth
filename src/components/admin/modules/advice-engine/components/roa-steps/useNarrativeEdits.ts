/**
 * What the adviser typed into a draft's narratives and is not stored yet. A
 * section is stored when it is left.
 *
 * A save rewrites the whole draft on the server, and so does a compile. So each
 * waits for the one before it, and a save carries the newest words once its turn
 * comes. Its answer takes away only the words that it stored, not later ones.
 */
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { toast } from 'sonner';
import { useChangesInTurn } from '../../../../../shared/useChangesInTurn';
import type { RoAModuleNarrative } from '../../types';
import type { RoADraft, RoADraftUpdate } from '../DraftRoAInterface';
import { roaApi } from '../../api';

type Section = RoAModuleNarrative['sections'][number];

/** Words typed for one client's draft never turn up in another's. */
const place = (draft: RoADraft | null, moduleId: string, sectionId: string) =>
  [draft?.id, draft?.clientId, moduleId, sectionId].join('/');

export function useNarrativeEdits(
  draft: RoADraft | null,
  onUpdate: (updates: RoADraftUpdate) => void,
) {
  const { inTurn } = useChangesInTurn();
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string[]>([]);
  const newest = useRef({ draft, typed });
  newest.current = { draft, typed };

  /** A module's sections with the adviser's words, or null when none are new. */
  const toStore = (now: typeof newest.current, moduleId: string): Section[] | null => {
    const stored = now.draft?.moduleNarratives?.[moduleId]?.sections ?? [];
    const sections = stored.map((section) => ({
      ...section,
      markdown: now.typed[place(now.draft, moduleId, section.id)] ?? section.markdown,
    }));
    return sections.some(({ markdown }, i) => markdown !== stored[i].markdown) ? sections : null;
  };

  /** Stores what was typed into a module's narrative. False when that failed. */
  const save = (moduleId: string): Promise<boolean> =>
    inTurn(async () => {
      const { draft: open } = newest.current;
      const sections = toStore(newest.current, moduleId);
      if (!open || !sections) return true;
      const sent = new Map(
        sections.map(({ id, markdown }) => [place(open, moduleId, id), markdown]),
      );
      setSaving([...sent.keys()]);
      try {
        const { narrative } = await roaApi.saveModuleNarrative(
          open.id,
          moduleId,
          sections.map(({ id, markdown }) => ({ id, markdown })),
        );
        // Drawn at once: the next change in the queue starts from what is stored now.
        flushSync(() => {
          onUpdate((current) =>
            current.id === open.id
              ? { moduleNarratives: { ...current.moduleNarratives, [moduleId]: narrative } }
              : {},
          );
          setTyped((before) =>
            Object.fromEntries(
              Object.entries(before).filter(([at, words]) => sent.get(at) !== words),
            ),
          );
        });
        toast.success('Narrative saved');
        return true;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Failed to save narrative', {
          id: 'roa-narrative',
        });
        return false;
      } finally {
        setSaving([]);
      }
    });

  const modules = Object.keys(draft?.moduleNarratives ?? {});

  return {
    /** Runs a change to the stored draft after those before it. */
    inTurn,
    save,
    /** Stores everything that was typed. False when something could not be stored. */
    async saveAll(): Promise<boolean> {
      for (const moduleId of modules) {
        if (!(await save(moduleId))) return false;
      }
      return true;
    },
    unsaved: modules.some((moduleId) => toStore({ draft, typed }, moduleId) !== null),
    /** Another draft is opened: what was typed here is stored, or given up. */
    forget: () => setTyped({}),
    words: (moduleId: string, section: Section) =>
      typed[place(draft, moduleId, section.id)] ?? section.markdown,
    type(moduleId: string, section: Section, words: string) {
      const at = place(draft, moduleId, section.id);
      setTyped(({ [at]: _before, ...others }) =>
        words === section.markdown && !saving.includes(at) ? others : { ...others, [at]: words },
      );
    },
    isSaving: (moduleId: string, sectionId: string) =>
      saving.includes(place(draft, moduleId, sectionId)),
  };
}

export type NarrativeEdits = ReturnType<typeof useNarrativeEdits>;
