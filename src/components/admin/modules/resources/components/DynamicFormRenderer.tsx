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
import { paginateBlocks } from '../templates/formDocument';
import { formBlockClass } from '../templates/formSheet';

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

const renderPageContent = (blocks: FormBlock[], data: Record<string, unknown>) => {
  return (
    <div>
      {blocks.map((block) => (
        <div key={block.id} className={blockClassName(block)}>
          {renderBlock(block, data, resolveNestedKey)}
        </div>
      ))}
    </div>
  );
};

const sameMeasurement = (a: FormMeasurement | null, b: FormMeasurement) =>
  a !== null && JSON.stringify(a) === JSON.stringify(b);

/**
 * Dynamic Form Renderer Component
 *
 * Renders a built form on the Navigate Wealth letterhead. Pages break at the
 * form's "page break" blocks and, once the blocks have been measured, wherever
 * the next block would run into the footer: a block is never cut in two, and a
 * section heading moves on with the block it introduces.
 */
export const DynamicFormRenderer = ({
  data = {},
  blocks = [],
  formName = 'Untitled Form',
}: DynamicFormRendererProps) => {
  const [measurement, setMeasurement] = React.useState<FormMeasurement | null>(null);
  const onMeasured = React.useCallback(
    (next: FormMeasurement) =>
      setMeasurement((current) => (sameMeasurement(current, next) ? current : next)),
    [],
  );

  // Declared before the early return below so the hooks always run in the
  // same order (rules-of-hooks); guarded internally for the empty case.
  const pages = React.useMemo(() => {
    if (!blocks || blocks.length === 0) return [] as React.ReactNode[];
    const byId = new Map(blocks.map((block) => [block.id, block]));
    return paginateBlocks(
      blocks.map((block) => ({
        id: block.id,
        type: block.type,
        height: measurement?.heights[block.id] ?? 0,
      })),
      measurement?.firstCapacity ?? 0,
      measurement?.restCapacity ?? 0,
    ).map((ids) =>
      renderPageContent(
        ids.flatMap((id) => byId.get(id) ?? []),
        data,
      ),
    );
  }, [blocks, data, measurement]);

  const measured = React.useMemo(
    () =>
      (blocks || [])
        .filter((block) => block.type !== 'page_break')
        .map((block) => ({
          id: block.id,
          className: blockClassName(block),
          node: renderBlock(block, data, resolveNestedKey),
        })),
    [blocks, data],
  );

  // If no blocks, show empty state
  if (!blocks || blocks.length === 0) {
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
