/** What staff write on a submission for each other. Saved on purpose, with the button. */
import { useEffect, useState } from 'react';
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
  const [draft, setDraft] = useState(notes);
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft(notes), [notes]);

  const save = async () => {
    setSaving(true);
    const { success } = await onSave(draft);
    setSaving(false);
    if (success) toast.success('Notes saved');
    else toast.error('Failed to save notes');
  };

  return (
    <DsCard>
      <DsCardHead title="Internal notes" />
      <DsCardBody className="grid gap-3">
        <Textarea
          aria-label="Internal notes"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Only staff see these"
          className="min-h-20 resize-y text-sm"
        />
        {(saving || draft !== notes) && (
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
