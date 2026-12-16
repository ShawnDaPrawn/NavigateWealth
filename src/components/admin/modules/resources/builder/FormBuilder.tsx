import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { FileText, ListTree, Plus, SlidersHorizontal } from 'lucide-react';
import { FormCanvas } from './FormCanvas';
import { PropertiesPanel } from './PropertiesPanel';
import { FormBlock, BlockType } from './types';
import { useUndoRedo } from './hooks/useUndoRedo';
import { useAutosave } from './hooks/useAutosave';
import { useBlockOperations } from './hooks/useBlockOperations';
import { useBuilderShortcuts } from './hooks/useBuilderShortcuts';
import { usePageFit } from './hooks/usePageFit';
import { TooltipProvider } from '../../../../ui/tooltip';
import { cn } from '../../../../ui/utils';
import { toast } from 'sonner';
import type { LetterMeta } from '../templates/LetterheadPdfLayout';
import { BuilderTopBar, type BuilderView } from './shell/BuilderTopBar';
import { SendFormButton } from './shell/SendFormDialog';
import { BuilderRail, type RailTab } from './shell/BuilderRail';
import { FillView } from './shell/FillView';
import { PrintView } from './shell/PrintView';
import { FormSummary } from './shell/FormSummary';
import { formChecks } from './shell/formChecks';
import { ShortcutsDialog } from './shell/ShortcutsDialog';
import { blockName, sectionContext } from './shell/blockCatalogue';

// Phase 1/Phase 2 imports
import { TemplateGallery } from './components/TemplateGallery';
import { type StarterTemplate } from './constants';
import {
  generateId,
  saveToApi,
  getLetterStarterBlocks,
  type FormResourceData,
  type SavePayload,
} from './formBuilderModel';
import { AutosaveIndicator } from './AutosaveIndicator';

// ============================================================================
// FormBuilder component
// ============================================================================

interface FormBuilderProps {
  onBack: () => void;
  onSave?: (resource?: Record<string, unknown>) => void;
  initialData?: Record<string, unknown>; // For editing existing forms later
  /** When set, opens the builder in letter mode with starter content */
  mode?: 'form' | 'letter';
}

export const FormBuilder = ({ onBack, onSave, initialData, mode = 'form' }: FormBuilderProps) => {
  const resource = initialData as FormResourceData | undefined;
  // Determine if this is letter mode (from prop or from loaded category)
  const isLetterMode = mode === 'letter' || resource?.category === 'Letters';

  // -- Phase 1: Template Gallery for new resources --
  const [showTemplateGallery, setShowTemplateGallery] = useState(
    !initialData && mode !== 'letter', // Show gallery for new forms, not edits or letters
  );
  const [templateBlocks, setTemplateBlocks] = useState<FormBlock[] | null>(null);
  const [templateCategory, setTemplateCategory] = useState<string | null>(null);
  const [templateTitle, setTemplateTitle] = useState<string | null>(null);

  const handleSelectTemplate = useCallback((template: StarterTemplate) => {
    // Deep-clone blocks to avoid sharing references
    const clonedBlocks =
      template.blocks.length > 0
        ? JSON.parse(JSON.stringify(template.blocks)).map((b: FormBlock) => ({
            ...b,
            id: generateId(), // Fresh IDs to avoid collisions
          }))
        : [];
    setTemplateBlocks(clonedBlocks);
    setTemplateCategory(template.category);
    setTemplateTitle(
      template.id === 'blank' || template.id === 'blank_letter' ? null : template.name,
    );
    setShowTemplateGallery(false);
  }, []);

  // Show Template Gallery overlay for new forms
  if (showTemplateGallery) {
    return (
      <TemplateGallery mode={mode} onSelectTemplate={handleSelectTemplate} onCancel={onBack} />
    );
  }

  // Resolve initial blocks: template selection > initialData > defaults
  const resolvedInitialBlocks =
    templateBlocks ??
    resource?.blocks ??
    (isLetterMode && !initialData ? getLetterStarterBlocks() : []);
  const resolvedCategory =
    templateCategory ?? resource?.category ?? (isLetterMode ? 'Letters' : 'Forms');
  const resolvedTitle =
    templateTitle ?? resource?.name ?? (isLetterMode ? 'Company Letter' : 'Client Consent Form');

  return (
    <FormBuilderWorkspace
      onBack={onBack}
      onSave={onSave}
      initialData={initialData}
      mode={mode}
      resolvedInitialBlocks={resolvedInitialBlocks}
      resolvedCategory={resolvedCategory}
      resolvedTitle={resolvedTitle}
      isLetterMode={isLetterMode}
    />
  );
};

