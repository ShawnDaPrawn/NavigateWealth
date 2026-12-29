/**
 * The attachments section of the task form modal: upload control and the
 * attachment list. JSX moved verbatim from TaskFormModal.tsx; every
 * captured name became a prop.
 */
import React from 'react';
import { File as FileIcon, Loader2, Paperclip, Plus } from 'lucide-react';
import type { Attachment } from './taskFormModalModel';
import { Skeleton } from '../../../../ui/skeleton';
import { formatDay } from '../../../../../shared/formatting/format';

interface TaskAttachmentsSectionProps {
  attachments: Attachment[];
  isUploading: boolean;
  readOnly: boolean;
  handleFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  handleDeleteAttachment: (attachmentId: string) => Promise<void>;
  /** Attachments still loading: rows shaped like the list. */
  isLoading?: boolean;
}

export function TaskAttachmentsSection({
  attachments,
  isUploading,
  readOnly,
  handleFileUpload,
  handleDeleteAttachment,
  isLoading = false,
}: TaskAttachmentsSectionProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="text-gray-500">
            <Paperclip className="w-5 h-5" />
          </div>
          <h3 className="font-medium text-gray-900">Attachments</h3>
        </div>
        <div className="relative">
          <input
            type="file"
            id="file-upload"
            className="sr-only"
            aria-label="Add attachment"
            onChange={handleFileUpload}
            disabled={isUploading || readOnly}
          />
          <label
            htmlFor="file-upload"
            className={`text-xs font-medium flex items-center gap-2 cursor-pointer bg-gray-100 hover:bg-gray-200 text-gray-900 px-3 py-1.5 rounded-md transition-colors ${isUploading || readOnly ? 'opacity-50 pointer-events-none' : ''}`}
          >
            {isUploading ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Plus className="h-3 w-3" />
            )}
            Add
          </label>
        </div>
      </div>

      <div className="pl-9 space-y-3">
        {isLoading && (
          <div role="status" aria-label="Loading attachments" className="space-y-3">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-16 w-full rounded-lg" />
            ))}
          </div>
        )}
        {attachments.map((att) => (
          <div
            key={att.id}
            className="flex items-center gap-3 p-3 border rounded-lg hover:bg-gray-50 transition-colors group"
          >
            <div className="w-10 h-10 bg-gray-100 rounded flex items-center justify-center shrink-0">
              <FileIcon className="h-5 w-5 text-gray-500" />
            </div>
            <div className="flex-1 min-w-0">
              <a
                href={att.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-sm text-gray-900 hover:underline truncate block"
              >
                {att.name}
              </a>
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-gray-500 mt-0.5">
                {att.uploadedBy && (
                  <>
                    <span>{att.uploadedBy}</span>
                    <span>•</span>
                  </>
                )}
                <span>{formatDay(att.uploadedAt)}</span>
                <span>•</span>
                <span>{(att.size / 1024).toFixed(1)} KB</span>
                <span>•</span>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => handleDeleteAttachment(att.id)}
                  className="text-xs text-gray-500 hover:text-red-600 underline"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        ))}
        {attachments.length === 0 && (
          <div className="text-sm text-gray-500 italic">No attachments</div>
        )}
      </div>
    </div>
  );
}
