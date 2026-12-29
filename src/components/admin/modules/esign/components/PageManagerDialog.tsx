/**
 * "Manage pages" in the studio: move, turn and remove pages of the uploaded PDF
 * before it is sent. The file stays as it was uploaded. Only the list of pages
 * is stored; the server applies it when the document is sent, and puts the
 * fields on the changed pages (`esign-pdf-transform.ts`).
 */

import { useEffect, useRef, useState, type DragEvent } from 'react';
import { ArrowLeft, ArrowRight, Eye, Loader2, RotateCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/dialog';
import { Button } from '../../../../ui/button';
import { ScrollArea } from '../../../../ui/scroll-area';
import { cn } from '../../../../ui/utils';
import { ErrorState, Notice } from '../../../layout/page';
import { esignApi, type PageManifestPayload } from '../api';
import { PageThumbnail } from './PageThumbnail';
import { usePdfDocument } from './usePdfDocument';

interface PageManagerProps {
  onClose: () => void;
  envelopeId: string;
  /** Called after changed pages were saved, with the new place of each page. */
  onApplied?: (newPageCount: number, pageMap: Record<number, number | null>) => void;
}

interface PageEntry {
  /** 1-based page of the uploaded PDF. */
  sourcePage: number;
  rotation: 0 | 90 | 180 | 270;
  /** Follows the page when it moves. */
  uid: number;
}

const asUploaded = (count: number): PageEntry[] =>
  Array.from({ length: count }, (_, uid) => ({ sourcePage: uid + 1, rotation: 0, uid }));

const same = (a: PageEntry[], b: PageEntry[]) =>
  a.length === b.length &&
  a.every((page, i) => page.sourcePage === b[i].sourcePage && page.rotation === b[i].rotation);

const ACTION =
  'rounded p-1 text-gray-600 hover:bg-gray-100 disabled:pointer-events-none disabled:opacity-30';

export function PageManagerDialog({ open, ...props }: PageManagerProps & { open: boolean }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="max-w-5xl h-[85vh] flex flex-col p-0">
        <DialogHeader className="px-5 py-3 border-b">
          <DialogTitle>Manage pages</DialogTitle>
          <DialogDescription>
            Move, turn or remove pages. The PDF you uploaded is kept as it is.
          </DialogDescription>
        </DialogHeader>
        <PageManager {...props} />
      </DialogContent>
    </Dialog>
  );
}

interface Source {
  url: string;
  manifest: PageManifestPayload | null;
}

/**
 * The document is asked for here, not taken from the studio: it can have been
 * replaced since the studio opened, and the link to a file ends after an hour.
 */
