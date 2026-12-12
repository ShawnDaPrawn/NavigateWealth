/**
 * The accepted-intake hand-off: what the intake queue passes to the wizard,
 * and the clean-up once the wizard has published.
 */

import type { FnaIntakeDomain } from '../../../../../services/fna-intake-api';
import type { FNAConfig } from '../types';
import {
  mergePrefillValues,
  normalizeIntakeToWizard,
} from '../../../../../shared/form-prefill/intake-field-mapping';
import { logger } from '../../../../../utils/logger';

export interface IntakeHandoffState {
  clientId: string;
  clientName?: string;
  domain: FnaIntakeDomain;
  /** The draft FNA the accept made from the client's answers. */
  linkedFnaId: string;
  initialStep: number;
  inputs: Record<string, unknown>;
}

/**
 * Only a draft from the intake factory carries the original client answers.
 * A normal draft (including an unpublished analysis) must never be consumed
 * as an intake. The draft preserves no adviser edits, so start at Step 1.
 */
export function resumeIntakeDraft(
  record: Record<string, unknown>,
  domain: FNAConfig['type'],
  fnaId: string,
  clientId: string,
  clientName?: string,
): IntakeHandoffState | null {
  if (
    !clientId ||
    record.clientId !== clientId ||
    !fnaId ||
    record.id !== fnaId ||
    record.status !== 'draft' ||
    record.intakeSource !== 'client' ||
    typeof record.intakeSessionId !== 'string' ||
    !record.intakeSessionId.trim() ||
    record.results != null ||
    record.calculations != null ||
    record.finalResults != null
  )
    return null;

  const raw = domain === 'risk' ? record.inputData : record.inputs;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Object.keys(raw).length)
    return null;
  const answers = raw as Record<string, unknown>;
  const inputs = mergePrefillValues(answers, normalizeIntakeToWizard(domain, answers));
  // Some older simplified forms supplied text instead of rows. The wizard
  // expects arrays here and cannot safely display those answers.
  if (
    domain === 'investment' &&
    (!Array.isArray(inputs.goals) ||
      (inputs.discretionaryInvestments != null && !Array.isArray(inputs.discretionaryInvestments)))
  )
    return null;
  if (domain === 'risk' && inputs.dependants != null && !Array.isArray(inputs.dependants))
    return null;
  return { domain, clientId, clientName, linkedFnaId: fnaId, initialStep: 1, inputs };
}

/**
 * Removes the intake's draft once the published FNA exists. Return false on
 * failure so the wizard can warn about a leftover draft without undoing publication.
 */
export async function removeIntakeDraft(
  config: FNAConfig,
  handoff: IntakeHandoffState,
  publishedFnaId: string,
): Promise<boolean> {
  const draftId = handoff.linkedFnaId;
  if (!draftId || draftId === publishedFnaId) return true;
  try {
    await config.deleteFNA(draftId, handoff.clientId);
    return true;
  } catch (error) {
    logger.warn('Could not remove the intake draft after publishing', {
      domain: handoff.domain,
      draftId,
      error,
    });
    return false;
  }
}
