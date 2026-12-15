/**
 * "Preview on a policy" (design PM-Structure): the structure as it is being
 * edited, shown in the real policy layout of a client's page with made-up
 * values, before anything is saved. The policy's buttons are switched off.
 */
import { useMemo } from 'react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/dialog';
import { renderPolicyTables } from '../../../profile-sections/policyTables';
import { useFundLookup } from '../../../profile-sections/useFundLookup';
import { previewPageId, previewPolicy } from '../structurePreview';
import type { ProductCategoryId, ProductField } from '../types';

interface StructurePreviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  id: ProductCategoryId;
  name: string;
  fields: ProductField[];
  /** A provider that offers the product, for the policy's heading strip. */
  providerName: string;
}

const noop = () => {};

function PreviewBody({
  id,
  fields,
  providerName,
}: Omit<StructurePreviewDialogProps, 'open' | 'onOpenChange' | 'name'>) {
  const { active } = useFundLookup();
  const funds = useMemo(
    () =>
      [...active]
        .sort((a, b) => Number(b.annualCost !== null) - Number(a.annualCost !== null))
        .map((fund) => ({ id: fund.id, name: fund.name })),
    [active],
  );
  // The schedule reads fields as plain records.
  const structure = fields.map((field) => ({ ...field }));
  const policy = previewPolicy({
    id,
    fields,
    providerName,
    funds,
    asAt: new Date().toISOString().slice(0, 10),
  });

  return (
    // A disabled fieldset switches off every button of the policy and keeps it readable.
    <fieldset disabled className="m-0 min-w-0 border-0 p-0">
      {renderPolicyTables({
        categoryId: previewPageId(id),
        clientId: '',
        policies: [policy],
        tableStructure: structure,
        subCategorySchemas: { [id]: structure },
        linkedGoalsMap: {},
        handleEditPolicy: noop,
        handleReinstatePolicy: noop,
        setArchivingPolicy: noop,
        setDeletingPolicy: noop,
      })}
    </fieldset>
  );
}

export function StructurePreviewDialog({
  open,
  onOpenChange,
  name,
  ...body
}: StructurePreviewDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-[min(1100px,calc(100vw-2rem))] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{name} on a policy</DialogTitle>
          <DialogDescription>
            How a client’s {name.toLowerCase()} policy reads with these fields, including changes
            not saved yet. The values are made up.
          </DialogDescription>
        </DialogHeader>
        {body.fields.length === 0 ? (
          <p className="ds-meta py-6 text-center">Add a field to see the policy.</p>
        ) : (
          <PreviewBody {...body} />
        )}
      </DialogContent>
    </Dialog>
  );
}
