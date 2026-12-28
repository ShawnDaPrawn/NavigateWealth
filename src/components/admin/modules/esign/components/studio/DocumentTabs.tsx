/**
 * The documents of an envelope, one tab each, above the page in the studio.
 * While the envelope is a draft another PDF can be added, and any but the last
 * one taken out.
 */
import type { RefObject } from 'react';
import { FileText, Loader2, Plus, X } from 'lucide-react';
import { cn } from '../../../../../ui/utils';
import type { EnvelopeDocumentRef } from '../../api';

interface DocumentTabsProps {
  documents: EnvelopeDocumentRef[];
  activeId: string;
  /** Fields placed on each document, by its id. */
  fieldCounts: Record<string, number>;
  isDraft: boolean;
  loading: boolean;
  adding: boolean;
  inputRef: RefObject<HTMLInputElement>;
  onOpen: (documentId: string) => void;
  onAdd: (file: File) => void;
  onRemove: (documentId: string) => void;
}

export function DocumentTabs({
  documents,
  activeId,
  fieldCounts,
  isDraft,
  loading,
  adding,
  inputRef,
  onOpen,
  onAdd,
  onRemove,
}: DocumentTabsProps) {
  const canRemove = isDraft && documents.length > 1;
  return (
    <div className="absolute top-0 left-0 right-0 z-10 bg-white/95 backdrop-blur border-b border-gray-200 px-2 py-1.5 flex items-center gap-1 overflow-x-auto">
      <FileText className="h-3.5 w-3.5 text-gray-400 shrink-0 ml-1" aria-hidden="true" />
      {documents.map((d) => {
        const isActive = d.document_id === activeId;
        const fieldCount = fieldCounts[d.document_id] ?? 0;
        return (
          <div
            key={d.document_id}
            className={cn(
              'group flex items-center gap-1 rounded-md border text-xs whitespace-nowrap shrink-0',
              isActive
                ? 'bg-blue-50 border-blue-200 text-blue-900'
                : 'border-transparent hover:bg-gray-100 text-gray-700',
            )}
          >
            <button
              type="button"
              aria-current={isActive || undefined}
              className="px-2 py-1 flex items-center gap-1.5"
              onClick={() => onOpen(d.document_id)}
              title={d.original_filename}
            >
              <span className="max-w-[160px] truncate">{d.display_name}</span>
              {fieldCount > 0 && (
                <span
                  className={cn(
                    'text-[10px] px-1 py-px rounded',
                    isActive ? 'bg-blue-200 text-blue-900' : 'bg-gray-200 text-gray-700',
                  )}
                >
                  {fieldCount}
                </span>
              )}
            </button>
            {canRemove && (
              <button
                type="button"
                onClick={() => onRemove(d.document_id)}
                className="ds-reveal p-1 rounded hover:bg-red-100 text-gray-400 hover:text-red-600"
                title="Remove document"
                aria-label={`Remove ${d.display_name}`}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        );
      })}
      {isDraft && (
        <>
          <button
            type="button"
            disabled={adding || loading}
            onClick={() => inputRef.current?.click()}
            className="ml-1 px-2 py-1 text-xs flex items-center gap-1 rounded-md text-gray-600 hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
            title="Add another PDF to this envelope"
          >
            {adding ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
            <span>Add document</span>
          </button>
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) onAdd(file);
            }}
          />
        </>
      )}
    </div>
  );
}
