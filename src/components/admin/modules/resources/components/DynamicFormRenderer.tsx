/* eslint-disable react-refresh/only-export-components */
/**
 * Dynamic Form Renderer
 * Renders forms dynamically from JSON block definitions
 */

import React from 'react';
import { FileText } from 'lucide-react';
import { FormBlock } from '../builder/types';
import { DynamicFormRendererProps } from '../types';
import { renderBlock } from './renderBlock';
import { BlockMeasurer, FormPdfLayout, type FormMeasurement } from '../templates/FormPdfLayout';
import { paginateBlocks, type PagePiece } from '../templates/formDocument';
import { formBlockClass } from '../templates/formSheet';
import { SPLIT_KIND } from '../templates/formSplit';
import { isBlockVisible } from '@/shared/forms/blockVisibility';
import type { RenderOptions } from './formSheetParts';

/**
 * Helper function to resolve nested object paths
 * @example resolveNestedKey(obj, 'client.firstName') => obj.client.firstName
 * @example resolveNestedKey(obj, '{{personalInformation.idNumber}}') => obj.personalInformation.idNumber
 */
export const resolveNestedKey = (obj: Record<string, unknown>, path: string): unknown => {
  if (!path) return undefined;

  // Strip template syntax if present: {{ key }} -> key
  const cleanPath = path
    .replace(/^\{\{\s*/, '')
    .replace(/\s*\}\}$/, '')
    .trim();

  // First try direct access (flat key)
  if (obj[cleanPath] !== undefined) {
    return obj[cleanPath];
  }

  // Then try nested path
  const keys = cleanPath.split('.');
  let current: unknown = obj;

  for (const key of keys) {
    if (current === null || current === undefined) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[key];
  }

  return current;
};

/** One block as it sits on the page. Section headers carry the 6mm space above them. */
const blockClassName = (block: FormBlock) => formBlockClass(block.type);

/** One page's blocks, or the rows of a block that runs over from or onto another page. */
const renderPageContent = (
  pieces: Array<{ block: FormBlock; rows?: PagePiece['rows'] }>,
  data: Record<string, unknown>,
  options: RenderOptions,
) => {
  return (
    <div>
      {pieces.map(({ block, rows }) => (
        <div key={block.id} className={blockClassName(block)}>
          {renderBlock(block, data, resolveNestedKey, rows ? { ...options, rows } : options)}
        </div>
      ))}
    </div>
  );
};

const NO_DATA: Record<string, unknown> = {};
const NO_BLOCKS: FormBlock[] = [];

const sameMeasurement = (a: FormMeasurement | null, b: FormMeasurement) =>
  a !== null && JSON.stringify(a) === JSON.stringify(b);

/**
 * Dynamic Form Renderer Component
 *
 * Renders a built form on the Navigate Wealth letterhead. Pages break at the
 * form's "page break" blocks and, once the blocks have been measured, wherever
 * the next block would run into the footer: a table, tick list, details grid,
 * repeater or text carries on over the next page between its rows, under its
 * heading row again; anything else moves on whole, and a section heading moves
 * on with the block it introduces (`paginateBlocks`).
 *
 * With `answers`, it is the form as a client completed it: their answers over
 * the pre-filled details, and only the questions they were asked. With
 * `blank`, it is the form to fill in by hand, every question in.
 */
export const DynamicFormRenderer = ({
  data: prefill = NO_DATA,
  blocks: allBlocks = NO_BLOCKS,
  formName = 'Untitled Form',
  answers,
  blank = false,
}: DynamicFormRendererProps) => {
  const data = React.useMemo(
    () => (answers ? { ...prefill, ...answers } : prefill),
    [prefill, answers],
  );
  const blocks = React.useMemo(
    () => (answers ? allBlocks.filter((block) => isBlockVisible(block, data)) : allBlocks),
    [allBlocks, answers, data],
  );
  const options = React.useMemo<RenderOptions>(
    () => ({ answered: !!answers, blank: !answers && blank }),
    [answers, blank],
  );

  const [measurement, setMeasurement] = React.useState<FormMeasurement | null>(null);
  const onMeasured = React.useCallback(
    (next: FormMeasurement) =>
      setMeasurement((current) => (sameMeasurement(current, next) ? current : next)),
    [],
  );

  // Declared before the early return below so the hooks always run in the
  // same order (rules-of-hooks); guarded internally for the empty case.
  const pages = React.useMemo(() => {
    if (allBlocks.length === 0) return [] as React.ReactNode[];
    const byId = new Map(blocks.map((block) => [block.id, block]));
    const pagePieces = paginateBlocks(
      blocks.map((block) => ({
        id: block.id,
        type: block.type,
        height: measurement?.heights[block.id] ?? 0,
        split: measurement?.splits[block.id],
      })),
      measurement?.firstCapacity ?? 0,
      measurement?.restCapacity ?? 0,
    );
    // Every question hidden by the answers still prints the letterhead.
    return (pagePieces.length > 0 ? pagePieces : [[]]).map((pieces) =>
      renderPageContent(
        pieces.flatMap((piece) => {
          const block = byId.get(piece.id);
          return block ? [{ block, rows: piece.rows }] : [];
        }),
        data,
        options,
      ),
    );
  }, [allBlocks, blocks, data, measurement, options]);

  const measured = React.useMemo(
    () =>
      blocks
        .filter((block) => block.type !== 'page_break')
        .map((block) => ({
          id: block.id,
          className: blockClassName(block),
          node: renderBlock(block, data, resolveNestedKey, options),
          split: SPLIT_KIND[block.type],
        })),
    [blocks, data, options],
  );

  // If no blocks, show empty state
  if (allBlocks.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-center border-2 border-dashed border-gray-200 rounded-lg bg-gray-50">
        <FileText className="h-12 w-12 text-gray-400 mb-4" />
        <h3 className="text-lg font-medium text-gray-900">Dynamic Form Preview</h3>
        <p className="text-sm text-gray-500 max-w-sm mt-2">
          This form is generated from a JSON schema and stored in the database. Add blocks in the
          editor to see content here.
        </p>
      </div>
    );
  }

  return (
    <FormPdfLayout
      docTitle={formName}
      pages={pages}
      measure={<BlockMeasurer items={measured} docTitle={formName} onMeasured={onMeasured} />}
    />
  );
};

export default DynamicFormRenderer;
