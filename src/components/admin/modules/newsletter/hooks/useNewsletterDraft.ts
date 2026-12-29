import { useState } from 'react';
import { DESCRIPTION_MAX_LENGTH, TITLE_MAX_LENGTH } from '../constants';
import type { NewsletterCampaign } from '../types';
import { useUpdateCampaign } from './useNewsletterStudio';

type Fields = Pick<NewsletterCampaign, 'title' | 'description' | 'listIds'>;

const sameWords = (a: string, b: string) => a.trim() === b.trim();

/**
 * What is being changed on a stored newsletter. Only the changed fields are held here:
 * the others always show what is stored, and nothing that is typed while a save is under
 * way, or while the newsletter is read again, is replaced.
 */
export function useNewsletterDraft(campaign: NewsletterCampaign) {
  const [changed, setChanged] = useState<Partial<Fields>>({});
  const update = useUpdateCampaign();

  const { title, description, listIds } = { ...campaign, ...changed };
  const unsaved =
    !sameWords(title, campaign.title) ||
    !sameWords(description, campaign.description) ||
    listIds.join('|') !== campaign.listIds.join('|');
  // An audience is not asked for, as in NewsletterEditor: a newsletter that is only
  // published on the website must still be able to save a corrected title.
  const complete =
    title.trim().length > 0 &&
    title.trim().length <= TITLE_MAX_LENGTH &&
    description.trim().length > 0 &&
    description.trim().length <= DESCRIPTION_MAX_LENGTH;

  /** Whether it was stored. A failure is said by the change itself. */
  const save = async () => {
    try {
      await update.mutateAsync({
        id: campaign.id,
        patch: { title: title.trim(), description: description.trim(), listIds },
      });
    } catch {
      return false;
    }
    setChanged((now) => (now === changed ? {} : now));
    return true;
  };

  return {
    title,
    description,
    listIds,
    change: (fields: Partial<Fields>) => setChanged((now) => ({ ...now, ...fields })),
    discard: () => setChanged({}),
    unsaved,
    complete,
    save,
    saving: update.isPending,
  };
}

export type NewsletterDraft = ReturnType<typeof useNewsletterDraft>;
