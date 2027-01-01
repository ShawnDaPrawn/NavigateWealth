/**
 * Branded image: describe a picture, have it drawn, set words over it, use it.
 *
 * What is asked for stands on the left and the picture on the right. The words
 * are not drawn by the model: they are set over the picture here, so they can
 * be changed without drawing it again (`picture/pictureLayout.ts`).
 */
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { copyAndSay } from '@/components/shared/copyAndSay';
import {
  SOCIAL_IMAGE_FORMATS,
  socialImageFormat,
  type SocialImageFormatId,
} from '@/shared/social/imageFormats';
import { Input } from '../../../../ui/input';
import { Label } from '../../../../ui/label';
import { Skeleton } from '../../../../ui/skeleton';
import { Textarea } from '../../../../ui/textarea';
import { cn } from '../../../../ui/utils';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  DsMeta,
  DsSegmented,
  DsState,
  ErrorState,
  Notice,
} from '../../../layout/page';
import { useSaveToShelf } from '../hooks/useChannelAssets';
import { useFinishedImage } from '../hooks/useFinishedImage';
import { useSocialMediaAI } from '../hooks/useSocialMediaAI';
import { PictureFrame, PictureView } from '../picture/PictureFrame';
import { WordsFields } from '../picture/WordsFields';
import { PICTURE_IDEAS } from '../picture/pictureIdeas';
import { NO_WORDS, hasWords } from '../picture/pictureLayout';
import { useFinishedPicture } from '../picture/useFinishedPicture';
import { pictureFilename, saveFile } from '../pictureFile';
import type {
  AIImageRecord,
  ChannelAssetChannel,
  GeneratedImage,
  GenerateImageInput,
  ImageStyle,
} from '../types';

const STYLES: ReadonlyArray<{ value: ImageStyle; label: string; description: string }> = [
  { value: 'editorial', label: 'Editorial', description: 'Like a photograph in a good magazine.' },
  { value: 'photorealistic', label: 'Photo', description: 'A natural, true-to-life photograph.' },
  { value: 'lifestyle', label: 'Lifestyle', description: 'People in a candid, warm moment.' },
  { value: 'conceptual', label: 'Conceptual', description: 'An idea shown through a symbol.' },
  { value: 'abstract', label: 'Abstract', description: 'Shapes and colour, no people.' },
  {
    value: 'data_visualisation',
    label: 'Data',
    description: 'The feel of a chart, without figures.',
  },
];

/** The shelf each format belongs on. Facebook has none. */
const SHELF: Partial<Record<SocialImageFormatId, ChannelAssetChannel>> = {
  linkedin: 'linkedin',
  instagram: 'instagram',
  instagram_story: 'instagram',
  x: 'x',
};

interface AIImageGeneratorProps {
  /** Attach the picture to a new post. */
  onUseImage?: (signedUrl: string, storagePath: string, platform: string) => void;
}

