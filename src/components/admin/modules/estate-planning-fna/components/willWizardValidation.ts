/**
 * Validation for the admin will-drafting wizard: per-step gate checks and
 * the pre-submit sweep. Pure functions — split out of WillDraftingWizard.tsx.
 */
/**
 * Will Drafting Wizard
 * Multi-step wizard for drafting Last Will & Testament and Living Will for clients.
 * Admin tool that creates draft wills that can be finalized when original signed will is collected.
 *
 * Decomposed per Guidelines S4.1 — types, constants, UI primitives, and step renderers
 * are extracted into sibling files for discoverability and maintainability.
 *
 * UI/UX improvements v2:
 *  - Numbered horizontal stepper with connecting progress track
 *  - 2-column form grid for paired fields
 *  - Accent-bordered item cards with numbered badges
 *  - Richer empty states with guidance text
 *  - Better living-will treatment preference layout
 *  - Review step with sectioned summary cards
 *  - Step counter in footer
 */

// ── Extracted modules ──────────────────────────────────────────────
import {
  createDefaultLivingWillData,
  createDefaultWillData,
  type LivingWillData,
  type WillData,
  type WizardStep,
} from './WillDraftingTypes';
import { TREATMENT_LABELS } from './WillDraftingConstants';
import { getWizardSteps } from './willWizardSteps';

/** A step that cannot be left while something is missing. The others only advise. */
export const isRequiredStep = (step: WizardStep): boolean =>
  step === 'personal-details' || step === 'healthcare-agents' || step === 'life-sustaining';

/** The treatments nobody has chosen an answer for yet. */
function openTreatments(will: LivingWillData): string[] {
  const treatments = [
    'ventilator',
    'cpr',
    'artificialNutrition',
    'dialysis',
    'antibiotics',
  ] as const;
  return treatments
    .filter((key) => !will.lifeSustainingTreatment[key])
    .map((key) => `Choose what the client wants for: ${TREATMENT_LABELS[key]}`);
}

export function validateWizardStep(
  currentStep: WizardStep,
  isLivingWill: boolean,
  willData: WillData,
  livingWillData: LivingWillData,
): string[] {
  const errors: string[] = [];
  const pd = isLivingWill ? livingWillData.personalDetails : willData.personalDetails;

  switch (currentStep) {
    case 'personal-details':
      if (!pd.fullName.trim()) errors.push('Full name is required');
      if (!pd.idNumber.trim()) errors.push('ID number is required');
      if (!pd.dateOfBirth) errors.push('Date of birth is required');
      if (!pd.physicalAddress.trim()) errors.push('Physical address is required');
      break;

    case 'healthcare-agents':
      if (livingWillData.healthcareAgents.length === 0) {
        errors.push('At least one healthcare agent is required');
      } else {
        const hasPrimary = livingWillData.healthcareAgents.some((a) => a.isPrimary);
        if (!hasPrimary) errors.push('At least one agent must be designated as primary');
        livingWillData.healthcareAgents.forEach((agent, idx) => {
          if (!agent.name.trim()) errors.push(`Agent ${idx + 1}: Name is required`);
        });
      }
      break;

    case 'life-sustaining':
      errors.push(...openTreatments(livingWillData));
      break;

    case 'executors':
      if (willData.executors.length === 0) {
        errors.push('At least one executor is recommended');
      } else {
        willData.executors.forEach((exec, idx) => {
          if (!exec.name.trim()) errors.push(`Executor ${idx + 1}: Name is required`);
        });
      }
      break;

    case 'beneficiaries':
      if (willData.beneficiaries.length === 0) {
        errors.push('At least one beneficiary is recommended');
      } else {
        const total = willData.beneficiaries.reduce((s, b) => s + b.percentage, 0);
        if (total > 0 && total !== 100) {
          errors.push(`Beneficiary percentages total ${total}% — should equal 100%`);
        }
        willData.beneficiaries.forEach((b, idx) => {
          if (!b.name.trim()) errors.push(`Beneficiary ${idx + 1}: Name is required`);
        });
      }
      break;

    // pain-management, organ-donation, living-will-wishes, guardians, bequests, funeral-wishes:
    // These steps have no hard validation requirements
    default:
      break;
  }

  return errors;
}

export function validateWillForSubmit(
  isLivingWill: boolean,
  willData: WillData,
  livingWillData: LivingWillData,
): string[] {
  const errors: string[] = [];
  const pd = isLivingWill ? livingWillData.personalDetails : willData.personalDetails;

  // Personal details are always required
  if (!pd.fullName.trim()) errors.push('Full name is required');
  if (!pd.idNumber.trim()) errors.push('ID number is required');

  if (isLivingWill) {
    if (livingWillData.healthcareAgents.length === 0) {
      errors.push('At least one healthcare agent is required');
    } else {
      const hasPrimary = livingWillData.healthcareAgents.some((a) => a.isPrimary);
      if (!hasPrimary) errors.push('A primary healthcare agent must be designated');
      const unnamed = livingWillData.healthcareAgents.filter((a) => !a.name.trim());
      if (unnamed.length > 0) errors.push(`${unnamed.length} healthcare agent(s) have no name`);
    }
    errors.push(...openTreatments(livingWillData));
  }

  return errors;
}

/**
 * What stands between a draft and a final will. "Save & exit" keeps a draft at
 * any step, so every step is asked again here: what is `missing` has to be
 * filled in first, what is `advised` is for the adviser to look at.
 */
export function checkBeforeFinal(
  isLivingWill: boolean,
  stored: Partial<WillData & LivingWillData>,
) {
  const blank = createDefaultWillData();
  const personalDetails = { ...blank.personalDetails, ...stored.personalDetails };
  const will = { ...blank, ...stored, personalDetails };
  const livingWill = { ...createDefaultLivingWillData(), ...stored, personalDetails };
  const missing: string[] = [];
  const advised: string[] = [];
  for (const { id } of getWizardSteps(isLivingWill)) {
    const open = validateWizardStep(id, isLivingWill, will, livingWill);
    (isRequiredStep(id) ? missing : advised).push(...open);
  }
  return { missing, advised };
}
