import type { ReactNode } from 'react';
import { ChevronLeft, Loader2, Save } from 'lucide-react';
import { PageHeader } from '../../../layout/page';
import { useFilledIn, useUnfinishedWork } from '../../../../shared/unsaved-changes';
import { Button } from '../../../../ui/button';

interface SubPageFormProps {
  /** The list the form belongs to, named on the way back. */
  list: string;
  title: string;
  description?: string;
  saveLabel: string;
  saving: boolean;
  /** What the button does. Left out where it submits the form named by `formId`. */
  onSave?: () => void;
  formId?: string;
  onClose: () => void;
  /** What is wrong with the form, above the card. */
  errors?: ReactNode;
  children: ReactNode;
}

/**
 * A form that is a page of its own inside a Publications tab: a team member, a vacancy, a
 * template. It is stored by its button alone, so it asks before anything filled in is left.
 * Give it the record's id as `key`: another record is another form.
 */
export function SubPageForm({
  list,
  title,
  description,
  saveLabel,
  saving,
  onSave,
  formId,
  onClose,
  errors,
  children,
}: SubPageFormProps) {
  const { filledIn, watch } = useFilledIn();
  const { leave, leaveDialog } = useUnfinishedWork({
    unfinished: filledIn && !saving,
    message:
      'What you filled in is not saved, and is lost when you leave. To keep it, stay and save it.',
  });
  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => leave(onClose)}
        className="inline-flex w-fit items-center gap-1 rounded text-sm text-nw-text-2 hover:text-nw-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        {list}
      </button>
      <PageHeader
        title={title}
        description={description}
        actions={
          <>
            <Button variant="outline" onClick={() => leave(onClose)} disabled={saving}>
              Cancel
            </Button>
            <Button
              type={formId ? 'submit' : 'button'}
              form={formId}
              onClick={onSave}
              disabled={saving}
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-4 w-4" aria-hidden="true" />
              )}
              {saveLabel}
            </Button>
          </>
        }
      />
      {errors}
      <div className="max-w-3xl rounded-xl border border-nw-line bg-white p-6" {...watch}>
        {children}
      </div>
      {leaveDialog}
    </div>
  );
}
