/**
 * Opens the correct admin FNA wizard at Step 2 after accepting a client intake.
 *
 * The wizard comes from the FNA registry, like every other place that opens
 * one, so the hand-off treats all six domains identically.
 *
 * Accepting an intake made a draft FNA from the client's answers
 * (`linkedFnaId`). Publishing from the wizard creates the published FNA, so the
 * draft has served its purpose: it is removed before the adviser lands on the
 * FNA list, which would otherwise show the leftover draft beside the published
 * FNA.
 */

import { FNA_POLICY_CATEGORY, AcceptedIntakeWizard, type IntakeHandoffState } from '../../fna';
import { getFNAConfig } from '../../../profile-sections/fna-config';

export type { IntakeHandoffState };

interface IntakeWizardHandoffProps {
  handoff: IntakeHandoffState | null;
  onClose: () => void;
  /** Called with the published FNA's id, so the caller can land on it. */
  onFNAComplete?: (fnaId: string, handoff: IntakeHandoffState) => void;
}

export function IntakeWizardHandoff({ handoff, onClose, onFNAComplete }: IntakeWizardHandoffProps) {
  if (!handoff) return null;

  const config = getFNAConfig(FNA_POLICY_CATEGORY[handoff.domain]);
  if (!config) return null;
  return (
    <AcceptedIntakeWizard
      key={handoff.linkedFnaId}
      config={config}
      handoff={handoff}
      onClose={onClose}
      onFNAComplete={onFNAComplete}
    />
  );
}
