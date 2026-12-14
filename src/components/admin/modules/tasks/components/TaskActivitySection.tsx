import React from 'react';
import { Button } from '../../../../ui/button';
import { Skeleton } from '../../../../ui/skeleton';
import { Textarea } from '../../../../ui/textarea';
import { Activity, Loader2, User } from 'lucide-react';
import type { TaskComment } from '../types';

interface TaskActivitySectionProps {
  comments: TaskComment[];
  disabled: boolean;
  working?: boolean;
  saving: boolean;
  retry?: () => void;
  isLoadingComments: boolean;
  newComment: string;
  setNewComment: React.Dispatch<React.SetStateAction<string>>;
  handleAddComment: () => void;
  handleDeleteComment: (commentId: string) => void;
}

export function TaskActivitySection({
  comments,
  disabled,
  working,
  saving,
  retry,
  isLoadingComments,
  newComment,
  setNewComment,
  handleAddComment,
  handleDeleteComment,
}: TaskActivitySectionProps) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="text-gray-500">
          <Activity className="w-5 h-5" />
        </div>
        <h3 className="font-medium text-gray-900">{working ? 'Updates' : 'Activity'}</h3>
      </div>

      <div className="sm:pl-9 space-y-6">
        {retry && (
          <Button type="button" variant="outline" onClick={retry}>
            Retry comments
          </Button>
        )}
        {/* Comment Input */}
        <div className="flex gap-3">
          <div className="w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center text-gray-500 shrink-0">
            <User className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <Textarea
              id="task-update"
              aria-label={working ? 'Task update' : 'Task comment'}
              placeholder={working ? 'What changed or needs attention?' : 'Write a comment...'}
              disabled={disabled}
              maxLength={5000}
              className="min-h-[80px] text-sm resize-y"
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
            />
            {newComment.trim() && (
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  onClick={handleAddComment}
                  disabled={disabled}
                  className="bg-purple-600 hover:bg-purple-700 text-white"
                >
                  {saving ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
                  {working ? 'Save update' : 'Save Comment'}
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Comment List */}
        {isLoadingComments && comments.length === 0 && (
          <div role="status" aria-label="Loading comments" className="space-y-4">
            {[0, 1].map((i) => (
              <div key={i} className="flex gap-3">
                <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-3 w-40" />
                  <Skeleton className="h-3 w-full" />
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="space-y-6">
          {comments.map((comment) => (
            <div key={comment.id} className="flex gap-3 text-sm group">
              <div className="w-8 h-8 rounded-full bg-purple-100 text-purple-700 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 uppercase border border-purple-200">
                {(comment.authorName || comment.userName || 'A').charAt(0)}
              </div>
              <div className="min-w-0 space-y-1 flex-1 [overflow-wrap:anywhere]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-gray-900">
                    {comment.authorName || comment.userName || 'Admin'}
                  </span>
                  <span className="text-xs text-gray-500">
                    {new Date(comment.createdAt).toLocaleString()}
                  </span>
                </div>
                <div className="text-gray-800 leading-relaxed">{comment.text}</div>
                <div className="flex gap-2 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 [@media(hover:hover)]:group-hover:opacity-100 transition-opacity pt-1">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => handleDeleteComment(comment.id)}
                    className="text-xs text-gray-500 hover:text-red-600 hover:underline"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
