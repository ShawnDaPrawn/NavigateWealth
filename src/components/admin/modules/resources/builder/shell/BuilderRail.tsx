/**
 * The form builder's left rail. Add: every block, grouped by what it is for,
 * with a search; click to add after the selected block (the list says
 * which), or drag onto the page. Outline: the form's blocks in order,
 * sections numbered as the page numbers them, with a mark on a block that
 * has a rule or something to check; click one to select it and bring it
 * into view.
 */
import { useMemo, useState } from 'react';
import { AlertTriangle, Search, SplitSquareVertical } from 'lucide-react';
import { DsSegmented } from '../../../../layout/page';
import { cn } from '../../../../../ui/utils';
import { activeRule } from '@/shared/forms/blockVisibility';
import type { BlockType, FormBlock } from '../types';
import {
  blockCatalogue,
  blockHint,
  blockName,
  blockSummary,
  headingLabel,
  sectionContext,
  sectionNumberOf,
} from './blockCatalogue';
import { getBlockDefinition } from '../registry';

export type RailTab = 'add' | 'outline';

const TABS = [
  { value: 'add' as const, label: 'Add' },
  { value: 'outline' as const, label: 'Outline' },
];

interface BuilderRailProps {
  tab: RailTab;
  onTabChange: (tab: RailTab) => void;
  blocks: FormBlock[];
  selectedBlockId: string | null;
  onSelectBlock: (id: string) => void;
  onAddBlock: (type: BlockType) => void;
  /** Clears the selection, so the next block goes at the end. */
  onAddAtEnd: () => void;
  /** Blocks with something to check, marked in the outline. */
  checkedIds: ReadonlySet<string>;
  className?: string;
}

export function BuilderRail({ tab, onTabChange, className, ...rest }: BuilderRailProps) {
  return (
    <aside
      aria-label="Blocks"
      className={cn('flex min-h-0 flex-col border-nw-line bg-white', className)}
    >
      <div className="border-b border-nw-line px-3 py-2.5">
        <DsSegmented label="Rail" value={tab} onChange={onTabChange} options={TABS} />
      </div>
      {tab === 'add' ? (
        <AddList
          onAddBlock={rest.onAddBlock}
          onAddAtEnd={rest.onAddAtEnd}
          below={insertionPoint(rest.blocks, rest.selectedBlockId)}
        />
      ) : (
        <Outline
          blocks={rest.blocks}
          selectedBlockId={rest.selectedBlockId}
          onSelectBlock={rest.onSelectBlock}
          checkedIds={rest.checkedIds}
        />
      )}
    </aside>
  );
}

/**
 * Where a block added from the list goes: below the selected block when it
 * is on the page itself, as `handleAddBlock` inserts it; otherwise at the
 * end. Names the selected block for the list to show.
 */
function insertionPoint(blocks: FormBlock[], selectedBlockId: string | null): string {
  const anchor = blocks.find((b) => b.id === selectedBlockId);
  if (!anchor) return '';
  if (anchor.type === 'section_header') return headingLabel(anchor);
  return [blockName(anchor.type), sectionContext(blocks, anchor.id)].filter(Boolean).join(' · ');
}