// ============================================================================
// FormBuilderWorkspace — the actual builder UI (extracted for template flow)
// ============================================================================

interface FormBuilderWorkspaceProps extends FormBuilderProps {
  resolvedInitialBlocks: FormBlock[];
  resolvedCategory: string;
  resolvedTitle: string;
  isLetterMode: boolean;
}

const FormBuilderWorkspace = ({
  onBack,
  initialData,
  resolvedInitialBlocks,
  resolvedCategory,
  resolvedTitle,
  isLetterMode,
}: FormBuilderWorkspaceProps) => {
  const resource = initialData as FormResourceData | undefined;

  // -- UNDO/REDO HISTORY --
  const {
    state: blocks,
    set: setBlocks,
    setWithMerge: setBlocksMerged,
    undo,
    redo,
    reset: resetBlocks,
    canUndo,
    canRedo,
    historySize,
    futureSize,
  } = useUndoRedo<FormBlock[]>(resolvedInitialBlocks, 50);

  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState(resolvedTitle);
  const [formCategory, setFormCategory] = useState(resolvedCategory);
  const [manualSaving, setManualSaving] = useState(false);

  // -- Design, Fill (the form as a client fills it in) or Print (as it prints, with those answers) --
  const [view, setView] = useState<BuilderView>('design');
  const [previewResponses, setPreviewResponses] = useState<Record<string, unknown>>({});
  const [railTab, setRailTab] = useState<RailTab>('add');
  /** Below the desktop layout, one panel shows at a time. */
  const [phoneView, setPhoneView] = useState<'page' | 'rail' | 'edit'>('page');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  // -- Letter metadata state (only relevant for letter-category resources) --
  const [letterMeta, setLetterMeta] = useState<LetterMeta>(
    resource?.letterMeta ||
      (isLetterMode && !initialData
        ? {
            closing: 'Yours faithfully',
            recipients: [{ name: '', title: '', company: '', address: '' }],
            signatories: [{ name: '', title: '' }],
          }
        : {}),
  );

  // Resource ID — stateful so a new resource transitions to update mode after first save.
  // This prevents duplicate creation on subsequent saves and enables autosave.
  const [resourceId, setResourceId] = useState<string | undefined>(resource?.id);
  const isNewResource = !resourceId;

  // If initialData changes (e.g. fresh edit), reset history
  React.useEffect(() => {
    if (resource) {
      resetBlocks(resource.blocks || []);
      setFormTitle(resource.name || 'Client Consent Form');
      setFormCategory(resource.category || 'Forms');
      setLetterMeta(resource.letterMeta || {});
      setResourceId(resource.id);
    }
  }, [initialData, resource, resetBlocks]);

  // -- Memoised payload to track in autosave --
  const currentPayload: SavePayload = useMemo(
    () => ({
      title: formTitle,
      description: resource?.description || 'Created with Form Builder',
      category: formCategory,
      blocks: blocks,
      clientTypes: resource?.clientTypes || ['Universal'],
      version: resource?.version || '1.0',
      letterMeta: formCategory === 'Letters' ? letterMeta : undefined,
    }),
    [
      formTitle,
      formCategory,
      blocks,
      letterMeta,
      resource?.description,
      resource?.clientTypes,
      resource?.version,
    ],
  );

  // -- AUTOSAVE (only for existing resources) --
  const autosaveOnSave = useCallback(
    async (payload: SavePayload) => {
      await saveToApi(payload, resourceId);
    },
    [resourceId],
  );

  const {
    status: autosaveStatus,
    isDirty,
    lastSavedAt,
    saveNow: _autosaveSaveNow,
    markSaved,
  } = useAutosave<SavePayload>({
    data: currentPayload,
    onSave: autosaveOnSave,
    debounceMs: 5000, // 5 seconds of inactivity
    enabled: !isNewResource, // Only autosave existing resources
    isNew: isNewResource,
  });

  // Mark initial state as saved baseline when editing existing resource
  React.useEffect(() => {
    if (!isNewResource) {
      markSaved();
    }
  }, [isNewResource, markSaved]);

  // -- BLOCK OPERATIONS --
  const {
    handleAddBlock,
    handleUpdateBlock,
    handleDeleteBlock,
    handleMoveBlock,
    handleDuplicateBlock,
    handleReorderBlocks,
    handleMoveBlockToContainer,
    handleAddBlockToContainer,
    handleAddToolboxBlock,
    handleUpdateRule,
  } = useBlockOperations({ setBlocks, setBlocksMerged, selectedBlockId, setSelectedBlockId });

  // -- MANUAL SAVE (with explicit toast feedback) --
  // Saves in place without exiting the builder. On first save of a new resource,
  // captures the returned ID so subsequent saves become PUT updates and autosave kicks in.
  const handleManualSave = useCallback(async (): Promise<string | undefined> => {
    setManualSaving(true);
    try {
      const data = (await saveToApi(currentPayload, resourceId)) as { resource?: { id?: string } };
      const isCreate = !resourceId;
      toast.success(
        `${isLetterMode ? 'Letter' : 'Form template'} ${isCreate ? 'created' : 'updated'} successfully`,
      );

      // If this was a new resource, capture the ID so future saves are updates
      if (isCreate && data?.resource?.id) {
        setResourceId(data.resource.id);
      }

      markSaved();
      return data?.resource?.id ?? resourceId;
    } catch (error: unknown) {
      console.error('[FormBuilder] Manual save error:', error);
      toast.error('Failed to save template', {
        description: error instanceof Error ? error.message : 'An unexpected error occurred',
      });
      return undefined;
    } finally {
      setManualSaving(false);
    }
  }, [currentPayload, resourceId, markSaved, isLetterMode]);

  // -- KEYBOARD SHORTCUTS --
  const clearSelection = useCallback(() => setSelectedBlockId(null), []);
  const showShortcuts = useCallback(() => setShortcutsOpen(true), []);
  useBuilderShortcuts({
    selectedBlockId,
    onSave: handleManualSave,
    undo,
    redo,
    onMove: handleMoveBlock,
    onDuplicate: handleDuplicateBlock,
    onDelete: handleDeleteBlock,
    onDeselect: clearSelection,
    onShowShortcuts: showShortcuts,
  });

  // -- The page column: A4 drawn to fit it --
  const [pageColumn, pageFit] = usePageFit<HTMLDivElement>();

  // -- Bring a block added or picked in the rail into view on the page --
  const revealNext = useRef(false);
  useEffect(() => {
    if (!revealNext.current || !selectedBlockId || phoneView !== 'page' || view !== 'design') {
      return;
    }
    revealNext.current = false;
    const frame = requestAnimationFrame(() => {
      document
        .querySelector(`[data-block-id="${CSS.escape(selectedBlockId)}"]`)
        ?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedBlockId, phoneView, view, blocks]);

  const addFromRail = useCallback(
    (type: BlockType) => {
      revealNext.current = true;
      handleAddBlock(type);
      setPhoneView('page');
    },
    [handleAddBlock],
  );
  const selectFromOutline = useCallback((id: string) => {
    revealNext.current = true;
    setSelectedBlockId(id);
    setPhoneView('page');
  }, []);

  // What to look at before the form goes out; the top bar counts them and
  // "This form" lists them.
  const checks = useMemo(() => formChecks(blocks), [blocks]);
  const checkedIds = useMemo(() => new Set(checks.map((c) => c.blockId)), [checks]);
  const showChecks = useCallback(() => {
    setView('design');
    setSelectedBlockId(null);
    setPhoneView('edit');
  }, []);
  const addAtEnd = useCallback(() => setSelectedBlockId(null), []);
  const setAnswer = useCallback(
    (key: string, value: unknown) => setPreviewResponses((prev) => ({ ...prev, [key]: value })),
    [],
  );
  const clearAnswers = useCallback(() => setPreviewResponses({}), []);
  // A form goes out as saved: save first when it is new or has changes.
  const prepareSend = useCallback(
    async () => (resourceId && !isDirty ? resourceId : handleManualSave()),
    [resourceId, isDirty, handleManualSave],
  );

  const selectedBlock = blocks.find((b) => b.id === selectedBlockId) || null;
  const selectedIndex = selectedBlock ? blocks.indexOf(selectedBlock) : -1;

  // -- Determine combined saving state --
  const isSaving = manualSaving || autosaveStatus === 'saving';
  const kind = isLetterMode ? 'Letter' : 'Form';

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-[calc(100dvh-60px)] min-h-[560px] flex-col bg-nw-paper">
        <BuilderTopBar
          onBack={onBack}
          title={formTitle}
          onTitleChange={setFormTitle}
          kind={kind}
          status={
            <AutosaveIndicator
              status={autosaveStatus}
              isDirty={isDirty}
              lastSavedAt={lastSavedAt}
              isNew={isNewResource}
              manualSaving={manualSaving}
            />
          }
          view={view}
          printable={!isLetterMode}
          onViewChange={(next) => {
            setView(next);
            if (next !== 'design') setSelectedBlockId(null);
          }}
          canUndo={canUndo}
          canRedo={canRedo}
          undoSteps={historySize}
          redoSteps={futureSize}
          onUndo={undo}
          onRedo={redo}
          onShowShortcuts={showShortcuts}
          checkCount={checks.length}
          onShowChecks={showChecks}
          onSave={handleManualSave}
          saving={isSaving}
          send={
            isLetterMode ? undefined : <SendFormButton formName={formTitle} prepare={prepareSend} />
          }
        />

        {view === 'fill' && (
          <FillView
            title={formTitle}
            blocks={blocks}
            responses={previewResponses}
            onChange={setAnswer}
            onClear={clearAnswers}
          />
        )}
        {view === 'print' && (
          <PrintView
            title={formTitle}
            blocks={blocks}
            responses={previewResponses}
            onFill={() => setView('fill')}
            onClear={clearAnswers}
          />
        )}
        {view === 'design' && (
          // The canvas puts the PDF stylesheet on the page, whose unlayered
          // utilities (.w-full, .flex-1, .p-4, .gap-1) beat a responsive class
          // on the same property; the panels size with basis and grow instead.
          <div className="flex min-h-0 flex-1">
            <BuilderRail
              tab={railTab}
              onTabChange={setRailTab}
              blocks={blocks}
              selectedBlockId={selectedBlockId}
              onSelectBlock={selectFromOutline}
              onAddBlock={addFromRail}
              onAddAtEnd={addAtEnd}
              checkedIds={checkedIds}
              className={cn(
                'min-w-0 basis-0 grow lg:flex lg:w-[264px] lg:shrink-0 lg:grow-0 lg:basis-auto lg:border-r',
                phoneView === 'rail' ? 'flex' : 'hidden',
              )}
            />
            <div
              ref={pageColumn}
              className={cn(
                'min-w-0 flex-1 overflow-y-auto overflow-x-hidden bg-nw-paper-2 px-3 py-4 sm:px-6 sm:py-6 lg:block',
                phoneView === 'page' ? 'block' : 'hidden',
              )}
            >
              <FormCanvas
                blocks={blocks}
                selectedBlockId={selectedBlockId}
                onSelectBlock={setSelectedBlockId}
                onDeleteBlock={handleDeleteBlock}
                onMoveBlock={handleMoveBlock}
                onDuplicateBlock={handleDuplicateBlock}
                onReorderBlocks={handleReorderBlocks}
                onMoveBlockToContainer={handleMoveBlockToContainer}
                onAddBlockToContainer={handleAddBlockToContainer}
                onAddToolboxBlock={handleAddToolboxBlock}
                docTitle={formTitle}
                category={formCategory}
                letterMeta={letterMeta}
                zoom={pageFit}
              />
            </div>
            <PropertiesPanel
              block={selectedBlock}
              onUpdate={handleUpdateBlock}
              onDelete={handleDeleteBlock}
              onMove={handleMoveBlock}
              onDuplicate={handleDuplicateBlock}
              isFirst={selectedIndex === 0}
              isLast={selectedIndex === blocks.length - 1}
              category={formCategory}
              letterMeta={letterMeta}
              onLetterMetaChange={setLetterMeta}
              onUpdateRule={handleUpdateRule}
              blocks={blocks}
              formPanel={
                <FormSummary
                  kind={kind}
                  blocks={blocks}
                  category={formCategory}
                  onCategoryChange={setFormCategory}
                  onShowShortcuts={showShortcuts}
                  checks={checks}
                  onOpenCheck={selectFromOutline}
                />
              }
              className={cn(
                'min-w-0 basis-0 grow border-nw-line lg:flex lg:w-[320px] lg:shrink-0 lg:grow-0 lg:basis-auto lg:border-l',
                phoneView === 'edit' ? 'flex' : 'hidden',
              )}
            />
          </div>
        )}

        {view === 'design' && (
          <PhoneBar
            view={phoneView}
            railTab={railTab}
            selected={
              selectedBlock
                ? [blockName(selectedBlock.type), sectionContext(blocks, selectedBlock.id)]
                    .filter(Boolean)
                    .join(' · ')
                : ''
            }
            onShow={(next, tab) => {
              setPhoneView(next);
              if (tab) setRailTab(tab);
            }}
          />
        )}

        <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      </div>
    </TooltipProvider>
  );
};

/**
 * The builder's bar on a phone or tablet: the page, the blocks to add, the
 * outline and the selected block's settings, one at a time. Above it, the
 * selected block with a way into its settings.
 */
function PhoneBar({
  view,
  railTab,
  selected,
  onShow,
}: {
  view: 'page' | 'rail' | 'edit';
  railTab: RailTab;
  selected: string;
  onShow: (view: 'page' | 'rail' | 'edit', tab?: RailTab) => void;
}) {
  const items = [
    { key: 'page', label: 'Page', icon: FileText, on: view === 'page', go: () => onShow('page') },
    {
      key: 'add',
      label: 'Add',
      icon: Plus,
      on: view === 'rail' && railTab === 'add',
      go: () => onShow('rail', 'add'),
    },
    {
      key: 'outline',
      label: 'Outline',
      icon: ListTree,
      on: view === 'rail' && railTab === 'outline',
      go: () => onShow('rail', 'outline'),
    },
    {
      key: 'edit',
      label: 'Settings',
      icon: SlidersHorizontal,
      on: view === 'edit',
      go: () => onShow('edit'),
    },
  ];
  return (
    <div className="border-t border-nw-line bg-white lg:hidden">
      {selected && view === 'page' && (
        <div className="flex items-center gap-3 border-b border-nw-line px-3 py-2">
          <p className="min-w-0 flex-1 text-sm text-nw-text">{selected}</p>
          <button
            type="button"
            onClick={() => onShow('edit')}
            className="ds-btn ds-btn-primary ds-btn-sm shrink-0"
          >
            Edit
          </button>
        </div>
      )}
      <nav aria-label="Builder" className="grid grid-cols-4">
        {items.map(({ key, label, icon: Icon, on, go }) => (
          <button
            key={key}
            type="button"
            aria-pressed={on}
            onClick={go}
            className={cn(
              'flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-xs font-medium transition-colors',
              on ? 'text-nw-violet' : 'text-nw-text-2 hover:bg-nw-paper hover:text-nw-ink',
            )}
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