function PageManager(props: PageManagerProps) {
  const { envelopeId } = props;
  const [source, setSource] = useState<Source>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([esignApi.listEnvelopeDocuments(envelopeId), esignApi.getPageManifest(envelopeId)])
      .then(([{ documents }, { manifest }]) => {
        if (cancelled) return;
        const url = documents[0]?.url;
        if (url) setSource({ url, manifest });
        else setFailed(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [envelopeId, attempt]);

  const retry = () => {
    setSource(undefined);
    setFailed(false);
    setAttempt((n) => n + 1);
  };
  if (failed) return <NotLoaded onRetry={retry} />;
  if (!source) return <Loading />;
  return <PagesOf {...props} key={attempt} source={source} onRetry={retry} />;
}

/** Nothing can be changed before the file is there: it alone knows how many pages it has. */
function PagesOf({
  source,
  onRetry,
  ...props
}: PageManagerProps & { source: Source; onRetry: () => void }) {
  const { loaded, error } = usePdfDocument(source.url);
  if (error) return <NotLoaded onRetry={onRetry} />;
  if (!loaded) return <Loading />;
  return <PageCards {...props} {...loaded} manifest={source.manifest} />;
}

const NotLoaded = ({ onRetry }: { onRetry: () => void }) => (
  <div className="flex-1 px-5 py-3">
    <ErrorState
      title="Could not load the pages"
      description="Nothing was changed."
      onRetry={onRetry}
    />
  </div>
);

const Loading = () => (
  <p role="status" className="flex-1 px-5 py-3 text-sm text-gray-500">
    Loading the pages…
  </p>
);

type LoadedPdf = NonNullable<ReturnType<typeof usePdfDocument>['loaded']>;

function PageCards({
  onClose,
  envelopeId,
  onApplied,
  pdf,
  pages: { length: pageCount },
  manifest: saved,
}: PageManagerProps & LoadedPdf & { manifest: PageManifestPayload | null }) {
  const [stored] = useState(
    () => saved?.pages.map((page, uid) => ({ ...page, uid })) ?? asUploaded(pageCount),
  );
  const [pages, setPages] = useState<PageEntry[]>(stored);
  const [saving, setSaving] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string>();
  const [previewing, setPreviewing] = useState(false);
  const [dragged, setDragged] = useState<number>();
  const grid = useRef<HTMLUListElement>(null);
  const moved = useRef<{ uid: number; by: number }>(undefined);

  // A card that changes its place loses the focus. Give it back, so that the
  // next press of the key moves the same page further.
  useEffect(() => {
    if (!moved.current) return;
    const { uid, by } = moved.current;
    moved.current = undefined;
    const button = (direction: number) =>
      grid.current?.querySelector<HTMLButtonElement>(
        `[data-page="${uid}"] [data-by="${direction}"]:not(:disabled)`,
      );
    (button(by) ?? button(-by))?.focus();
  }, [pages]);

  const change = (next: PageEntry[]) => {
    setPages(next);
    // The preview shows the pages as they were.
    setPreviewUrl(undefined);
  };

  const movePage = (uid: number, to: number) => {
    const page = pages.find((p) => p.uid === uid);
    if (!page) return;
    const next = pages.filter((p) => p !== page);
    next.splice(to, 0, page);
    change(next);
  };

  const manifest = (): PageManifestPayload => ({
    version: 1,
    pages: pages.map(({ sourcePage, rotation }) => ({ sourcePage, rotation })),
  });

  const handleSave = async () => {
    setSaving(true);
    try {
      if (same(pages, asUploaded(pageCount))) {
        await esignApi.clearPageManifest(envelopeId);
        toast.success('The pages are as you uploaded them.');
      } else {
        await esignApi.savePageManifest(envelopeId, manifest());
        const pageMap: Record<number, number | null> = {};
        for (let page = 1; page <= pageCount; page++) pageMap[page] = null;
        pages.forEach((page, i) => (pageMap[page.sourcePage] ??= i + 1));
        onApplied?.(pages.length, pageMap);
        toast.success('Page changes saved');
      }
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save page changes');
    } finally {
      setSaving(false);
    }
  };

  const handlePreview = async () => {
    setPreviewing(true);
    try {
      setPreviewUrl((await esignApi.materializePagePreview(envelopeId, manifest())).url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setPreviewing(false);
    }
  };

  const kept = new Set(pages.map((p) => p.sourcePage));
  const removed = asUploaded(pageCount)
    .map((p) => p.sourcePage)
    .filter((page) => !kept.has(page));
  const unchanged = same(pages, stored);

  const target = (index: number) => ({
    onDragOver: (event: DragEvent) => {
      if (dragged !== undefined) event.preventDefault();
    },
    onDrop: (event: DragEvent) => {
      if (dragged === undefined) return;
      event.preventDefault();
      movePage(dragged, index);
      setDragged(undefined);
    },
  });

  return (
    <>
      {removed.length > 0 && (
        <Notice
          kind="attention"
          className="mx-5 mt-3"
          title={removed.length === 1 ? 'Page removed:' : 'Pages removed:'}
        >
          {removed.slice(0, 8).join(', ')}
          {removed.length > 8 && ` and ${removed.length - 8} more`}. Fields on a removed page are
          not sent.
        </Notice>
      )}

      <ScrollArea className="flex-1 px-5 py-3">
        <ul
          ref={grid}
          aria-label="Pages"
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5"
        >
          {pages.map((page, index) => {
            const place = index + 1;
            const move = (by: number) => {
              moved.current = { uid: page.uid, by };
              movePage(page.uid, index + by);
            };
            return (
              <li
                key={page.uid}
                data-page={page.uid}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', `Page ${place}`);
                  setDragged(page.uid);
                }}
                onDragEnd={() => setDragged(undefined)}
                {...target(index)}
                className={cn(
                  'group cursor-grab overflow-hidden rounded-lg border bg-white shadow-sm hover:shadow-md',
                  dragged === page.uid && 'opacity-40',
                )}
              >
                <div className="flex aspect-[1/1.4] items-center justify-center overflow-hidden bg-gray-100 p-1.5">
                  <PageThumbnail
                    pdf={pdf}
                    sourcePage={page.sourcePage}
                    rotation={page.rotation}
                    label={`Page ${place}`}
                  />
                </div>
                <div className="border-t px-2 py-1.5 text-xs">
                  <p className="text-gray-700">
                    Page {place}
                    {page.sourcePage !== place && (
                      <span className="text-gray-500"> (was {page.sourcePage})</span>
                    )}
                  </p>
                  <div className="ds-reveal -mx-1 mt-1 flex items-center justify-between">
                    <button
                      type="button"
                      data-by={-1}
                      disabled={index === 0}
                      onClick={() => move(-1)}
                      className={ACTION}
                      aria-label={`Move page ${place} earlier`}
                      title="Move earlier"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        change(
                          pages.map((p) =>
                            p === page
                              ? {
                                  ...p,
                                  rotation: ((p.rotation + 90) % 360) as PageEntry['rotation'],
                                }
                              : p,
                          ),
                        )
                      }
                      className={ACTION}
                      aria-label={`Turn page ${place}`}
                      title="Turn"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={pages.length === 1}
                      onClick={() => change(pages.filter((p) => p !== page))}
                      className={cn(ACTION, 'text-red-600 hover:bg-red-50')}
                      aria-label={`Remove page ${place}`}
                      title="Remove"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      data-by={1}
                      disabled={place === pages.length}
                      onClick={() => move(1)}
                      className={ACTION}
                      aria-label={`Move page ${place} later`}
                      title="Move later"
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </ScrollArea>

      {previewUrl && (
        <div className="mx-5 mb-3 overflow-hidden rounded border bg-gray-50">
          <div className="flex items-center justify-between border-b px-3 py-1.5 text-xs text-gray-600">
            <span>Preview</span>
            <button
              type="button"
              onClick={() => setPreviewUrl(undefined)}
              className="text-gray-500 hover:text-gray-800"
            >
              Close preview
            </button>
          </div>
          <iframe src={previewUrl} title="Preview" className="h-64 w-full bg-white" />
        </div>
      )}

      <DialogFooter className="flex flex-row items-center gap-2 border-t px-5 py-3">
        <Button variant="ghost" onClick={() => change(asUploaded(pageCount))} disabled={saving}>
          Reset to original
        </Button>
        <div className="flex-1" />
        <Button
          variant="outline"
          onClick={handlePreview}
          disabled={saving || previewing || unchanged}
        >
          {previewing ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Eye className="mr-2 h-4 w-4" />
          )}
          Preview
        </Button>
        <Button variant="outline" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button onClick={handleSave} disabled={saving || unchanged}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save changes
        </Button>
      </DialogFooter>
    </>
  );
}
