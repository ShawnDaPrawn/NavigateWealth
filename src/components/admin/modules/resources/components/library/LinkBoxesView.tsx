/**
 * Linking an uploaded PDF's boxes to the client record, on a page of its own
 * (?link=<id>): which detail of a client's record fills each box. A box not
 * linked prints blank, to be written in. Once saved, the form's page counts
 * the boxes linked and fills them. Leaving with links not saved, however the
 * page is left (its links, the browser's Back, another tab, a reload), asks
 * first, through the app's unsaved-changes guard.
 *
 * The page is a long form (a provider's application can have fifty boxes), so
 * it is a page and not a dialog (GUIDELINES §8.5). Resources › Tools › Form
 * Mapping Studio links the same boxes.
 */
import { useMemo, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { DsButton, ErrorState } from '../../../../layout/page';
import {
  UnsavedChangesDialog,
  useUnsavedChangesGuard,
} from '../../../../../shared/unsaved-changes';
import {
  autoMapTemplateFields,
  TEMPLATE_MAPPING_OPTIONS,
} from '../../../../../../shared/form-prefill/template-field-mapping';
import type {
  FormTemplateField,
  FormTemplateRecord,
} from '../../../../../../shared/form-prefill/types';
import type { FormDefinition } from '../../types';
import { BackLink } from '../BackLink';
import { BreadcrumbTrail } from '../BreadcrumbTrail';

/** A native select: it opens the phone's own picker and needs no portal. */
const SELECT_CLASS =
  'h-11 w-full min-w-0 rounded-md border border-nw-line bg-white px-2.5 text-sm text-nw-ink hover:border-nw-muted focus:border-nw-ink focus:outline-none focus:ring-2 focus:ring-nw-violet sm:h-9';

const KNOWN = new Set(TEMPLATE_MAPPING_OPTIONS.map((option) => option.canonicalKey));

const boxes = (count: number) => `${count} ${count === 1 ? 'box' : 'boxes'}`;
const linkedOf = (fields: FormTemplateField[]) => fields.filter((field) => field.canonicalKey);

interface LinkBoxesViewProps {
  /** The uploaded form, once the list has it. */
  form: FormDefinition | undefined;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  canEdit: boolean;
  rootLabel: string;
  save: (id: string, fields: FormTemplateField[]) => Promise<FormTemplateRecord>;
  /** To the form's own page. */
  onBack: () => void;
  /** To the forms page. */
  onHome: () => void;
}

export function LinkBoxesView({
  form,
  loading,
  error,
  onRetry,
  canEdit,
  rootLabel,
  save,
  onBack,
  onHome,
}: LinkBoxesViewProps) {
  if (form?.upload && canEdit) {
    return (
      <LinkBoxesEditor
        form={form}
        template={form.upload as FormTemplateRecord}
        rootLabel={rootLabel}
        save={save}
        onBack={onBack}
        onHome={onHome}
      />
    );
  }
  if (!form && loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-sm text-nw-text-2">
        <Loader2 className="h-5 w-5 animate-spin text-nw-violet" aria-hidden="true" />
        Opening the form
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <BreadcrumbTrail
        trail={[{ label: rootLabel, onClick: onHome }, { label: 'Link the boxes' }]}
      />
      <BackLink label="Back to forms" onClick={onHome} />
      {form ? (
        <ErrorState
          title="You cannot link this form’s boxes"
          description="Linking the boxes needs permission to edit forms."
        />
      ) : error ? (
        <ErrorState title="Unable to open the form" onRetry={onRetry} details={error} />
      ) : (
        <ErrorState
          title="Form not found"
          description="It may have been deleted, or the link is out of date."
        />
      )}
    </div>
  );
}

function LinkBoxesEditor({
  form,
  template,
  rootLabel,
  save,
  onBack,
  onHome,
}: {
  form: FormDefinition;
  template: FormTemplateRecord;
  rootLabel: string;
  save: LinkBoxesViewProps['save'];
  onBack: () => void;
  onHome: () => void;
}) {
  const [fields, setFields] = useState(template.fields);
  const [saving, setSaving] = useState(false);

  const changed = fields.some(
    (field, index) => (field.canonicalKey ?? '') !== (template.fields[index]?.canonicalKey ?? ''),
  );
  const linked = linkedOf(fields).length;

  // The boxes by the page of the PDF they are on, in the PDF's order.
  const pages = useMemo(() => {
    const byPage = new Map<number, FormTemplateField[]>();
    for (const field of fields) {
      const page = field.page ?? 0;
      byPage.set(page, [...(byPage.get(page) ?? []), field]);
    }
    return [...byPage.entries()].sort(([a], [b]) => a - b);
  }, [fields]);
  const paged = pages.length > 1 || (pages[0]?.[0] ?? 0) > 0;

  const choose = (id: string, canonicalKey: string) =>
    setFields((current) =>
      current.map((field) =>
        field.id === id ? { ...field, canonicalKey: canonicalKey || undefined } : field,
      ),
    );

  const linkMatches = () => {
    const { fields: matched, assignedCount } = autoMapTemplateFields(fields, {
      onlyUnmapped: true,
    });
    if (assignedCount === 0) {
      toast.info('No other box matches a detail on the client record');
      return;
    }
    setFields(matched);
    toast.success(`Linked ${boxes(assignedCount)}`, {
      description: 'Check each one, then save.',
    });
  };

  /** Saves the links; says whether they were saved. */
  const persist = async () => {
    setSaving(true);
    try {
      const updated = await save(template.id, fields);
      toast.success('Boxes linked', {
        description: `${linkedOf(updated.fields).length} of ${boxes(updated.fields.length)} are linked to the client record.`,
      });
      return true;
    } catch (error) {
      toast.error('The links could not be saved', {
        description: error instanceof Error ? error.message : undefined,
      });
      return false;
    } finally {
      setSaving(false);
    }
  };

  // Every way of leaving changes the address, so the router asks first.
  const guard = useUnsavedChangesGuard({
    isDirty: changed,
    onSave: persist,
    onDiscard: () => setFields(template.fields),
    message: 'The links chosen on this page are not saved. Save them before leaving?',
  });

  const submit = async () => {
    if (!(await persist())) return;
    guard.markResolved();
    onBack();
  };

  return (
    <div className="flex flex-col gap-5">
      <BreadcrumbTrail
        trail={[
          { label: rootLabel, onClick: onHome },
          { label: form.name, onClick: onBack },
          { label: 'Link the boxes' },
        ]}
      />
      <BackLink label={`Back to ${form.name}`} onClick={onBack} />

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 grow basis-[18rem]">
          <h1 className="break-words text-2xl font-semibold text-nw-ink">Link the boxes</h1>
          <p className="mt-1 text-[13px] text-nw-text-3">
            {form.name} · {linked} of {boxes(fields.length)} linked to the client record
          </p>
          {fields.length > 0 && (
            <p className="mt-1 text-sm text-nw-text-2">
              Choose the detail of a client’s record that fills each box. A box not linked prints
              blank, to be written in.
            </p>
          )}
        </div>
        {fields.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <DsButton className="max-sm:min-h-[44px]" onClick={linkMatches} disabled={saving}>
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Link what matches
            </DsButton>
            <DsButton
              variant="primary"
              className="max-sm:min-h-[44px]"
              disabled={!changed || saving}
              title={changed ? undefined : 'Nothing has changed'}
              onClick={() => void submit()}
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {saving ? 'Saving' : 'Save'}
            </DsButton>
          </div>
        )}
      </header>

      {fields.length === 0 ? (
        <section className="ds-card ds-card-b text-sm text-nw-text-2">
          This PDF has no boxes to fill: it prints as it is.
        </section>
      ) : (
        pages.map(([page, onPage]) => (
          <section key={page} className="ds-card" aria-label={paged ? `Page ${page}` : 'Boxes'}>
            {paged && (
              <div className="ds-toolbar justify-between">
                <h2 className="text-sm font-semibold text-nw-ink">
                  {page > 0 ? `Page ${page}` : 'Page not known'}
                </h2>
                <span className="ds-meta">
                  {linkedOf(onPage).length} of {boxes(onPage.length)} linked
                </span>
              </div>
            )}
            <ul className="divide-y divide-nw-line-2 px-4">
              {onPage.map((field) => (
                <li
                  key={field.id}
                  className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:gap-4"
                >
                  <label
                    htmlFor={`box-${field.id}`}
                    className="min-w-0 break-words text-sm text-nw-ink sm:flex-1"
                  >
                    {field.label || field.name}
                    {field.type === 'checkbox' && (
                      <span className="text-nw-text-3"> · tick box</span>
                    )}
                  </label>
                  <select
                    id={`box-${field.id}`}
                    value={field.canonicalKey ?? ''}
                    disabled={saving}
                    onChange={(event) => choose(field.id, event.target.value)}
                    className={`${SELECT_CLASS} sm:w-80 sm:shrink-0`}
                  >
                    <option value="">Not linked</option>
                    {field.canonicalKey && !KNOWN.has(field.canonicalKey) && (
                      <option value={field.canonicalKey}>{field.canonicalKey}</option>
                    )}
                    {TEMPLATE_MAPPING_OPTIONS.map((option) => (
                      <option key={option.canonicalKey} value={option.canonicalKey}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      <UnsavedChangesDialog {...guard.dialogProps} />
    </div>
  );
}
