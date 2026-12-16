import React, { useMemo, useCallback, useState } from 'react';
import { FormBlock, BlockType } from './types';
import { cn } from '../../../../ui/utils';
import { LETTER_CSS } from '../templates/LetterheadPdfLayout';
import type { LetterMeta } from '../templates/LetterheadPdfLayout';
import { resolveSignatories } from '../templates/LetterheadPdfLayout';
import { resolveRecipients } from '../templates/LetterheadPdfLayout';
import { DocumentLogo } from '../templates/DocumentLogo';
import { FORM_PAGE_MM } from '../templates/formDocument';
import {
  FORM_PAGE_CSS,
  FormFooter,
  FormLetterhead,
  FormRunningHead,
} from '../templates/FormPdfLayout';
import { formIssueDate, GRID_BLOCK_TYPES } from '../templates/formSheet';
import { renderBlock } from '../components/renderBlock';
import { resolveNestedKey } from '../components/DynamicFormRenderer';
import { getBlockDefinition } from './registry';
import { blockName } from './shell/blockCatalogue';
import { activeRule, collectAnswerFields, ruleText } from '@/shared/forms/blockVisibility';
import { Trash2, ChevronUp, ChevronDown, Copy, GripVertical } from 'lucide-react';

interface FormCanvasProps {
  blocks: FormBlock[];
  selectedBlockId: string | null;
  onSelectBlock: (id: string) => void;
  onDeleteBlock?: (id: string) => void;
  onMoveBlock?: (id: string, direction: 'up' | 'down') => void;
  onDuplicateBlock?: (id: string) => void;
  onReorderBlocks?: (fromIndex: number, toIndex: number) => void;
  /** Called when a block is moved from top-level into a container */
  onMoveBlockToContainer?: (blockId: string, containerId: string) => void;
  /** Called when a toolbox item is dropped into a container */
  onAddBlockToContainer?: (type: BlockType, containerId: string) => void;
  /** Called when a toolbox item is dropped on the canvas (not into a container) */
  onAddToolboxBlock?: (type: BlockType, atIndex?: number) => void;
  docTitle?: string;
  issueDate?: string;
  category?: string;
  letterMeta?: LetterMeta;
  /** How much smaller than A4 to draw the pages, to fit a narrow screen. */
  zoom?: number;
}

// ============================================================================
// DRAG AND DROP STATE (module-level for cross-component communication)
// ============================================================================
interface DragState {
  blockId: string;
  blockIndex: number; // Index in the flat blocks array
}

