/**
 * PortalSheetDialog
 *
 * The client portal's dialog for a short form: a centred dialog on a desktop,
 * a full-screen sheet on a phone, with the title held at the top and the
 * actions held at the bottom, clear of the home indicator
 * (GUIDELINES §8.7, §8.8). One component, so a module does not build its own.
 */
import type { ReactNode } from 'react';
import { X } from 'lucide-react';

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';

interface PortalSheetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  /** The actions, held at the bottom. */
  footer?: ReactNode;
}

export function PortalSheetDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
}: PortalSheetDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideCloseButton
        className="inset-0 flex h-dvh max-h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:inset-auto sm:top-[50%] sm:left-[50%] sm:h-auto sm:max-h-[90dvh] sm:max-w-xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border"
      >
        {/* The title and the description are direct children: that is how the
            kit's DialogContent knows the dialog has them, and names it by them. */}
        <DialogTitle className="px-4 pr-16 pt-[max(1rem,env(safe-area-inset-top))] text-lg font-semibold text-gray-900 sm:px-6 sm:pr-16 sm:pt-5">
          {title}
        </DialogTitle>
        <DialogDescription
          className={
            description
              ? 'border-b border-gray-200 px-4 pb-3 pt-1 text-sm text-gray-600 sm:px-6'
              : 'h-3 border-b border-gray-200 text-[0px]'
          }
        >
          {description ?? title}
        </DialogDescription>
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          aria-label="Close"
          className="absolute right-2 top-[max(0.5rem,env(safe-area-inset-top))] flex size-[44px] items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 sm:top-2"
        >
          <X className="size-5" aria-hidden="true" />
        </button>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">{children}</div>

        {footer ? (
          <div className="flex flex-col-reverse gap-2 border-t border-gray-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end sm:px-6 sm:pb-4">
            {footer}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
