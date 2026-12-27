/**
 * Estate Planning — Step 4: Finalise & Publish
 */

import { useState } from 'react';
import { Label } from '../../../../ui/label';
import { Textarea } from '../../../../ui/textarea';
import { AdviserReview, FNAStepNavigation } from '../../fna';
import { describeOverrides } from '../adviserChanges';
import type { EstatePlanningAdviserAdjustments, EstatePlanningResults } from '../types';
import { EstateResultsSummary } from './EstateResultsSummary';

interface Step4Props {
  results: EstatePlanningResults;
  adjustments?: EstatePlanningAdviserAdjustments;
  initialNotes?: string;
  onPublish: (adviserNotes: string) => void;
  onBack: () => void;
  isPublishing?: boolean;
}

export function Step4Finalise({
  results,
  adjustments,
  initialNotes = '',
  onPublish,
  onBack,
  isPublishing = false,
}: Step4Props) {
  const [notes, setNotes] = useState(initialNotes);
  const overrides = describeOverrides(adjustments);

  return (
    <div className="space-y-6">
      <EstateResultsSummary
        results={results}
        title="Final Analysis"
        description={
          overrides.length > 0
            ? 'Recalculated with the adviser overrides below'
            : 'The system calculation, carried forward without overrides'
        }
      />

      <AdviserReview changes={overrides} reason={adjustments?.reason} />

      <div className="space-y-2">
        <Label htmlFor="estate-adviser-notes">Adviser notes</Label>
        <Textarea
          id="estate-adviser-notes"
          rows={4}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Context, caveats or follow-up actions for the client (optional)"
          aria-describedby="estate-adviser-notes-readers"
        />
        <p id="estate-adviser-notes-readers" className="text-xs text-muted-foreground">
          The client reads these notes with the published analysis.
        </p>
      </div>

      <FNAStepNavigation
        step={4}
        onBack={onBack}
        onNext={() => onPublish(notes.trim())}
        isBusy={isPublishing}
      />
    </div>
  );
}
