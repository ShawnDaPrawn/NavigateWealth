/** One channel's picture of an event: the picture with its words, and its caption. */
import { useEffect } from 'react';
import { Checkbox } from '../../../../ui/checkbox';
import { Label } from '../../../../ui/label';
import { Textarea } from '../../../../ui/textarea';
import { cn } from '../../../../ui/utils';
import { socialImageFormat } from '@/shared/social/imageFormats';
import { DsButton, DsPill, Notice } from '../../../layout/page';
import { CHANNEL_LABEL } from '../channel-assets/channelAssetsModel';
import { PictureFrame, PictureView } from '../picture/PictureFrame';
import type { PictureWords } from '../picture/pictureLayout';
import { useFinishedPicture } from '../picture/useFinishedPicture';
import type { MarketArtwork } from './marketArtworkApi';
import { isBeingDrawn, isDraft, isToBeDrawn } from './marketArtworkModel';

/** The server takes no more than this either (`social-artwork-routes.ts`). */
const CAPTION_LIMIT: Record<MarketArtwork['channel'], number> = {
  linkedin: 3000,
  instagram: 2200,
  x: 280,
};

interface ArtworkPictureProps {
  artwork: MarketArtwork;
  words: PictureWords;
  caption: string;
  chosen: boolean;
  disabled: boolean;
  onCaption: (caption: string) => void;
  onChosen: (chosen: boolean) => void;
  onRedraw: () => void;
  /** Hands over how to get the finished picture, or null while it cannot be used. */
  onFinished: (id: string, toBlob: (() => Promise<Blob>) | null) => void;
}

function Waiting({ artwork }: { artwork: MarketArtwork }) {
  if (isBeingDrawn(artwork)) return <p className="ds-meta animate-pulse">Being drawn</p>;
  return (
    <p className="ds-meta px-4 text-center">
      {artwork.image_error ?? 'There is no picture.'}
      {isToBeDrawn(artwork) && ' It is tried again within the hour.'}
    </p>
  );
}

export function ArtworkPicture({
  artwork,
  words,
  caption,
  chosen,
  disabled,
  onCaption,
  onChosen,
  onRedraw,
  onFinished,
}: ArtworkPictureProps) {
  const size = socialImageFormat(artwork.channel);
  const draft = isDraft(artwork);
  const ready = artwork.image_status === 'ready' && artwork.image_url !== null;
  const url = ready ? artwork.image_url : null;
  const { canvasRef, showCanvas, failed, retry, usable, toBlob } = useFinishedPicture(
    url,
    size,
    words,
  );

  useEffect(() => {
    onFinished(artwork.id, usable ? toBlob : null);
    return () => onFinished(artwork.id, null);
  }, [artwork.id, usable, toBlob, onFinished]);

  const label = CHANNEL_LABEL[artwork.channel];
  const left = CAPTION_LIMIT[artwork.channel] - caption.length;
  return (
    // The tall picture stands beside the two wide ones.
    <div className={cn('flex min-w-0 flex-col gap-3', size.height > size.width && 'md:row-span-2')}>
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        {draft ? (
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${artwork.id}-chosen`}
              checked={chosen && ready}
              disabled={disabled || !ready}
              onCheckedChange={(checked) => onChosen(checked === true)}
            />
            <Label htmlFor={`${artwork.id}-chosen`} className="cursor-pointer">
              {label}
            </Label>
          </div>
        ) : (
          <>
            <span className="text-sm font-medium">{label}</span>
            <DsPill tone={artwork.status === 'approved' ? 'ok' : 'neutral'}>
              {artwork.status === 'approved' ? 'Saved to Assets' : 'Discarded'}
            </DsPill>
          </>
        )}
        {draft && !isBeingDrawn(artwork) && (
          <DsButton size="sm" variant="ghost" disabled={disabled} onClick={onRedraw}>
            Draw again
          </DsButton>
        )}
      </div>
      <PictureFrame size={size}>
        {url ? (
          <PictureView
            url={url}
            alt={artwork.alt_text || artwork.event_title}
            canvasRef={canvasRef}
            showCanvas={showCanvas}
          />
        ) : (
          <Waiting artwork={artwork} />
        )}
      </PictureFrame>
      {failed && (
        <Notice
          kind="error"
          title="The words could not be set on this picture."
          action={
            <DsButton size="sm" onClick={retry}>
              Try again
            </DsButton>
          }
        />
      )}
      {draft ? (
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor={`${artwork.id}-caption`}>Post text</Label>
            {left < 60 && <span className="ds-meta">{left} left</span>}
          </div>
          <Textarea
            id={`${artwork.id}-caption`}
            value={caption}
            disabled={disabled}
            maxLength={CAPTION_LIMIT[artwork.channel]}
            onChange={(e) => onCaption(e.target.value)}
            className="min-h-44"
          />
        </div>
      ) : (
        <p className="whitespace-pre-line text-sm text-nw-text-2">{artwork.caption}</p>
      )}
    </div>
  );
}
