import { FileText, Loader2, Trash2 } from 'lucide-react';
import { Badge } from '../../../../../ui/badge';
import { Button } from '../../../../../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../../../../ui/card';
import { ErrorState } from '../../../../layout/page';
import { formatDate, sessionState, type SessionSummary } from './willChatModel';

interface EarlierInterviewsProps {
  /** `null` when they could not be loaded. */
  sessions: SessionSummary[] | null;
  isLoading: boolean;
  onRetry: () => void;
  onOpen: (sessionId: string) => void;
  onDelete: (session: SessionSummary) => void;
  isDeleting: boolean;
}

/** The will interviews held with this client so far, to read or to go on with. */
export function EarlierInterviews({
  sessions,
  isLoading,
  onRetry,
  onOpen,
  onDelete,
  isDeleting,
}: EarlierInterviewsProps) {
  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!sessions) {
    return (
      <ErrorState
        title="Unable to load the earlier interviews"
        description="There may be one that is not finished. Look here before you begin another."
        onRetry={onRetry}
      />
    );
  }
  if (sessions.length === 0) return null;
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Previous Sessions</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <div className="divide-y">
          {sessions.map((s) => (
            <div
              key={s.id}
              className="flex items-center justify-between px-6 py-3 hover:bg-gray-50 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-8 w-8 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0">
                  <FileText className="h-4 w-4 text-gray-500" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">Session {formatDate(s.createdAt)}</p>
                  <p className="text-xs text-muted-foreground">{s.messageCount} messages</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                <Badge
                  variant={s.willReady ? 'default' : 'secondary'}
                  className={s.willReady ? 'bg-green-600 hover:bg-green-700 text-white' : ''}
                >
                  {sessionState(s)}
                </Badge>
                <Button variant="outline" size="sm" onClick={() => onOpen(s.id)}>
                  {s.willReady ? 'View' : 'Resume'}
                </Button>
                <Button
                  aria-label="Delete this interview"
                  variant="outline"
                  size="sm"
                  onClick={() => onDelete(s)}
                  disabled={isDeleting}
                >
                  {isDeleting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