// ============================================================================
// BLOCK ACTION TOOLBAR
// Move, duplicate and delete, in the page margin on hover. A touch screen
// has no hover: there the inspector's Settings carry the same actions.
// ============================================================================
const BlockActionToolbar = ({
  blockId,
  isFirst,
  isLast,
  onMove,
  onDuplicate,
  onDelete,
}: {
  blockId: string;
  isFirst: boolean;
  isLast: boolean;
  onMove?: (id: string, direction: 'up' | 'down') => void;
  onDuplicate?: (id: string) => void;
  onDelete?: (id: string) => void;
}) => (
  <div
    className="absolute -right-9 top-0 flex flex-col gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity z-20 [@media(hover:none)]:invisible"
    onClick={(e) => e.stopPropagation()}
  >
    <button
      onClick={(e) => {
        e.stopPropagation();
        onMove?.(blockId, 'up');
      }}
      disabled={isFirst}
      className={cn(
        'w-6 h-6 flex items-center justify-center rounded bg-white border border-nw-line shadow-sm transition-colors',
        isFirst
          ? 'text-gray-300 cursor-not-allowed'
          : 'text-nw-text-2 hover:bg-nw-violet-tint hover:text-nw-violet hover:border-nw-violet-100',
      )}
      title="Move up (Alt+↑)"
      aria-label="Move up"
    >
      <ChevronUp className="w-3.5 h-3.5" />
    </button>
    <button
      onClick={(e) => {
        e.stopPropagation();
        onMove?.(blockId, 'down');
      }}
      disabled={isLast}
      className={cn(
        'w-6 h-6 flex items-center justify-center rounded bg-white border border-nw-line shadow-sm transition-colors',
        isLast
          ? 'text-gray-300 cursor-not-allowed'
          : 'text-nw-text-2 hover:bg-nw-violet-tint hover:text-nw-violet hover:border-nw-violet-100',
      )}
      title="Move down (Alt+↓)"
      aria-label="Move down"
    >
      <ChevronDown className="w-3.5 h-3.5" />
    </button>
    <button
      onClick={(e) => {
        e.stopPropagation();
        onDuplicate?.(blockId);
      }}
      className="w-6 h-6 flex items-center justify-center rounded bg-white border border-nw-line shadow-sm text-nw-text-2 hover:bg-nw-violet-tint hover:text-nw-violet hover:border-nw-violet-100 transition-colors"
      title="Duplicate (Ctrl+D)"
      aria-label="Duplicate"
    >
      <Copy className="w-3.5 h-3.5" />
    </button>
    <button
      onClick={(e) => {
        e.stopPropagation();
        onDelete?.(blockId);
      }}
      className="w-6 h-6 flex items-center justify-center rounded bg-white border border-nw-line shadow-sm text-nw-text-2 hover:bg-red-50 hover:text-red-500 hover:border-red-200 transition-colors"
      title="Delete (Del)"
      aria-label="Delete"
    >
      <Trash2 className="w-3.5 h-3.5" />
    </button>
  </div>
);

// ============================================================================
// DROP INDICATOR — visual line shown between blocks during drag
// ============================================================================
/** Where a dragged block will land: a line drawn over the page, taking no room of its own. */
const DropIndicator = ({ isActive }: { isActive: boolean }) => (
  <div className="relative h-0 w-full" aria-hidden="true">
    {isActive && (
      <div className="absolute inset-x-0 -top-0.5 z-20 h-1 rounded-full bg-[#6D28D9] shadow-[0_0_6px_rgba(109,40,217,0.45)]" />
    )}
  </div>
);