export function AIImageGenerator({ onUseImage }: AIImageGeneratorProps) {
  const [platform, setPlatform] = useState<SocialImageFormatId>('linkedin');
  const [subject, setSubject] = useState('');
  const [style, setStyle] = useState<ImageStyle>('editorial');
  const [topic, setTopic] = useState('');
  const [instructions, setInstructions] = useState('');
  const [quality, setQuality] = useState<'standard' | 'hd'>('standard');
  const [words, setWords] = useState(NO_WORDS);
  const [change, setChange] = useState('');
  const [shown, setShown] = useState<{ image: GeneratedImage; subject: string } | null>(null);

  const pictureRef = useRef<HTMLDivElement>(null);
  const ai = useSocialMediaAI();
  const shelf = useSaveToShelf();
  const finishedImage = useFinishedImage();

  const drawing = ai.isGeneratingImage;
  // While a new one is drawn the frame already has the new one's shape.
  const shownFormat = (drawing || !shown ? platform : shown.image.platform) as SocialImageFormatId;
  const size = socialImageFormat(shownFormat);
  const finished = useFinishedPicture(shown?.image.signedUrl ?? null, size, words);

  const draw = async (request: GenerateImageInput) => {
    // On a phone the picture is below the form, out of sight.
    pictureRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    try {
      const response = await ai.generateImage(request);
      const image = response.success ? response.data?.images?.[0] : undefined;
      if (image) {
        setShown({ image, subject: request.subject });
        setChange('');
      }
    } catch {
      // The hook has told the person.
    }
  };

  const asked = (): GenerateImageInput => ({
    platform,
    subject: subject.trim(),
    style,
    topic: topic.trim() || undefined,
    additionalInstructions: instructions.trim() || undefined,
    quality,
    spaceForHeadline: words.at === 'bottom' && hasWords(words) ? true : undefined,
  });

  const drawNew = () => void draw(asked());
  const drawChange = () => {
    if (!shown) return;
    void draw({
      ...asked(),
      platform: shownFormat,
      subject: shown.subject,
      changeOf: { storagePath: shown.image.storagePath, instruction: change.trim() },
    });
  };

  const openEarlier = (record: AIImageRecord, image: GeneratedImage) => {
    setShown({ image, subject: record.input.subject });
    setPlatform(record.input.platform);
    setSubject(record.input.subject);
    setStyle(record.input.style);
  };

  const filename = () =>
    pictureFilename(
      `${shownFormat}-${Date.now()}`,
      hasWords(words) ? '' : (shown?.image.storagePath ?? ''),
    );

  const download = async () => {
    try {
      saveFile(await finished.toBlob(), filename());
    } catch {
      toast.error('The picture could not be downloaded. Please try again.');
    }
  };

  const attachToPost = async () => {
    if (!shown || !onUseImage) return;
    if (!hasWords(words)) {
      onUseImage(shown.image.signedUrl, shown.image.storagePath, shownFormat);
      return;
    }
    try {
      const kept = await finishedImage.mutateAsync({
        picture: await finished.toBlob(),
        platform: shownFormat,
      });
      onUseImage(kept.signedUrl, kept.storagePath, shownFormat);
    } catch {
      // The hook has told the person.
    }
  };

  const shelfChannel = SHELF[shownFormat];
  const saveToShelf = async () => {
    if (!shown || !shelfChannel) return;
    try {
      const blob = await finished.toBlob();
      await shelf.mutateAsync({
        channel: shelfChannel,
        file: new File([blob], filename(), { type: blob.type || 'image/jpeg' }),
        details: {
          altText: shown.subject,
          width: size.width,
          height: size.height,
          source: 'branded-image',
        },
      });
    } catch {
      // The hook has told the person.
    }
  };

  if (ai.statusLoading) {
    return (
      <div
        aria-busy="true"
        aria-label="Checking the AI service"
        className="grid gap-4 lg:grid-cols-2"
      >
        <Skeleton className="h-80 rounded-xl" />
        <Skeleton className="h-80 rounded-xl" />
      </div>
    );
  }
  if (ai.statusError) {
    return (
      <ErrorState
        title="Unable to check the AI service"
        onRetry={() => void ai.refetchStatus()}
        details={ai.statusError}
      />
    );
  }
  if (!ai.isConfigured) {
    return (
      <ErrorState
        title="AI content generation is not set up"
        description="The OpenAI API key is not configured. Ask an administrator to add it to enable AI content generation."
      />
    );
  }

  const busy = drawing || finishedImage.isPending || shelf.isPending;
  const earlier = (ai.imageHistory ?? []).flatMap((record) =>
    (record.result?.images ?? []).map((image) => ({ record, image })),
  );

  return (
    <div className="space-y-5">
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <DsCard>
          <DsCardHead title="What to draw" />
          <DsCardBody className="space-y-5">
            <div className="space-y-1.5">
              <Label id="picture-format">Where it goes</Label>
              <div role="group" aria-labelledby="picture-format" className="grid grid-cols-2 gap-2">
                {(Object.keys(SOCIAL_IMAGE_FORMATS) as SocialImageFormatId[]).map((id) => (
                  <FormatButton
                    key={id}
                    id={id}
                    chosen={platform === id}
                    onPress={() => setPlatform(id)}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ai-image-subject">What the picture shows</Label>
              <Textarea
                id="ai-image-subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="A couple having coffee on a farmhouse veranda early in the morning"
                rows={3}
                maxLength={500}
              />
              <div role="group" aria-label="Ideas" className="flex flex-wrap gap-1.5">
                {PICTURE_IDEAS.map((idea) => (
                  <button
                    key={idea.label}
                    type="button"
                    className="ds-chip"
                    onClick={() => setSubject(idea.subject)}
                  >
                    {idea.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label id="picture-style">Style</Label>
              <div
                role="group"
                aria-labelledby="picture-style"
                aria-describedby="picture-style-note"
                className="flex flex-wrap gap-1.5"
              >
                {STYLES.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={style === option.value}
                    onClick={() => setStyle(option.value)}
                    className={cn('ds-chip', style === option.value && 'on')}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <p id="picture-style-note" className="ds-meta">
                {STYLES.find((option) => option.value === style)?.description}
              </p>
            </div>

            <fieldset className="space-y-3 border-t border-nw-line pt-4">
              <legend className="sr-only">Words on the picture</legend>
              <WordsFields id="picture" words={words} onChange={setWords} />
            </fieldset>

            <details className="border-t border-nw-line pt-4">
              <summary className="cursor-pointer text-sm font-medium text-nw-text-2 hover:text-nw-ink">
                More options
              </summary>
              <div className="mt-3 space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="ai-image-topic">What the post is about</Label>
                  <Input
                    id="ai-image-topic"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="Tax-free savings accounts"
                    maxLength={300}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ai-image-instructions">Anything else</Label>
                  <Textarea
                    id="ai-image-instructions"
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                    placeholder="Late afternoon light, seen from behind"
                    rows={2}
                    maxLength={500}
                  />
                </div>
                <DsSegmented
                  label="Detail"
                  value={quality}
                  onChange={setQuality}
                  options={[
                    { value: 'standard', label: 'Standard' },
                    { value: 'hd', label: 'Fine detail, slower' },
                  ]}
                />
              </div>
            </details>

            <DsButton
              variant={shown ? 'default' : 'primary'}
              className="w-full justify-center"
              onClick={drawNew}
              disabled={busy || subject.trim().length < 3}
            >
              {drawing ? 'Drawing' : shown ? 'Draw another' : 'Draw the picture'}
            </DsButton>
          </DsCardBody>
        </DsCard>

        <DsCard className="lg:sticky lg:top-4">
          <DsCardHead
            title="Picture"
            actions={
              <DsMeta>
                {size.label}, {size.width} × {size.height}
              </DsMeta>
            }
          />
          <DsCardBody className="space-y-4">
            {ai.imageError && !drawing && (
              <Notice kind="error" title="No picture was drawn.">
                {ai.imageError}
              </Notice>
            )}
            <div ref={pictureRef}>
              <PictureFrame size={size}>
                {drawing ? (
                  <div role="status" className="flex h-full w-full items-center justify-center">
                    <Skeleton className="absolute inset-0 rounded-none" />
                    <p className="relative px-4 text-center text-sm font-medium text-nw-text-2">
                      Drawing. This takes about {quality === 'hd' ? '40' : '20'} seconds.
                    </p>
                  </div>
                ) : shown ? (
                  <PictureView
                    url={shown.image.signedUrl}
                    alt={shown.subject}
                    canvasRef={finished.canvasRef}
                    showCanvas={finished.showCanvas}
                  />
                ) : (
                  <DsState title="No picture yet" />
                )}
              </PictureFrame>
            </div>

            {finished.failed && (
              <Notice
                kind="error"
                title="The words could not be set on this picture."
                action={
                  <DsButton size="sm" onClick={finished.retry}>
                    Try again
                  </DsButton>
                }
              />
            )}

            {shown && !drawing && (
              <>
                <div className="flex flex-wrap gap-2">
                  {onUseImage && (
                    <DsButton
                      variant="primary"
                      onClick={() => void attachToPost()}
                      disabled={busy || !finished.usable}
                    >
                      Use in a post
                    </DsButton>
                  )}
                  {shelfChannel && (
                    <DsButton
                      onClick={() => void saveToShelf()}
                      disabled={busy || !finished.usable}
                    >
                      {shelf.isPending ? 'Saving' : 'Save to Assets'}
                    </DsButton>
                  )}
                  <DsButton onClick={() => void download()} disabled={busy || !finished.usable}>
                    Download
                  </DsButton>
                  <DsButton
                    variant="ghost"
                    onClick={() =>
                      void copyAndSay(
                        shown.image.signedUrl,
                        'Link to the picture without its words copied. It works for an hour.',
                      )
                    }
                  >
                    Copy link
                  </DsButton>
                </div>

                <form
                  className="space-y-1.5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!busy && change.trim().length >= 3) drawChange();
                  }}
                >
                  <Label htmlFor="picture-change">Ask for a change</Label>
                  <div className="flex flex-wrap gap-2">
                    <Input
                      id="picture-change"
                      value={change}
                      onChange={(e) => setChange(e.target.value)}
                      placeholder="Make it early evening"
                      maxLength={500}
                      className="min-w-0 flex-1 basis-48"
                    />
                    <DsButton type="submit" disabled={busy || change.trim().length < 3}>
                      Change it
                    </DsButton>
                  </div>
                </form>

                <details className="text-sm">
                  <summary className="cursor-pointer text-nw-muted hover:text-nw-ink">
                    What the model was asked
                  </summary>
                  <p className="mt-2 whitespace-pre-wrap rounded-[4px] bg-nw-paper-3 p-3 text-xs leading-relaxed text-nw-text-2">
                    {shown.image.revisedPrompt}
                  </p>
                </details>
              </>
            )}
          </DsCardBody>
        </DsCard>
      </div>

      {ai.imageHistoryError ? (
        <ErrorState
          title="Unable to load earlier pictures"
          onRetry={() => void ai.refetchImageHistory()}
          details={ai.imageHistoryError}
        />
      ) : (
        earlier.length > 0 && (
          <DsCard>
            <DsCardHead title="Earlier pictures" />
            <DsCardBody>
              <ul className="flex gap-3 overflow-x-auto pb-1">
                {earlier.map(({ record, image }) => (
                  <li key={image.storagePath} className="shrink-0">
                    <button
                      type="button"
                      aria-pressed={shown?.image.storagePath === image.storagePath}
                      aria-label={`Open: ${record.input.subject}`}
                      onClick={() => openEarlier(record, image)}
                      disabled={drawing}
                      className="block overflow-hidden rounded-[4px] border border-nw-line transition-colors hover:border-nw-ink aria-pressed:border-nw-ink aria-pressed:ring-1 aria-pressed:ring-nw-ink"
                    >
                      <img
                        src={image.signedUrl}
                        alt=""
                        loading="lazy"
                        className="h-28 w-auto max-w-56 object-cover"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </DsCardBody>
          </DsCard>
        )
      )}
    </div>
  );
}

/** One format: its name, its shape in words and its outline. */
function FormatButton({
  id,
  chosen,
  onPress,
}: {
  id: SocialImageFormatId;
  chosen: boolean;
  onPress: () => void;
}) {
  const { label, shape, width, height } = SOCIAL_IMAGE_FORMATS[id];
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onPress}
      className={cn(
        'flex min-h-11 items-center gap-2.5 rounded-[4px] border bg-white px-3 py-2 text-left transition-colors',
        chosen
          ? 'border-nw-ink text-nw-ink ring-1 ring-nw-ink'
          : 'border-nw-line text-nw-text-2 hover:border-nw-ink hover:text-nw-ink',
      )}
    >
      <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center">
        <span
          className={cn('block border', chosen ? 'border-nw-ink bg-nw-ink' : 'border-nw-muted')}
          style={
            width > height
              ? { width: 28, height: Math.round((28 * height) / width) }
              : { height: 28, width: Math.round((28 * width) / height) }
          }
        />
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold leading-tight">{label}</span>
        <span className="ds-meta block leading-tight">{shape.split(' ').at(-1)}</span>
      </span>
    </button>
  );
}
