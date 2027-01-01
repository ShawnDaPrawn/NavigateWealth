/** Market artwork: reading it, and everything that can be done with it. */
import { useCallback, useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { channelAssetsApi } from '../api';
import { socialMediaKeys } from '../hooks/queryKeys';
import { marketArtworkApi, type MarketArtwork } from './marketArtworkApi';
import { isBeingDrawn } from './marketArtworkModel';

const message = (error: unknown, otherwise: string) =>
  error instanceof Error && error.message ? error.message : otherwise;

/** The schedule and the last runs. Looks again by itself while something is being made. */
export function useMarketArtwork() {
  return useQuery({
    queryKey: socialMediaKeys.marketArtwork(),
    queryFn: () => marketArtworkApi.overview(),
    staleTime: 60_000,
    refetchInterval: (query) => {
      const runs = query.state.data?.runs ?? [];
      const busy = runs.some(
        (run) => run.status === 'researching' || run.artworks.some(isBeingDrawn),
      );
      return busy ? 8_000 : false;
    },
  });
}

function useAction<T>(action: (input: T) => Promise<unknown>, otherwise: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: action,
    onError: (error: unknown) => toast.error(message(error, otherwise)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: socialMediaKeys.marketArtwork() }),
  });
}

export const useSwitchMarketArtwork = () =>
  useAction(marketArtworkApi.setEnabled, 'The schedule could not be changed.');
export const useRunMarketArtwork = () =>
  useAction<void>(() => marketArtworkApi.run(), 'The events could not be looked up.');
export const useRedrawArtwork = () =>
  useAction(marketArtworkApi.redraw, 'The picture could not be drawn again.');
export const useDiscardArtworks = () =>
  useAction(async (ids: string[]) => {
    for (const id of ids) await marketArtworkApi.discard(id);
  }, 'The artwork could not be discarded.');

/**
 * Draw what waits while the screen is open, a few at a time, in place of
 * leaving it to the next hourly job. Begins by itself when something waits, and
 * stops when a picture fails: the job tries that one again, and so can a person,
 * with what this returns.
 */
export function useDrawWaiting(anyPending: boolean): () => void {
  const queryClient = useQueryClient();
  const drawing = useRef(false);
  const begun = useRef(false);

  const draw = useCallback(async () => {
    if (drawing.current) return;
    drawing.current = true;
    try {
      let more = true;
      while (more) {
        const report = await marketArtworkApi.draw();
        await queryClient.invalidateQueries({ queryKey: socialMediaKeys.marketArtwork() });
        more = report.left > 0 && report.drawn > 0 && report.failed === 0;
      }
    } catch {
      // Nothing is lost: the hourly job draws what is left.
    } finally {
      drawing.current = false;
    }
  }, [queryClient]);

  useEffect(() => {
    if (anyPending && !begun.current) void draw();
    begun.current = anyPending;
  }, [anyPending, draw]);

  return draw;
}

export interface PictureToSave {
  artwork: MarketArtwork;
  caption: string;
  size: { width: number; height: number };
  toBlob: () => Promise<Blob>;
}

/** Put finished pictures on their channels' shelves, and record that they were approved. */
export function useSaveArtworks() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { pictures: PictureToSave[]; headline: string; support: string }) => {
      for (const { artwork, caption, size, toBlob } of input.pictures) {
        const file = new File([await toBlob()], `navigate-wealth-${artwork.channel}-market.jpg`, {
          type: 'image/jpeg',
        });
        const asset = await channelAssetsApi.upload(artwork.channel, file, {
          caption,
          altText: artwork.alt_text,
          notes: [artwork.event_title, ...artwork.sources.map((source) => source.url)]
            .join('\n')
            .slice(0, 2000),
          width: size.width,
          height: size.height,
          source: 'market-artwork',
        });
        try {
          await marketArtworkApi.approve(artwork.id, {
            assetId: asset.id,
            headline: input.headline,
            support: input.support,
            caption,
          });
        } catch (error) {
          // It is still a draft and will be saved again: not twice on the shelf.
          await channelAssetsApi.remove(asset.id).catch(() => {
            throw new Error(
              'A picture reached Assets without being approved here. Remove it there, then try again.',
            );
          });
          throw error;
        }
      }
      return input.pictures.length;
    },
    onSuccess: (count) =>
      toast.success(`${count === 1 ? 'Picture' : `${count} pictures`} saved to Assets`),
    onError: (error: unknown) =>
      toast.error(message(error, 'The pictures could not be saved to Assets.')),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: socialMediaKeys.marketArtwork() }),
        queryClient.invalidateQueries({ queryKey: socialMediaKeys.channelAssets.all }),
      ]),
  });
}
