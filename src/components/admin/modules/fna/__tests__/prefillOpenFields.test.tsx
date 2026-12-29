/**
 * What the client's record may fill in a new analysis.
 *
 * Each form starts with values of its own: R0 for an amount, "No", "Single".
 * Sent along as answers they made a conflict of every fact on record, so the
 * client's cover, debts, marriage and children stood under "The form already has
 * a different value" and were left out when the adviser pressed "Apply selected".
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor } from '@/test/utils';
import { DataRouter } from '@/test/DataRouter';
import { getFormFieldMappings } from '@/shared/form-prefill/form-field-registry';
import type { FormPrefillId } from '@/shared/form-prefill/types';
import type { FNAWizardProps } from '../types';

const { resolveFormPrefill, records } = vi.hoisted(() => ({
  resolveFormPrefill: vi.fn(),
  records: vi.fn(),
}));
vi.mock('@/services/form-prefill-api', () => ({ resolveFormPrefill, logPrefillAudit: vi.fn() }));
vi.mock('@/components/admin/modules/client-keys', async (original) => ({
  ...(await original<object>()),
  clientKeysApi: { recalculateClientKeys: vi.fn() },
}));
vi.mock('@/components/admin/modules/investment-ina/api', () => ({
  InvestmentINAApiService: { autoPopulateInputs: records },
}));
vi.mock('@/components/admin/modules/estate-planning-fna/api', () => ({
  EstatePlanningAPI: { autoPopulateInputs: records },
}));

import { EstatePlanningFNAWizard } from '../../estate-planning-fna/components/EstatePlanningFNAWizard';
import { InvestmentINAWizard } from '../../investment-ina/components/InvestmentINAWizard';
import { MedicalFNAWizard } from '../../medical-fna/components/MedicalFNAWizard';
import { RetirementFNAWizard } from '../../retirement-fna/components/RetirementFNAWizard';
import { RiskPlanningFNAWizard } from '../../risk-planning-fna/components/RiskPlanningFNAWizard';
import { TaxPlanningFNAWizard } from '../../tax-planning-fna/components/TaxPlanningFNAWizard';

const WIZARDS: Record<FormPrefillId, React.ComponentType<FNAWizardProps>> = {
  'risk-fna-step1': RiskPlanningFNAWizard,
  'medical-fna-step1': MedicalFNAWizard,
  'retirement-fna-step1': RetirementFNAWizard,
  'tax-fna-step1': TaxPlanningFNAWizard,
  'estate-fna-step1': EstatePlanningFNAWizard,
  'investment-ina-step1': InvestmentINAWizard,
};

const valueAt = (values: unknown, path: string) =>
  path
    .split('.')
    .reduce((value, key) => (value as Record<string, unknown>)?.[key] as unknown, values);

/** The fields of the form that the last request called answered, with their values. */
function sentAsAnswered(formId: FormPrefillId) {
  const { currentFormValues } = resolveFormPrefill.mock.lastCall![0];
  return Object.fromEntries(
    getFormFieldMappings(formId)
      .map(({ formField }) => [formField, valueAt(currentFormValues, formField)] as const)
      .filter(([, value]) => value !== undefined && value !== ''),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  records.mockResolvedValue({});
  resolveFormPrefill.mockResolvedValue({ matches: [], unmatchedFormFields: [] });
});

it.each(Object.keys(WIZARDS) as FormPrefillId[])(
  'leaves every field of a new analysis open for the record: %s',
  async (formId) => {
    const Wizard = WIZARDS[formId];
    renderWithQueryClient(<Wizard open onClose={vi.fn()} clientId="c1" clientName="Jo Example" />, {
      wrapper: DataRouter,
    });

    await waitFor(() => expect(resolveFormPrefill).toHaveBeenCalledOnce());
    expect(resolveFormPrefill.mock.lastCall![0].formId).toBe(formId);
    expect(sentAsAnswered(formId)).toEqual({});
  },
);

// Both forms draw only the field that is typed in, so what the page itself last
// knew was out of date: a number typed just before the record was asked again
// was not sent, and the one on record stood ready to replace it.
it.each([
  ['medical-fna-step1', 'childrenCount', 3, 0],
  ['risk-fna-step1', 'totalOutstandingDebts', '250000', '0'],
] as const)(
  'counts what was typed since, and a correction back to nothing, as answers: %s',
  async (formId, field, typed, nothing) => {
    const Wizard = WIZARDS[formId];
    renderWithQueryClient(<Wizard open onClose={vi.fn()} clientId="c1" clientName="Jo Example" />, {
      wrapper: DataRouter,
    });
    await waitFor(() => expect(resolveFormPrefill).toHaveBeenCalledOnce());
    const answer = async (value: number | string) => {
      fireEvent.change(document.querySelector(`input[name="${field}"]`)!, {
        target: { value: String(value) },
      });
      resolveFormPrefill.mockClear();
      fireEvent.click(await screen.findByRole('button', { name: 'Load from policies' }));
      await waitFor(() => expect(resolveFormPrefill).toHaveBeenCalledOnce());
      return sentAsAnswered(formId);
    };
    expect(await answer(typed)).toEqual({ [field]: typed });
    expect(await answer(nothing)).toEqual({ [field]: nothing });
  },
);
