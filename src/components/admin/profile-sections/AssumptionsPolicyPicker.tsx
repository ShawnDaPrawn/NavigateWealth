/**
 * "Assumptions" on a category with several policies: which one to project.
 * Each is named by its provider, policy number and product, because a client
 * often has more than one policy with the same provider.
 */
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog';
import { isPolicyNumberField } from './policyFields';
import { policyTableTitle } from './policyTableTitles';
import type { PolicyRecord, SchemaField } from './PolicyTable';

export function AssumptionsPolicyPicker({
  open,
  onOpenChange,
  policies,
  structureOf,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  policies: PolicyRecord[];
  structureOf: (policy: PolicyRecord) => SchemaField[];
  onPick: (policy: PolicyRecord) => void;
}) {
  const detailOf = (policy: PolicyRecord) => {
    const numberField = structureOf(policy).find(isPolicyNumberField);
    return [numberField && policy.data?.[numberField.id], policyTableTitle(policy.categoryId)]
      .filter(Boolean)
      .join(' · ');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assumptions</DialogTitle>
          <DialogDescription>
            Choose the policy whose maturity value you want to project.
          </DialogDescription>
        </DialogHeader>
        <ul className="divide-y divide-gray-100 rounded-lg border">
          {policies.map((policy, i) => (
            <li key={policy.id}>
              <button
                type="button"
                className="w-full px-3 py-2.5 text-left text-sm hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
                onClick={() => onPick(policy)}
              >
                <span className="font-medium text-nw-ink">
                  {String(policy.providerName ?? `Policy ${i + 1}`)}
                </span>
                <span className="ml-2 text-xs text-nw-text-3">{detailOf(policy)}</span>
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
