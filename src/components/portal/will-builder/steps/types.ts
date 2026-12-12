import type { QuestionnaireReading } from '../../../../shared/wills/questionnaire/reading';
import type { WillWorking } from '../../../../shared/wills/questionnaire/working';

/** What every step of the questionnaire is given. */
export interface StepProps {
  working: WillWorking;
  reading: QuestionnaireReading;
  update: (change: (working: WillWorking) => WillWorking) => void;
  /**
   * What to say under a question that is still open. Nothing until the
   * person has tried to go on, so a fresh step is not covered in red.
   */
  messageFor: (field: string) => string | undefined;
}
