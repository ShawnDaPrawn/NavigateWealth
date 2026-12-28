/** What staff write on a submission for each other. Saved on purpose, with the button. */
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '../../../../ui/button';
import { Textarea } from '../../../../ui/textarea';
import { DsCard, DsCardBody, DsCardHead } from '../../../layout/page';

export function SubmissionNotes({
  notes = '',
  onSave,
}: {
  notes?: string;
  onSave: (notes: string) => Promise<{ success: boolean }>;
}) {
  // What was typed and is not saved yet. While saving, and when a save fails, the
  // notes behind it change: the text in the box must not follow them.
  const [draft, setDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const value = draft ?? notes;

  const save = async () => {
    setSaving(true);
    const { success } = await onSave(value);
    setSaving(false);
    if (success) {
      setDraft((current) => (current === value ? undefined : current));
      toast.success('Notes saved');
    } else toast.error('Failed to save notes');
  };

  return (
    <DsCard>
      <DsCardHead title="Internal notes" />
      <DsCardBody className="grid gap-3">
        <Textarea
          aria-label="Internal notes"
          value={value}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Only staff see these"
          className="min-h-20 resize-y text-sm"
        />
        {(saving || value !== notes) && (
          <Button
            size="sm"
            variant="outline"
            className="justify-self-end"
            onClick={() => void save()}
            disabled={saving}
          >
            {saving ? 'Saving' : 'Save notes'}
          </Button>
        )}
      </DsCardBody>
    </DsCard>
  );
}
