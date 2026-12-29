/**
 * VersionHistory — Article Version History Panel (Phase 4)
 *
 * Slide-out panel that displays all saved versions of an article,
 * showing diffs, word count changes, and allowing restoration
 * of previous versions.
 *
 * @module publications/components/VersionHistory
 */

import { useState, useEffect, useCallback } from 'react';
import { cleanHtml } from '@/utils/safeHtml';
import { History, ChevronLeft, RotateCcw, Eye, Loader2, User, Hash, Type } from 'lucide-react';
import { ErrorState, Notice, PageHeader, useConfirm } from '../../../layout/page';
import { Skeleton } from '../../../../ui/skeleton';
import { Button } from '../../../../ui/button';
import { Badge } from '../../../../ui/badge';
import { cn } from '../../../../ui/utils';
import { PublicationsAPI } from '../api';
import type { ArticleVersion } from '../types';
import { toast } from 'sonner';
import { formatNumber } from '../../../../../shared/formatting/format';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface VersionHistoryProps {
  articleId: string;
  /** Shown in the back link ("‹ <title>"). */
  articleTitle?: string;
  isOpen: boolean;
  onClose: () => void;
  /** Called after a version is restored — the parent should refetch */
  onRestore: () => void;
  /** The editor holds edits that were not saved, and a restore replaces them. */
  unsaved?: boolean;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString('en-ZA', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function timeAgo(iso: string): string {
  const now = Date.now();
  const then = new Date(iso).getTime();
  const diff = now - then;

  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;

  return formatTimestamp(iso);
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function VersionHistory({
  articleId,
  articleTitle,
  isOpen,
  onClose,
  onRestore,
  unsaved = false,
}: VersionHistoryProps) {
  const { confirm, confirmDialog } = useConfirm();
  const [versions, setVersions] = useState<ArticleVersion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewVersion, setPreviewVersion] = useState<ArticleVersion | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);

  // Fetch versions
  const loadVersions = useCallback(async () => {
    if (!articleId) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await PublicationsAPI.Versions.getVersions(articleId);
      setVersions(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load version history');
    } finally {
      setIsLoading(false);
    }
  }, [articleId]);

  useEffect(() => {
    if (isOpen && articleId) {
      loadVersions();
    }
  }, [isOpen, articleId, loadVersions]);

  // Save current version (manual snapshot)
  const handleSaveVersion = useCallback(async () => {
    try {
      await PublicationsAPI.Versions.createVersion(articleId, 'manual');
      toast.success('Version snapshot saved');
      await loadVersions();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save version';
      setError(msg);
      toast.error(msg);
    }
  }, [articleId, loadVersions]);

  // Restore a version
  const handleRestore = useCallback(
    async (versionId: string) => {
      setRestoring(versionId);
      try {
        await PublicationsAPI.Versions.restoreVersion(articleId, versionId);
        toast.success('Version restored successfully');
        setPreviewVersion(null);
        onRestore();
        await loadVersions();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to restore version';
        setError(msg);
        toast.error(msg);
      } finally {
        setRestoring(null);
      }
    },
    [articleId, onRestore, loadVersions],
  );

  // Diff indicator
  const getChangeIndicator = useCallback(
    (version: ArticleVersion, index: number) => {
      if (index === versions.length - 1) return null; // first version
      const prev = versions[index + 1];
      if (!prev) return null;

      const wordDiff = version.word_count - prev.word_count;
      if (wordDiff > 0) return { text: `+${wordDiff} words`, color: 'text-green-600' };
      if (wordDiff < 0) return { text: `${wordDiff} words`, color: 'text-red-600' };
      return { text: 'No word change', color: 'text-gray-400' };
    },
    [versions],
  );

  if (!isOpen) return null;

  return (
    <div className="space-y-6" data-testid="version-history-page">
      <button
        type="button"
        onClick={onClose}
        className="inline-flex w-fit items-center gap-1 rounded text-sm text-nw-text-2 hover:text-nw-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        {articleTitle || 'Back to the article'}
      </button>
      <PageHeader
        title="Version history"
        description={`Restore replaces the current content · ${versions.length} version${versions.length !== 1 ? 's' : ''} saved · up to 50 kept per article`}
        actions={
          <Button variant="outline" onClick={handleSaveVersion}>
            <History className="h-4 w-4" aria-hidden="true" />
            Save snapshot now
          </Button>
        }
      />
      {confirmDialog}

      <div className="max-w-3xl rounded-xl border border-nw-line bg-white">
        <div>
          {isLoading && (
            <div aria-busy="true" aria-label="Loading history" className="space-y-3 p-5">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-16 w-full rounded-lg" />
              ))}
            </div>
          )}

          {!isLoading && error && versions.length === 0 && (
            <ErrorState
              title="Unable to load version history"
              onRetry={() => void loadVersions()}
              details={error}
            />
          )}
          {!isLoading && error && versions.length > 0 && (
            <Notice kind="error" title="That did not work:" className="m-4">
              {error}
            </Notice>
          )}

          {!isLoading && !error && versions.length === 0 && (
            <div className="flex flex-col items-center justify-center py-16 px-6 text-center">
              <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center mb-3">
                <History className="h-6 w-6 text-gray-400" />
              </div>
              <p className="text-sm font-medium text-gray-700 mb-1">No versions yet</p>
              <p className="text-xs text-gray-500 mb-4">
                Versions are created automatically when you save changes. You can also create a
                manual snapshot.
              </p>
              <Button variant="outline" size="sm" onClick={handleSaveVersion} className="gap-1.5">
                <History className="h-3.5 w-3.5" />
                Create first snapshot
              </Button>
            </div>
          )}

          {!isLoading && versions.length > 0 && (
            <div className="py-2">
              {/* Timeline */}
              <div className="relative">
                {/* Vertical line */}
                <div className="absolute left-[29px] top-4 bottom-4 w-px bg-gray-200" />

                {versions.map((version, index) => {
                  const change = getChangeIndicator(version, index);
                  const isFirst = index === 0;
                  const isPreviewing = previewVersion?.id === version.id;

                  return (
                    <div
                      key={version.id}
                      className={cn(
                        'relative px-5 py-3 transition-colors',
                        isPreviewing && 'bg-blue-50/50',
                      )}
                    >
                      {/* Timeline dot */}
                      <div
                        className={cn(
                          'absolute left-[25px] top-[18px] w-[9px] h-[9px] rounded-full border-2 bg-white z-10',
                          isFirst ? 'border-blue-500' : 'border-gray-300',
                        )}
                      />

                      <div className="ml-10">
                        {/* Version header */}
                        <div className="flex items-center justify-between mb-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-gray-900">
                              v{version.version_number}
                            </span>
                            {isFirst && (
                              <Badge className="text-[9px] px-1 py-0 h-3.5 bg-blue-100 text-blue-700 border-0">
                                Latest
                              </Badge>
                            )}
                          </div>
                          <span className="text-[10px] text-gray-400">
                            {timeAgo(version.created_at)}
                          </span>
                        </div>

                        {/* Change summary */}
                        <p className="text-xs text-gray-600 mb-1.5">{version.change_summary}</p>

                        {/* Stats */}
                        <div className="flex items-center gap-3 text-[10px] text-gray-400 mb-2">
                          <span className="flex items-center gap-1">
                            <Hash className="h-3 w-3" />
                            {formatNumber(version.word_count)} words
                          </span>
                          <span className="flex items-center gap-1">
                            <Type className="h-3 w-3" />
                            {formatNumber(version.char_count)} chars
                          </span>
                          {change && (
                            <span className={cn('font-medium', change.color)}>{change.text}</span>
                          )}
                          <span className="flex items-center gap-1">
                            <User className="h-3 w-3" />
                            {version.edited_by}
                          </span>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setPreviewVersion(isPreviewing ? null : version)}
                            className="h-6 text-[10px] px-2"
                          >
                            <Eye className="h-3 w-3 mr-1" />
                            {isPreviewing ? 'Hide' : 'Preview'}
                          </Button>

                          {!isFirst && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={async () => {
                                const ok = await confirm({
                                  title: `Restore version ${version.version_number}?`,
                                  description: `This replaces the current content of the article. The current content is kept as a version first.${unsaved ? ' Edits you have not saved are lost.' : ''}`,
                                  confirmLabel: 'Restore',
                                });
                                if (ok) void handleRestore(version.id);
                              }}
                              disabled={restoring === version.id}
                              className="h-6 text-[10px] px-2 text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                            >
                              {restoring === version.id ? (
                                <Loader2 className="h-3 w-3 animate-spin mr-1" />
                              ) : (
                                <RotateCcw className="h-3 w-3 mr-1" />
                              )}
                              Restore
                            </Button>
                          )}
                        </div>

                        {/* Preview content */}
                        {isPreviewing && (
                          <div className="mt-3 bg-white border border-blue-200 rounded-lg overflow-hidden">
                            <div className="px-3 py-2 bg-blue-50 border-b border-blue-200 flex items-center justify-between">
                              <span className="text-[10px] font-semibold text-blue-700 uppercase tracking-wider">
                                Version {version.version_number} Preview
                              </span>
                              <span className="text-[10px] text-blue-500">
                                {formatTimestamp(version.created_at)}
                              </span>
                            </div>
                            <div className="p-3">
                              <p className="text-xs font-medium text-gray-900 mb-1">
                                {version.title}
                              </p>
                              {version.excerpt && (
                                <p className="text-[11px] text-gray-500 mb-2 italic">
                                  {version.excerpt}
                                </p>
                              )}
                              <div
                                className="prose prose-xs max-w-none text-[11px] text-gray-600 leading-relaxed max-h-48 overflow-y-auto"
                                dangerouslySetInnerHTML={{
                                  __html: cleanHtml(
                                    version.body || '<p class="text-gray-400">No content</p>',
                                  ),
                                }}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