function AddList({
  onAddBlock,
  onAddAtEnd,
  below,
}: {
  onAddBlock: (type: BlockType) => void;
  onAddAtEnd: () => void;
  /** The selected block new blocks go below; empty when they go at the end. */
  below: string;
}) {
  const [query, setQuery] = useState('');
  const groups = useMemo(() => blockCatalogue(query), [query]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-3 pt-3 text-xs text-nw-text-2">
        {below ? (
          <>
            <span className="min-w-0 break-words">
              Adds below <span className="font-medium text-nw-ink">{below}</span>
            </span>
            <button
              type="button"
              onClick={onAddAtEnd}
              className="font-medium text-nw-violet hover:underline"
            >
              Add at the end
            </button>
          </>
        ) : (
          <span>Adds at the end of the form</span>
        )}
      </div>
      <div className="px-3 pb-2 pt-2">
        <label className="relative block">
          <span className="sr-only">Find a block</span>
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-nw-text-3"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a block"
            className="h-9 w-full rounded-md border border-nw-control-border bg-white pl-8 pr-2 text-sm text-nw-ink placeholder:text-nw-text-3 focus:border-nw-violet focus:outline-none"
          />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {groups.length === 0 && (
          <p className="px-2 py-6 text-sm text-nw-text-2">No block matches “{query.trim()}”.</p>
        )}
        {groups.map((group) => (
          <section key={group.name} className="pt-3">
            <h3 className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-nw-text-3">
              {group.name}
            </h3>
            <ul>
              {group.blocks.map((def) => (
                <li key={def.type}>
                  <button
                    type="button"
                    draggable
                    onClick={() => onAddBlock(def.type)}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'copyMove';
                      e.dataTransfer.setData('application/x-block-type', def.type);
                      e.dataTransfer.setData('text/x-source', 'toolbox');
                    }}
                    className="flex w-full cursor-grab items-start gap-2.5 rounded-md px-2 py-2 text-left transition-colors hover:bg-nw-paper active:cursor-grabbing"
                  >
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-nw-line bg-nw-paper text-nw-text-2">
                      <def.icon className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium leading-5 text-nw-ink">
                        {blockName(def.type)}
                      </span>
                      <span className="block text-xs leading-4 text-nw-text-3">
                        {blockHint(def.type)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function Outline({
  blocks,
  selectedBlockId,
  onSelectBlock,
  checkedIds,
}: {
  blocks: FormBlock[];
  selectedBlockId: string | null;
  onSelectBlock: (id: string) => void;
  checkedIds: ReadonlySet<string>;
}) {
  if (blocks.length === 0) {
    return <p className="px-4 py-6 text-sm text-nw-text-2">No blocks yet.</p>;
  }
  // The page each page break starts, counting from the second.
  const startsPage = new Map(
    blocks.filter((b) => b.type === 'page_break').map((b, i) => [b.id, i + 2] as const),
  );
  return (
    <ol className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
      {blocks.map((block) => {
        const selected = block.id === selectedBlockId;
        const rowClass = cn(
          'flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors',
          selected ? 'bg-nw-violet-tint text-nw-violet' : 'hover:bg-nw-paper',
        );
        if (block.type === 'page_break') {
          return (
            <li key={block.id} className="py-1">
              <button type="button" onClick={() => onSelectBlock(block.id)} className={rowClass}>
                <span className="h-px flex-1 self-center bg-nw-line-strong" aria-hidden="true" />
                <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-nw-text-3">
                  Page {startsPage.get(block.id)}
                </span>
                <span className="h-px flex-1 self-center bg-nw-line-strong" aria-hidden="true" />
              </button>
            </li>
          );
        }
        const summary = blockSummary(block);
        const ruled = !!activeRule(block);
        if (block.type === 'section_header') {
          const number = sectionNumberOf(block);
          return (
            <li key={block.id} className="pt-2">
              <button type="button" onClick={() => onSelectBlock(block.id)} className={rowClass}>
                {number && (
                  <span className="w-6 shrink-0 text-sm font-semibold tabular-nums">{number}</span>
                )}
                <span
                  className={cn('min-w-0 flex-1 text-sm font-semibold', !selected && 'text-nw-ink')}
                >
                  {summary || 'Section heading'}
                </span>
                {ruled && <RuleMark />}
                {checkedIds.has(block.id) && <CheckMark />}
              </button>
            </li>
          );
        }
        const Icon = getBlockDefinition(block.type)?.icon;
        return (
          <li key={block.id}>
            <button
              type="button"
              onClick={() => onSelectBlock(block.id)}
              className={cn(rowClass, 'pl-4')}
            >
              {Icon && (
                <Icon
                  className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', !selected && 'text-nw-text-3')}
                  aria-hidden="true"
                />
              )}
              <span className="min-w-0 flex-1">
                <span
                  className={cn(
                    'block text-[13px] font-medium leading-5',
                    !selected && 'text-nw-ink',
                  )}
                >
                  {blockName(block.type)}
                </span>
                {summary && (
                  <span
                    className={cn(
                      'block break-words text-xs leading-4',
                      !selected && 'text-nw-text-3',
                    )}
                  >
                    {summary}
                  </span>
                )}
              </span>
              {ruled && <RuleMark />}
              {checkedIds.has(block.id) && <CheckMark />}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** Marks a block that has something to check (see formChecks). */
function CheckMark() {
  return (
    <span
      className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded border border-nw-warn-line bg-nw-warn-bg px-1 text-[10px] font-medium leading-4 text-nw-warn-dark"
      title="Has something to check"
    >
      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
      Check
    </span>
  );
}

/** Marks a block that has a "show when" rule. */
function RuleMark() {
  return (
    <span
      className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded border border-nw-line-strong bg-white px-1 text-[10px] font-medium leading-4 text-nw-text-2"
      title="Has a show when rule"
    >
      <SplitSquareVertical className="h-3 w-3" aria-hidden="true" />
      Rule
    </span>
  );
}
