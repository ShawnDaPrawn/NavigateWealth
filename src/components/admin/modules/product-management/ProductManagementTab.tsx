import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { ChevronLeft } from 'lucide-react';
import type { ProductCategoryId } from './types';
import { useProductSchema } from './hooks/useProductSchema';
import { useProviders } from './hooks/useProviders';
import { SchemaEditor } from './components/SchemaEditor';
import { newField } from './structureFields';
import { StructurePreviewDialog } from './components/StructurePreviewDialog';
import { ProductStructureList } from './components/ProductStructureList';
import { openStructureId, structureName } from './productStructures';
import { DsButton, ErrorState, PageHeader, useBreadcrumbTrail } from '../../layout/page';
import { UnsavedChangesDialog, useUnsavedChangesGuard } from '../../../shared/unsaved-changes';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One structure, full width, with "‹ Products" back to the list (design PM-Structure). */
function StructurePage({ id, onBack }: { id: ProductCategoryId; onBack: () => void }) {
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const { currentFields, hasUnsavedChanges, saveSchema, updateFields, error, refetch } =
    useProductSchema(id);
  const { providers, error: providersError } = useProviders();
  const name = structureName(id);
  const offering = providers.filter((p) => p.categoryIds.includes(id));
  const providerCount = offering.length;
  useBreadcrumbTrail([{ label: 'Products', onClick: onBack }, { label: name }]);

  // Back, a tab or a link elsewhere asks first when the structure has unsaved edits.
  const guard = useUnsavedChangesGuard({
    isDirty: hasUnsavedChanges,
    onSave: saveSchema,
    onDiscard: () => {},
    message: `Save the ${name} structure before leaving?`,
  });

  const handleSave = async () => {
    const success = await saveSchema();
    if (success) {
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <UnsavedChangesDialog {...guard.dialogProps} />
      <button
        type="button"
        onClick={onBack}
        className="inline-flex w-fit items-center gap-1 rounded text-sm text-nw-text-2 hover:text-nw-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        Products
      </button>
      <PageHeader
        title={name}
        description={
          // Without the providers list the count is unknown, not zero.
          providersError
            ? plural(currentFields.length, 'field', 'fields')
            : `${plural(currentFields.length, 'field', 'fields')}, offered by ${
                providerCount ? plural(providerCount, 'provider', 'providers') : 'no providers yet'
              }`
        }
        actions={
          !error && (
            <>
              {saveSuccess && (
                <span className="ds-pill ok" role="status">
                  Saved
                </span>
              )}
              <DsButton onClick={() => setPreviewOpen(true)}>Preview on a policy</DsButton>
              <DsButton onClick={() => updateFields([...currentFields, newField()])}>
                Add field
              </DsButton>
              <DsButton variant="primary" onClick={handleSave} disabled={!hasUnsavedChanges}>
                Save structure
              </DsButton>
            </>
          )
        }
      />
      {error ? (
        <ErrorState
          title={`Unable to load the ${name} structure`}
          onRetry={() => void refetch()}
          details={error.message}
        />
      ) : (
        <>
          <SchemaEditor
            currentFields={currentFields}
            updateFields={updateFields}
            selectedCategoryId={id}
          />
          <StructurePreviewDialog
            open={previewOpen}
            onOpenChange={setPreviewOpen}
            id={id}
            name={name}
            fields={currentFields}
            providerName={offering[0]?.name ?? 'Provider'}
          />
        </>
      )}
    </div>
  );
}

/**
 * Products: the list of every product structure; a row opens that structure
 * on a page of its own, in the address (`?tab=products&structure=…`).
 */
export function ProductManagementTab() {
  const [searchParams, setSearchParams] = useSearchParams();
  const openId = openStructureId(searchParams);

  const setOpen = (id: ProductCategoryId | null) =>
    setSearchParams((current) => {
      const params = new URLSearchParams(current);
      if (id) params.set('structure', id);
      else params.delete('structure');
      return params;
    });

  if (openId) return <StructurePage key={openId} id={openId} onBack={() => setOpen(null)} />;
  return <ProductStructureList onOpen={setOpen} />;
}
