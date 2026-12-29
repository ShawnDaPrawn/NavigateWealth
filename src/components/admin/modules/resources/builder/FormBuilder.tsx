import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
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
import { useUnfinishedWork } from '../../../../shared/unsaved-changes';
import { useChangesInTurn } from '../../../../shared/useChangesInTurn';
import { cn } from '../../../../ui/utils';
import { toast } from 'sonner';
import type { LetterMeta } from '../templates/LetterheadPdfLayout';
import { BuilderTopBar } from './shell/BuilderTopBar';
import { BuilderRail, type RailTab } from './shell/BuilderRail';
import { FormSummary } from './shell/FormSummary';
import { formChecks } from './shell/formChecks';
import { ShortcutsDialog } from './shell/ShortcutsDialog';
import { blockName, sectionContext } from './shell/blockCatalogue';
import {
  saveToApi,
  getLetterStarterBlocks,
  type FormResourceData,
  type SavePayload,
} from './formBuilderModel';
import { AutosaveIndicator } from './AutosaveIndicator';

// ============================================================================
// FormBuilder component
// ============================================================================

/** A form as it was saved, for the place the builder returns to. */
export interface SavedForm {
  id: string;
  category: string;
}

interface FormBuilderProps {
  /**
   * Leaves the builder once what was not saved is saved: with the form as
   * saved, or nothing for a new form left empty.
   */
  onBack: (saved?: SavedForm) => void;
  onSave?: (resource?: Record<string, unknown>) => void;
  /** The form to change; a new form starts empty. */
  initialData?: Record<string, unknown>;
  /** A new letter starts from the letter's starter content. */
  mode?: 'form' | 'letter';
}

/**
 * The form builder. It only builds: a new form starts on an empty page, with
 * no templates, and a form is filled in, printed and sent from its own page.
 */
export const FormBuilder = ({ onBack, onSave, initialData, mode = 'form' }: FormBuilderProps) => {
  // The list behind the builder is read again while a form is open, each time
  // the window is looked at. Its copy is shown only while nothing was changed
  // here: from then on the page is ahead of it.
  const [resource, setResource] = useState(initialData as FormResourceData | undefined);
  const [changed, setChanged] = useState(false);
  if (!changed && resource !== initialData) setResource(initialData);
  const noteChange = useCallback(() => setChanged(true), []);
  const isLetterMode = mode === 'letter' || resource?.category === 'Letters';

  return (
    <FormBuilderWorkspace
      key={resource?.updatedAt ?? 'new'}
      onBack={onBack}
      onSave={onSave}
      onChange={noteChange}
      resource={resource}
      mode={mode}
      resolvedInitialBlocks={
        resource?.blocks ?? (isLetterMode && !resource ? getLetterStarterBlocks() : [])
      }
      resolvedCategory={resource?.category ?? (isLetterMode ? 'Letters' : 'Forms')}
      resolvedTitle={resource?.name ?? (isLetterMode ? 'Company Letter' : 'Untitled form')}
      isLetterMode={isLetterMode}
    />
  );
};

// ============================================================================
// FormBuilderWorkspace — the builder's screen
// ============================================================================

interface FormBuilderWorkspaceProps extends Omit<FormBuilderProps, 'initialData'> {
  resource?: FormResourceData;
  /** Something was changed here. */
  onChange: () => void;
  resolvedInitialBlocks: FormBlock[];
  resolvedCategory: string;
  resolvedTitle: string;
  isLetterMode: boolean;
}

