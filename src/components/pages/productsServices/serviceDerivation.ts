/**
 * A holding's status colour, and the changes a client can ask for on it.
 *
 * Split out of `ProductsServicesDashboardPage.tsx` (1,482 lines), which carried
 * the service catalogue, the per-service change options and every derivation
 * alongside a 950-line page.
 */
import type { ProductHolding } from '../portfolio/api';
import { CHANGE_OPTIONS_BY_SERVICE, type ChangeOption } from './changeOptions';
import { type ServiceModule } from './serviceModules';

/** The portal pill tone for a policy's status (design: `Policies`). */
export function holdingStatusTone(status: string): 'ok' | 'bad' | 'plain' | 'warn' | 'info' {
  const lower = status.toLowerCase();
  if (lower === 'active') return 'ok';
  if (lower === 'lapsed' || lower === 'cancelled') return 'bad';
  if (lower === 'archived') return 'plain';
  if (lower.includes('review') || lower.includes('progress')) return 'warn';
  return 'info';
}

export function holdingStatusClass(status: string): string {
  const lower = status.toLowerCase();
  if (lower === 'active') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (lower === 'lapsed' || lower === 'cancelled') return 'bg-red-50 text-red-700 border-red-200';
  if (lower === 'archived') return 'bg-gray-50 text-gray-600 border-gray-200';
  if (lower.includes('review') || lower.includes('progress'))
    return 'bg-amber-50 text-amber-700 border-amber-200';
  return 'bg-blue-50 text-blue-700 border-blue-200';
}

export function getChangeOptionsForHolding(
  service: ServiceModule,
  holding: ProductHolding | null,
): ChangeOption[] {
  const defaults = CHANGE_OPTIONS_BY_SERVICE[service.id] ?? [];
  if (!holding) return defaults;

  const productText = `${holding.provider} ${holding.product}`.toLowerCase();

  if (service.id === 'medical-aid' && productText.includes('gap')) {
    return [
      {
        id: 'bank_account_change',
        label: 'Bank account change',
        description: 'Change the bank account used for this gap cover premium.',
      },
      {
        id: 'benefit_review',
        label: 'Benefit review',
        description: 'Request a review of the benefit structure on this gap cover plan.',
      },
      {
        id: 'membership_update',
        label: 'Membership detail change',
        description: 'Update the member details linked to this gap cover policy.',
      },
    ];
  }

  if (service.id === 'investment-management' && productText.includes('offshore')) {
    return [
      {
        id: 'contribution_change',
        label: 'Contribution change',
        description: 'Adjust the ongoing contribution into this offshore investment.',
      },
      {
        id: 'switch_instruction',
        label: 'Switch instruction',
        description: 'Request guidance on switching or rebalancing this offshore investment.',
      },
      {
        id: 'withdrawal_request',
        label: 'Withdrawal request',
        description: 'Ask for help with a withdrawal or access request on this investment.',
      },
    ];
  }

  return defaults;
}