// ============================================================================
// CONTAINER DROP ZONE — wraps container blocks on the canvas to accept drops
// ============================================================================
const ContainerDropZone = ({
  containerId,
  children,
  onMoveBlockToContainer,
  onAddBlockToContainer,
}: {
  containerId: string;
  children: React.ReactNode;
  onMoveBlockToContainer?: (blockId: string, containerId: string) => void;
  onAddBlockToContainer?: (type: BlockType, containerId: string) => void;
}) => {
  const [isOver, setIsOver] = useState(false);

  return (
    <div
      className="relative"
      onDragOver={(e) => {
        // Accept drops from toolbox or canvas blocks
        if (
          e.dataTransfer.types.includes('application/x-block-type') ||
          e.dataTransfer.types.includes('text/plain')
        ) {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'move';
          setIsOver(true);
        }
      }}
      onDragLeave={(e) => {
        // Only clear when truly leaving this element, not entering a child
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsOver(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsOver(false);

        // Check if it's a toolbox item
        const blockType = e.dataTransfer.getData('application/x-block-type');
        if (blockType) {
          onAddBlockToContainer?.(blockType as BlockType, containerId);
          return;
        }

        // Otherwise it's an existing canvas block
        const blockId = e.dataTransfer.getData('text/plain');
        if (blockId && blockId !== containerId) {
          onMoveBlockToContainer?.(blockId, containerId);
        }
      }}
    >
      {children}

      {/* Drop overlay — shown when dragging over the container */}
      {isOver && (
        <div className="absolute inset-0 bg-purple-100/60 border-2 border-dashed border-purple-400 rounded pointer-events-none z-10 flex items-center justify-center backdrop-blur-[1px]">
          <div className="bg-purple-600 text-white text-[10px] px-3 py-1.5 rounded-full font-medium shadow-lg flex items-center gap-1.5">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className="flex-shrink-0">
              <path
                d="M6 2v8M2 6h8"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
            Drop inside container
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// DRAGGABLE BLOCK WRAPPER
// Handles native HTML5 drag/drop for block reordering
// ============================================================================
const DraggableBlock = ({
  block,
  flatIndex,
  isSelected,
  isFirst,
  isLast,
  onSelect,
  onDelete,
  onMove,
  onDuplicate,
  dragState,
  dropTargetIndex,
  onDragStart,
  onDragEnd,
  onDragOverBlock,
  onDropOnBlock,
  renderBlockContent,
  isPageFirstBlock,
  onAddToolboxBlock,
  isToolboxDragActive,
  gapClass,
  ruleNote,
}: {
  block: FormBlock;
  flatIndex: number;
  isSelected: boolean;
  isFirst: boolean;
  isLast: boolean;
  onSelect: (id: string) => void;
  onDelete?: (id: string) => void;
  onMove?: (id: string, direction: 'up' | 'down') => void;
  onDuplicate?: (id: string) => void;
  dragState: DragState | null;
  dropTargetIndex: number | null;
  onDragStart: (blockId: string, flatIndex: number) => void;
  onDragEnd: () => void;
  onDragOverBlock: (targetIndex: number) => void;
  onDropOnBlock: () => void;
  renderBlockContent: (block: FormBlock) => React.ReactNode;
  isPageFirstBlock: boolean;
  onAddToolboxBlock?: (type: BlockType, atIndex?: number) => void;
  isToolboxDragActive?: boolean;
  /** The space above the block, as on the printed page. */
  gapClass?: string;
  /** The block's "show when" rule in words, drawn above it on the page. */
  ruleNote?: string;
}) => {
  const isDragging = dragState?.blockId === block.id;
  // Show drop indicators for both canvas block reordering and toolbox drops
  const isAnyDragActive = dragState !== null || !!isToolboxDragActive;
  const showDropBefore =
    dropTargetIndex === flatIndex &&
    isAnyDragActive &&
    (dragState === null ||
      (dragState.blockIndex !== flatIndex && dragState.blockIndex !== flatIndex - 1));
  const showDropAfter =
    dropTargetIndex === flatIndex + 1 &&
    isAnyDragActive &&
    (dragState === null ||
      (dragState.blockIndex !== flatIndex && dragState.blockIndex !== flatIndex + 1));

  return (
    <div className="contents">
      {/* Drop indicator before block */}
      {isPageFirstBlock && <DropIndicator isActive={showDropBefore} />}

      <div
        data-block-id={block.id}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', block.id);
          e.dataTransfer.setData('text/x-source', 'canvas');
          // Use a small delay so the drag image captures properly
          setTimeout(() => onDragStart(block.id, flatIndex), 0);
        }}
        onDragEnd={onDragEnd}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          // Determine if dropping before or after based on mouse Y position
          const rect = e.currentTarget.getBoundingClientRect();
          const midY = rect.top + rect.height / 2;
          const targetIdx = e.clientY < midY ? flatIndex : flatIndex + 1;
          onDragOverBlock(targetIdx);
        }}
        onDrop={(e) => {
          e.preventDefault();
          // Check if this is a toolbox item drop (not a canvas block reorder)
          const blockType = e.dataTransfer.getData('application/x-block-type');
          if (blockType && onAddToolboxBlock) {
            // Determine insert position based on mouse Y relative to block
            const rect = e.currentTarget.getBoundingClientRect();
            const midY = rect.top + rect.height / 2;
            const insertIndex = e.clientY < midY ? flatIndex : flatIndex + 1;
            onAddToolboxBlock(blockType as BlockType, insertIndex);
            return;
          }
          onDropOnBlock();
        }}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(block.id);
        }}
        className={cn(
          'relative group cursor-pointer transition-all duration-200 rounded',
          // Use ring (box-shadow) instead of border so selection/hover doesn't shift layout
          isSelected ? 'ring-2 ring-[#6D28D9] ring-offset-1' : 'hover:ring-2 hover:ring-[#C4B5FD]',
          isDragging && 'opacity-40 scale-[0.98]',
          gapClass,
        )}
      >
        {/* Drag Handle — visible on hover, left side */}
        <div
          className="absolute -left-7 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity z-20 cursor-grab active:cursor-grabbing [@media(hover:none)]:invisible"
          onMouseDown={(e) => e.stopPropagation()}
          title="Drag to reorder"
        >
          <div className="w-5 h-8 flex items-center justify-center rounded bg-white border border-nw-line shadow-sm text-nw-text-3 hover:text-nw-ink hover:border-nw-line-strong">
            <GripVertical className="w-3.5 h-3.5" />
          </div>
        </div>

        {/* Block Action Toolbar — visible on hover, right side */}
        <BlockActionToolbar
          blockId={block.id}
          isFirst={isFirst}
          isLast={isLast}
          onMove={onMove}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
        />

        {/* Block type — on the selected block, clear of its first labels */}
        {isSelected && (
          <div className="pointer-events-none absolute -top-2 right-2 z-10 rounded bg-[#6D28D9] px-1.5 py-px text-[9px] font-medium uppercase tracking-wide text-white">
            {blockName(block.type)}
          </div>
        )}

        {ruleNote ? (
          <div className="border-l-2 border-dashed border-[#c4b5fd] pl-[1.6mm]">
            <div className="mb-[1mm] text-[9px] leading-[1.4] text-[#5b21b6]">{ruleNote}</div>
            {renderBlockContent(block)}
          </div>
        ) : (
          renderBlockContent(block)
        )}
      </div>

      {/* Drop indicator after block */}
      <DropIndicator isActive={showDropAfter} />
    </div>
  );
};