const FormBuilderWorkspace = ({
  onBack,
  onChange,
  resource,
  resolvedInitialBlocks,
  resolvedCategory,
  resolvedTitle,
  isLetterMode,
}: FormBuilderWorkspaceProps) => {
  // -- UNDO/REDO HISTORY --
  const {
    state: blocks,
    set: setBlocks,
    setWithMerge: setBlocksMerged,
    undo,
    redo,
    canUndo,
    canRedo,
    historySize,
    futureSize,
  } = useUndoRedo<FormBlock[]>(resolvedInitialBlocks, 50);

  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState(resolvedTitle);
  const [formCategory, setFormCategory] = useState(resolvedCategory);
  const [manualSaving, setManualSaving] = useState(false);

  const [railTab, setRailTab] = useState<RailTab>('add');
  /** Below the desktop layout, one panel shows at a time. */
  const [phoneView, setPhoneView] = useState<'page' | 'rail' | 'edit'>('page');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  // -- Letter metadata state (only relevant for letter-category resources) --
  const [letterMeta, setLetterMeta] = useState<LetterMeta>(
    resource?.letterMeta ||
      (isLetterMode && !resource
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
  // Each save sends the whole form, so two never run side by side: the older
  // one could be stored last.
  const { inTurn } = useChangesInTurn();
  const autosaveOnSave = useCallback(
    async (payload: SavePayload) => {
      await inTurn(() => saveToApi(payload, resourceId));
    },
    [resourceId, inTurn],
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

  useEffect(() => {
    if (isDirty) onChange();
  }, [isDirty, onChange]);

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
      const data = (await inTurn(() => saveToApi(currentPayload, resourceId))) as {
        resource?: { id?: string };
      };
      const isCreate = !resourceId;
      toast.success(`${isLetterMode ? 'Letter' : 'Form'} saved`);

      // If this was a new resource, capture the ID so future saves are updates
      if (isCreate && data?.resource?.id) {
        setResourceId(data.resource.id);
      }

      markSaved(currentPayload);
      return data?.resource?.id ?? resourceId;
    } catch (error: unknown) {
      console.error('[FormBuilder] Manual save error:', error);
      toast.error(`The ${isLetterMode ? 'letter' : 'form'} could not be saved`, {
        description: error instanceof Error ? error.message : 'An unexpected error occurred',
      });
      return undefined;
    } finally {
      setManualSaving(false);
    }
  }, [currentPayload, resourceId, inTurn, markSaved, isLetterMode]);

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
    if (!revealNext.current || !selectedBlockId || phoneView !== 'page') {
      return;
    }
    revealNext.current = false;
    const frame = requestAnimationFrame(() => {
      document
        .querySelector(`[data-block-id="${CSS.escape(selectedBlockId)}"]`)
        ?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedBlockId, phoneView, blocks]);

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
    setSelectedBlockId(null);
    setPhoneView('edit');
  }, []);
  const addAtEnd = useCallback(() => setSelectedBlockId(null), []);

  // -- LEAVING another way (a tab, another module, the browser's Back): ask first.
  // A new form is not saved by itself, and a change to an old one only after a while.
  const { finish, leaveDialog } = useUnfinishedWork({
    unfinished: isDirty,
    message: `The last changes to this ${isLetterMode ? 'letter' : 'form'} are not saved yet.`,
    onSave: async () => Boolean(await handleManualSave()),
  });

  // -- BACK: what is not saved is saved first, so the form's page shows the
  // changes. A new form left as it opened is not saved. If the save fails,
  // the builder stays open with the changes.
  const [leaving, setLeaving] = useState(false);
  const handleBack = useCallback(async () => {
    let id = resourceId;
    if (isDirty) {
      setLeaving(true);
      id = await handleManualSave();
      setLeaving(false);
      if (!id) return;
      finish();
    }
    onBack(id ? { id, category: formCategory } : undefined);
  }, [resourceId, isDirty, handleManualSave, finish, onBack, formCategory]);

  const selectedBlock = blocks.find((b) => b.id === selectedBlockId) || null;
  const selectedIndex = selectedBlock ? blocks.indexOf(selectedBlock) : -1;

  // -- Determine combined saving state --
  const isSaving = manualSaving || autosaveStatus === 'saving';
  const kind = isLetterMode ? 'Letter' : 'Form';

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-[calc(100dvh-60px)] min-h-[560px] flex-col bg-nw-paper">
        <BuilderTopBar
          onBack={() => void handleBack()}
          backLabel={isNewResource ? `Back to forms` : `Back to the ${kind.toLowerCase()}`}
          leaving={leaving}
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
        />

        {/* The canvas puts the PDF stylesheet on the page, whose unlayered
            utilities (.w-full, .flex-1, .p-4, .gap-1) beat a responsive class
            on the same property; the panels size with basis and grow instead. */}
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

        <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
        {leaveDialog}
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
