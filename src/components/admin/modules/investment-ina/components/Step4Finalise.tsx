/**
 * Investment INA — Step 4: Finalise & Publish
 */

import { useState } from 'react';
import { Label } from '../../../../ui/label';
import { Textarea } from '../../../../ui/textarea';
import { AdviserReview, FNAStepNavigation } from '../../fna';
import { describeOverrides } from '../adviserChanges';
import type { InvestmentINAAdviserAdjustments, InvestmentINAResults } from '../types';
import { INAResultsSummary } from './INAResultsSummary';

interface Step4Props {
  results: InvestmentINAResults;
  adjustments?: InvestmentINAAdviserAdjustments;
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
      <INAResultsSummary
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
        <Label htmlFor="ina-adviser-notes">Adviser notes</Label>
        <Textarea
          id="ina-adviser-notes"
          rows={4}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Context for the client record (optional)"
          aria-describedby="ina-adviser-notes-readers"
        />
        <p id="ina-adviser-notes-readers" className="text-xs text-muted-foreground">
          Kept with the analysis for the practice. The client does not see these notes.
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
