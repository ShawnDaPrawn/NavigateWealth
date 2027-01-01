/** One event: what happened, its pictures with their words, and the decision. */
import { useCallback, useState } from 'react';
import { socialImageFormat } from '@/shared/social/imageFormats';
import { DsButton, DsCard, DsCardBody, DsCardHead, useConfirm } from '../../../layout/page';
import { NO_WORDS, type PictureWords } from '../picture/pictureLayout';
import { WordsFields } from '../picture/WordsFields';
import { ArtworkPicture } from './ArtworkPicture';
import { isDraft, type ArtworkEvent } from './marketArtworkModel';
import { useDiscardArtworks, useSaveArtworks } from './useMarketArtwork';

interface ArtworkEventPanelProps {
  event: ArtworkEvent;
  onRedraw: (id: string) => void;
}

export function ArtworkEventPanel({ event, onRedraw }: ArtworkEventPanelProps) {
  const first = event.artworks.find(isDraft) ?? event.artworks[0];
  const [words, setWords] = useState<PictureWords>({
    ...NO_WORDS,
    headline: first.headline,
    support: first.support,
    logo: true,
  });
  const [captions, setCaptions] = useState<Record<string, string>>({});
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(new Set());
  const [finished, setFinished] = useState<Record<string, (() => Promise<Blob>) | null>>({});
  const save = useSaveArtworks();
  const discard = useDiscardArtworks();
  const { confirm, confirmDialog } = useConfirm();

  const onFinished = useCallback(
    (id: string, toBlob: (() => Promise<Blob>) | null) =>
      setFinished((current) => ({ ...current, [id]: toBlob })),
    [],
  );

  const drafts = event.artworks.filter(isDraft);
  const captionOf = (artwork: (typeof drafts)[number]) => captions[artwork.id] ?? artwork.caption;
  const chosen = drafts.filter((artwork) => finished[artwork.id] && !leftOut.has(artwork.id));
  const busy = save.isPending || discard.isPending;
  const unwritten = chosen.some((artwork) => !captionOf(artwork).trim());

  const saveChosen = () =>
    save.mutate({
      headline: words.headline.trim(),
      support: words.support.trim(),
      pictures: chosen.map((artwork) => ({
        artwork,
        caption: captionOf(artwork).trim(),
        size: socialImageFormat(artwork.channel),
        toBlob: finished[artwork.id]!,
      })),
    });
  const askDiscard = async () => {
    const ok = await confirm({
      title: 'Discard this artwork?',
      description: 'The pictures that are not saved to Assets are not offered again.',
      confirmLabel: 'Discard',
      destructive: true,
    });
    if (ok) discard.mutate(drafts.map((artwork) => artwork.id));
  };

  return (
    <DsCard>
      <DsCardHead title={event.title} />
      <DsCardBody className="space-y-5">
        <div className="max-w-3xl space-y-2 text-sm">
          <p>{event.summary}</p>
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            {event.sources.map((source) => (
              <a
                key={source.url}
                href={source.url}
                target="_blank"
                rel="noreferrer"
                className="break-words text-nw-violet underline-offset-2 hover:underline"
              >
                {source.title}
              </a>
            ))}
          </p>
        </div>
        {drafts.length > 0 && (
          <div className="max-w-xl border-t border-nw-line pt-5">
            <WordsFields id={event.key} words={words} onChange={setWords} />
          </div>
        )}
        <div className="grid gap-6 border-t border-nw-line pt-5 md:grid-cols-2">
          {event.artworks.map((artwork) => (
            <ArtworkPicture
              key={artwork.id}
              artwork={artwork}
              words={
                isDraft(artwork)
                  ? words
                  : { ...words, headline: artwork.headline, support: artwork.support }
              }
              caption={captionOf(artwork)}
              chosen={!leftOut.has(artwork.id)}
              disabled={busy}
              onCaption={(caption) => setCaptions({ ...captions, [artwork.id]: caption })}
              onChosen={(isChosen) => {
                const next = new Set(leftOut);
                if (isChosen) next.delete(artwork.id);
                else next.add(artwork.id);
                setLeftOut(next);
              }}
              onRedraw={() => onRedraw(artwork.id)}
              onFinished={onFinished}
            />
          ))}
        </div>
        {drafts.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-nw-line pt-5">
            <DsButton
              variant="primary"
              disabled={busy || unwritten || chosen.length === 0}
              onClick={saveChosen}
            >
              {save.isPending
                ? 'Saving'
                : chosen.length > 1
                  ? `Save ${chosen.length} pictures to Assets`
                  : 'Save to Assets'}
            </DsButton>
            <DsButton disabled={busy} onClick={() => void askDiscard()}>
              Discard
            </DsButton>
          </div>
        )}
        {confirmDialog}
      </DsCardBody>
    </DsCard>
  );
}
