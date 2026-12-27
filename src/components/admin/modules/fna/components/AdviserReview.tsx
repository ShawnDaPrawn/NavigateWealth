/**
 * What the adviser changed in an analysis and why: on the last step of the
 * investment and estate wizards, and beside the saved result, so that the
 * reason the wizard asks for can be read again. Not on paper: the exported PDF
 * of a result may go to the client.
 */
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../../ui/card';

interface AdviserReviewProps {
  /** One line per changed assumption. */
  changes: string[];
  reason?: string;
  /** Beside a saved result: the adviser's notes, and who reads them. */
  notes?: string;
  notesLabel?: string;
}

export function AdviserReview({
  changes,
  reason,
  notes,
  notesLabel = 'Notes',
}: AdviserReviewProps) {
  return (
    <Card className="print:hidden">
      <CardHeader>
        <CardTitle>Adviser Adjustments</CardTitle>
        <CardDescription>Recorded with the published analysis</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {changes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No overrides were applied.</p>
        ) : (
          <>
            <ul className="list-disc list-inside space-y-1">
              {changes.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <p className="text-sm">
              <span className="font-medium">Reason:</span> {reason}
            </p>
          </>
        )}
        {notes?.trim() && (
          <p className="text-sm whitespace-pre-wrap">
            <span className="font-medium">{notesLabel}:</span> {notes}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