/** A form's page shows where answers come from, not anyone's answers. */
const NO_ANSWERS: Record<string, unknown> = {};

/**
 * The space above a block, as the printed form has it: a section bar has a
 * little air above it, the block under a bar sits on it, two grids in a row
 * join into one, others sit close.
 */
function blockGap(blocksOnPage: { block: FormBlock }[], index: number, isLetter: boolean): string {
  if (index === 0) return '';
  const { type } = blocksOnPage[index].block;
  const previous = blocksOnPage[index - 1].block.type;
  if (type === 'section_header') return isLetter ? 'mt-[6mm]' : 'mt-[3.2mm]';
  if (isLetter || previous === 'section_header') return '';
  if (GRID_BLOCK_TYPES.has(type) && GRID_BLOCK_TYPES.has(previous)) return '-mt-px';
  return 'mt-[1.6mm]';
}

// ============================================================================
// MAIN FORM CANVAS COMPONENT
// ============================================================================
export const FormCanvas = ({
  blocks,
  selectedBlockId,
  onSelectBlock,
  onDeleteBlock,
  onMoveBlock,
  onDuplicateBlock,
  onReorderBlocks,
  onMoveBlockToContainer,
  onAddBlockToContainer,
  onAddToolboxBlock,
  docTitle = 'Client Consent Form',
  issueDate = formIssueDate(),
  category = 'General',
  letterMeta,
  zoom = 1,
}: FormCanvasProps) => {
  // -- DRAG STATE --
  const isLetterCanvas = category === 'Letters';
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);
  // Track if a toolbox drag is happening over the canvas
  const [isToolboxDragActive, setIsToolboxDragActive] = useState(false);

  const handleDragStart = useCallback((blockId: string, flatIndex: number) => {
    setDragState({ blockId, blockIndex: flatIndex });
  }, []);

  const handleDragEnd = useCallback(() => {
    setDragState(null);
    setDropTargetIndex(null);
    setIsToolboxDragActive(false);
  }, []);

  const handleDragOverBlock = useCallback((targetIndex: number) => {
    setDropTargetIndex(targetIndex);
  }, []);

  const handleDropOnBlock = useCallback(() => {
    if (dragState && dropTargetIndex !== null && onReorderBlocks) {
      let adjustedTarget = dropTargetIndex;
      // If dropping after the dragged item's original position, adjust for removal
      if (dragState.blockIndex < adjustedTarget) {
        adjustedTarget -= 1;
      }
      onReorderBlocks(dragState.blockIndex, adjustedTarget);
    }
    setDragState(null);
    setDropTargetIndex(null);
    setIsToolboxDragActive(false);
  }, [dragState, dropTargetIndex, onReorderBlocks]);

  // -- "SHOW WHEN" RULES, IN WORDS --
  const ruleNotes = useMemo(() => {
    const fields = collectAnswerFields(blocks);
    const notes = new Map<string, string>();
    blocks.forEach((b) => {
      const rule = activeRule(b);
      if (rule) notes.set(b.id, ruleText(rule, fields));
    });
    return notes;
  }, [blocks]);

  // -- PAGE SPLITTING LOGIC --
  const pages = useMemo(() => {
    const pagesList: {
      id: string;
      blocks: { block: FormBlock; flatIndex: number }[];
      breakBlockId?: string;
    }[] = [];
    let currentBlocks: { block: FormBlock; flatIndex: number }[] = [];

    blocks.forEach((block, flatIndex) => {
      if (block.type === 'page_break') {
        pagesList.push({
          id: `page-${pagesList.length}`,
          blocks: [...currentBlocks],
          breakBlockId: block.id,
        });
        currentBlocks = [];
      } else {
        currentBlocks.push({ block, flatIndex });
      }
    });

    // Push the final page
    pagesList.push({
      id: `page-${pagesList.length}`,
      blocks: [...currentBlocks],
    });

    return pagesList;
  }, [blocks]);

  // -- BLOCK RENDERERS --
  // Note: Container blocks are wrapped with ContainerDropZone via the render loop,
  // not inside this function, so we don't add dependencies here.
  const renderBlockContent = useCallback(
    (block: FormBlock) => {
      const definition = getBlockDefinition(block.type);
      // A form's page draws each block exactly as the printed form does.
      if (!isLetterCanvas && block.type !== 'page_break') {
        const drawn = renderBlock(block, NO_ANSWERS, resolveNestedKey, { design: true });
        if (drawn !== null && drawn !== undefined) return drawn;
        return (
          <div className="border border-dashed border-[#D3CCBF] px-2 py-1.5 text-[11px] text-[#5E6676]">
            {definition?.label ?? block.type}
          </div>
        );
      }
      if (definition) {
        return definition.render({ block });
      }

      switch (block.type) {
        case 'page_break':
          return null;
        default:
          return (
            <div className="p-2 bg-red-50 text-red-500 text-xs">Unknown Block: {block.type}</div>
          );
      }
    },
    [isLetterCanvas],
  );

  // Wrap render for containers to include drop zone
  const renderBlockWithDropZone = useCallback(
    (block: FormBlock) => {
      const content = renderBlockContent(block);

      if (block.type === 'container') {
        return (
          <ContainerDropZone
            containerId={block.id}
            onMoveBlockToContainer={onMoveBlockToContainer}
            onAddBlockToContainer={onAddBlockToContainer}
          >
            {content}
          </ContainerDropZone>
        );
      }

      return content;
    },
    [renderBlockContent, onMoveBlockToContainer, onAddBlockToContainer],
  );

  // Handle drops on the canvas background (from toolbox)
  const handleCanvasDrop = useCallback(
    (e: React.DragEvent) => {
      const blockType = e.dataTransfer.getData('application/x-block-type');
      if (blockType && onAddToolboxBlock) {
        e.preventDefault();
        onAddToolboxBlock(blockType as BlockType);
      }
      setDropTargetIndex(null);
      setIsToolboxDragActive(false);
    },
    [onAddToolboxBlock],
  );

  // Wrap toolbox block drop on existing blocks to also clean up drag state
  const handleToolboxDropOnBlock = useCallback(
    (type: BlockType, atIndex?: number) => {
      if (onAddToolboxBlock) {
        onAddToolboxBlock(type, atIndex);
      }
      setDropTargetIndex(null);
      setIsToolboxDragActive(false);
    },
    [onAddToolboxBlock],
  );

  return (
    <div
      className="flex flex-col items-center gap-8"
      // Drawn smaller where an A4 page is wider than the screen (see usePageFit).
      style={{ zoom }}
      onDragOver={(e) => {
        e.preventDefault();
        // Accept toolbox drops on canvas background
        if (e.dataTransfer.types.includes('application/x-block-type')) {
          e.dataTransfer.dropEffect = 'copy';
          if (!isToolboxDragActive) setIsToolboxDragActive(true);
        }
      }}
      onDragLeave={(e) => {
        // Clear toolbox drag state when leaving the canvas entirely
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsToolboxDragActive(false);
          setDropTargetIndex(null);
        }
      }}
      onDrop={handleCanvasDrop}
    >
      {/* Inject PDF styles for canvas WYSIWYG matching */}
      <style
        dangerouslySetInnerHTML={{
          __html: isLetterCanvas ? LETTER_CSS : FORM_PAGE_CSS,
        }}
      />

      {pages.map((page, pageIndex) => (
        <div className="contents" key={page.id}>
          {/* A4 Page Container — 210mm x 297mm */}
          <div
            className={cn(
              'bg-white shadow-lg relative transition-all duration-200 pdf-preview-container',
              !isLetterCanvas && 'nw-form-page',
            )}
            style={{
              width: '210mm',
              minHeight: '297mm',
              // A form's pages use the same margins as its printed pages.
              paddingLeft: isLetterCanvas ? '10mm' : `${FORM_PAGE_MM.side}mm`,
              paddingRight: isLetterCanvas ? '10mm' : `${FORM_PAGE_MM.side}mm`,
              paddingBottom: isLetterCanvas ? '23mm' : `${FORM_PAGE_MM.contentBottom}mm`,
              paddingTop: isLetterCanvas
                ? pageIndex === 0
                  ? '5mm'
                  : '12.5mm'
                : `${FORM_PAGE_MM.top}mm`,
              // A form's type comes from its page stylesheet.
              ...(isLetterCanvas
                ? {
                    fontFamily: '"Inter", "Segoe UI", Arial, sans-serif',
                    fontSize: '10px',
                    color: '#111827',
                  }
                : {}),
            }}
          >
            {/* DELETE PAGE BUTTON (For pages > 0) */}
            {pageIndex > 0 && onDeleteBlock && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  const prevPage = pages[pageIndex - 1];
                  if (prevPage && prevPage.breakBlockId) {
                    onDeleteBlock(prevPage.breakBlockId);
                  }
                }}
                className="absolute -top-3 -right-3 z-50 rounded-full border border-nw-line bg-white p-1.5 text-nw-danger shadow-sm transition-colors hover:border-nw-danger hover:bg-white"
                title="Delete this page break"
                aria-label="Delete this page break"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            {/* ============================================================ */}
            {/* PAGE CHROME: Letterhead vs Form layout based on category     */}
            {/* ============================================================ */}

            {/* LETTER MODE — Professional letterhead */}
            {pageIndex === 0 && category === 'Letters' && (
              <div className="contents">
                {/* Letterhead Block */}
                <div className="letterhead-block">
                  <div className="letterhead-brand">
                    <div className="letterhead-logo">
                      <DocumentLogo heightMm={FORM_PAGE_MM.logo} />
                    </div>
                    <div className="letterhead-tagline">
                      Independent Financial Advisory Services
                    </div>
                    <div className="letterhead-fsp">
                      Authorised Financial Services Provider &mdash; FSP 54606
                    </div>
                  </div>
                  <div className="letterhead-contact">
                    <strong>Wealthfront (Pty) Ltd</strong>
                    <br />
                    t/a Navigate Wealth
                    <br />
                    First Floor, Milestone Place Block A
                    <br />
                    25 Sovereign Drive, Route 21 Business Park
                    <br />
                    Pretoria, 0157
                    <br />
                    <br />
                    Tel: (012) 667 2505
                    <br />
                    Email: info@navigatewealth.co
                  </div>
                </div>

                {/* Date */}
                <div className="letter-date">
                  {letterMeta?.date ||
                    new Date().toLocaleDateString('en-ZA', {
                      day: '2-digit',
                      month: 'long',
                      year: 'numeric',
                    })}
                </div>

                {/* Recipients */}
                {(() => {
                  const recipients = letterMeta ? resolveRecipients(letterMeta) : [];
                  return (
                    <div
                      className="letter-recipient"
                      style={{
                        opacity: recipients.length > 0 ? 1 : 0.4,
                        fontSize: '10px',
                        lineHeight: '1.6',
                      }}
                    >
                      {recipients.length > 0 ? (
                        <div className="contents">
                          {recipients.map((recipient, idx) => (
                            <div
                              key={idx}
                              style={{
                                marginBottom: idx < recipients.length - 1 ? '3mm' : undefined,
                              }}
                            >
                              {recipient.name && (
                                <div style={{ fontWeight: 600 }}>{recipient.name}</div>
                              )}
                              {recipient.title && <div>{recipient.title}</div>}
                              {recipient.company && <div>{recipient.company}</div>}
                              {recipient.address && (
                                <div style={{ whiteSpace: 'pre-line' }}>{recipient.address}</div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="contents">
                          [Recipient Name]
                          <br />
                          [Title / Company]
                          <br />
                          [Address Line 1]
                          <br />
                          [City, Postal Code]
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Subject / Reference */}
                {(() => {
                  const hasSubject = letterMeta?.subject || letterMeta?.reference;
                  const subjectText =
                    letterMeta?.subject || (docTitle !== 'Company Letter' ? docTitle : '');
                  return (
                    <div
                      className="letter-subject"
                      style={{ opacity: hasSubject || subjectText ? 1 : 0.4 }}
                    >
                      {letterMeta?.reference && (
                        <span>
                          <span className="subject-label">Ref: </span>
                          {letterMeta.reference}
                          {subjectText && <span>&nbsp;&mdash;&nbsp;</span>}
                        </span>
                      )}
                      <span>
                        <span className="subject-label">RE: </span>
                        {subjectText || '[Subject of correspondence]'}
                      </span>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Subsequent page header for letters */}
            {pageIndex > 0 && category === 'Letters' && (
              <div className="letter-continuation-header">
                <span className="cont-brand">
                  <DocumentLogo heightMm={FORM_PAGE_MM.runningLogo} />
                </span>
                <span>
                  {docTitle} &mdash; Page {pageIndex + 1}
                </span>
              </div>
            )}

            {/* FORM MODE — later pages carry the running head the printed form has */}
            {pageIndex > 0 && !isLetterCanvas && <FormRunningHead docTitle={docTitle} />}

            {/* FORM MODE — the masthead the printed form has */}
            {pageIndex === 0 && !isLetterCanvas && (
              <FormLetterhead docTitle={docTitle} issueDate={issueDate} />
            )}

            {/* BLOCKS RENDERER — no gap; spacing is handled by individual
                   block styles (e.g. .section margin on section_headers)
                   to match the PDF output exactly */}
            <div
              className="flex flex-col"
              style={
                category === 'Letters' && letterMeta
                  ? {
                      fontSize: `${letterMeta.fontSize || 10}px`,
                      lineHeight: letterMeta.lineHeight || 1.65,
                    }
                  : undefined
              }
            >
              {page.blocks.length === 0 && pageIndex === 0 && pages.length === 1 && (
                <div className="rounded-lg border-2 border-dashed border-nw-line-strong py-20 text-center text-sm text-nw-text-3">
                  No blocks yet. Add one from the Add list.
                </div>
              )}

              {page.blocks.map(({ block, flatIndex }, indexInPage) => (
                <DraggableBlock
                  key={block.id}
                  block={block}
                  flatIndex={flatIndex}
                  isSelected={selectedBlockId === block.id}
                  isFirst={flatIndex === 0}
                  isLast={flatIndex === blocks.length - 1}
                  onSelect={onSelectBlock}
                  onDelete={onDeleteBlock}
                  onMove={onMoveBlock}
                  onDuplicate={onDuplicateBlock}
                  dragState={dragState}
                  dropTargetIndex={dropTargetIndex}
                  onDragStart={handleDragStart}
                  onDragEnd={handleDragEnd}
                  onDragOverBlock={handleDragOverBlock}
                  onDropOnBlock={handleDropOnBlock}
                  renderBlockContent={renderBlockWithDropZone}
                  isPageFirstBlock={indexInPage === 0}
                  onAddToolboxBlock={handleToolboxDropOnBlock}
                  isToolboxDragActive={isToolboxDragActive}
                  gapClass={blockGap(page.blocks, indexInPage, isLetterCanvas)}
                  ruleNote={ruleNotes.get(block.id)}
                />
              ))}
            </div>

            {/* LETTER CLOSING / SIGNATORY — rendered from letterMeta after all blocks on the last page */}
            {category === 'Letters' &&
              pageIndex === pages.length - 1 &&
              (() => {
                const signatories = letterMeta ? resolveSignatories(letterMeta) : [];
                const hasClosing = letterMeta?.closing || signatories.length > 0;
                if (!hasClosing) return null;
                return (
                  <div className="letter-closing">
                    {letterMeta?.closing && (
                      <div className="closing-regards">{letterMeta.closing},</div>
                    )}
                    {signatories.length > 0 && (
                      <div className="closing-signatories">
                        {signatories.map((signatory, index) => (
                          <div key={index} className="closing-signatory">
                            <div className="closing-signature-line" />
                            {signatory.name && <div className="closing-name">{signatory.name}</div>}
                            {signatory.title && (
                              <div className="closing-title">
                                {signatory.title} &mdash; Navigate Wealth
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

            {/* FOOTER */}
            {category === 'Letters' ? (
              <footer className="letter-footer">
                <div className="letter-footer-cols">
                  <div className="lf-col">
                    <span className="footer-company">Wealthfront (Pty) Ltd</span> trading as
                    Navigate Wealth is an Authorised Financial Services Provider &ndash; FSP 54606.
                    Registration Number: 2024/071953/07.
                  </div>
                  <div className="lf-col">
                    First Floor, Milestone Place Block A, 25 Sovereign Drive, Route 21 Business
                    Park, Pretoria, 0157. Tel: (012) 667 2505 | Email: info@navigatewealth.co
                  </div>
                  <div className="lf-page">
                    Page {pageIndex + 1}/{pages.length}
                  </div>
                </div>
              </footer>
            ) : (
              <FormFooter pageNum={pageIndex + 1} totalPages={pages.length} />
            )}
          </div>

          {/* PAGE BREAK SEPARATOR / HANDLE */}
          {page.breakBlockId && (
            <button
              type="button"
              onClick={() => onSelectBlock(page.breakBlockId!)}
              aria-pressed={selectedBlockId === page.breakBlockId}
              className="group relative flex h-6 w-[210mm] items-center justify-center"
            >
              <span
                className={cn(
                  'absolute inset-x-0 top-1/2 h-px -translate-y-1/2',
                  selectedBlockId === page.breakBlockId ? 'bg-nw-violet' : 'bg-nw-line-strong',
                )}
                aria-hidden="true"
              />
              <span
                className={cn(
                  'relative z-10 rounded-full border px-3 py-0.5 text-[11px] font-medium transition-colors',
                  selectedBlockId === page.breakBlockId
                    ? 'border-nw-violet bg-nw-violet text-white'
                    : 'border-nw-line-strong bg-white text-nw-text-2 group-hover:border-nw-violet group-hover:text-nw-violet',
                )}
              >
                Page break
              </span>
            </button>
          )}
        </div>
      ))}

      {/* Spacer for bottom scrolling */}
      <div className="h-20"></div>
    </div>
  );
};
