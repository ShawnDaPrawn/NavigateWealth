import type { CompliancePages } from '../pages';
import type { Person } from '../subjects';

export interface StartReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pages: CompliancePages;
  /** Skip choosing a person: the report is for this one. */
  preset?: Person;
}

/** Placeholder until the screen is built. */
export function StartReportDialog(_props: StartReportDialogProps) {
  return null;
}
