import { Inbox, Loader2, Plus } from 'lucide-react';
import { Button } from '../../../../ui/button';
import { ErrorState } from '../../../layout/page';

interface KBListStateProps {
  /** The entries have been read. */
  read: boolean;
  loading: boolean;
  /** There is no entry at all, as opposed to none that matches the filters. */
  none: boolean;
  onRetry: () => void;
  onCreate: () => void;
  onClearFilters: () => void;
}

/** What stands where the entries would be, when none is shown. */
export function KBListState({
  read,
  loading,
  none,
  onRetry,
  onCreate,
  onClearFilters,
}: KBListStateProps) {
  if (loading) {
    return (
      <div role="status" className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-purple-600" aria-label="Loading entries" />
      </div>
    );
  }
  if (!read) return <ErrorState title="Unable to load the entries" onRetry={onRetry} />;
  return (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-12 text-center">
      <Inbox className="h-8 w-8 text-gray-300 mx-auto mb-3" />
      <p className="text-sm font-medium text-gray-700 mb-1">
        {none ? 'No entries yet' : 'No entries match these filters'}
      </p>
      <p className="text-xs text-gray-500 mb-4 max-w-md mx-auto">
        {none
          ? 'Upload your own Markdown or add an entry. Anything you mark Live is used in answers immediately; published articles are already covered.'
          : 'Try a different search or clear the filters.'}
      </p>
      {none ? (
        <Button onClick={onCreate} className="gap-2 bg-purple-600 hover:bg-purple-700">
          <Plus className="h-4 w-4" />
          Add your first entry
        </Button>
      ) : (
        <Button variant="outline" onClick={onClearFilters}>
          Clear filters
        </Button>
      )}
    </div>
  );
}
