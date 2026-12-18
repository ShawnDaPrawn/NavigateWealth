/**
 * Form Block Renderer (the printed form, and the builder's page)
 *
 * Draws each block of a built form on the form's grid (`formSheetParts.tsx`,
 * styled by `templates/formSheet.ts`), with the client's answers filled in.
 * The builder's page draws its blocks through here too, with `design` set, so
 * what is built is what is printed.
 *
 * When adding or modifying a block type, update types.ts with the canonical
 * property names, then the renderer here.
 */

import React from 'react';
import {
  FormBlock,
  SectionHeaderData,
  TextData,
  FieldGridData,
  TableData,
  SignatureData,
  CheckboxTableData,
  RadioOptionsData,
  ClientSummaryData,
  FinancialTableData,
  ComplianceQuestionData,
  RiskProfileData,
  FinePrintData,
  OfficeUseData,
  ClauseInitialData,
  AttachmentPlaceholderData,
  InstructionalCalloutData,
  CombInputData,
  BankDetailsData,
  BeneficiaryTableData,
  WitnessSignatureData,
  AddressBlockData,
  SpacerData,
  ImageData,
  RepeaterData,
  SmartClauseData,
  ContainerData,
  NonBreakingSignatureData,
} from '../builder/types';
import {
  choiceAnswerKey,
  signatureAnswerKey,
  tickAnswerKey,
  yesNoAnswerKey,
  yesNoDetailsKey,
} from '@/shared/forms/answerKeys';
import { isBlockVisible } from '@/shared/forms/blockVisibility';
import type { ResolveFunction } from './renderBlockShared';
import type { RenderOptions } from './formSheetParts';
import {
  renderSectionHeader,
  renderText,
  renderFieldGrid,
  renderSignature,
  renderTable,
  renderCheckboxTable,
  renderRadioOptions,
} from './renderBlockBasics';
import {
  renderClientSummary,
  renderFinancialTable,
  renderComplianceQuestion,
  renderRiskProfile,
  renderFinePrint,
  renderOfficeUse,
  renderClauseInitial,
  renderAttachmentPlaceholder,
  renderInstructionalCallout,
} from './renderBlockSummaries';
import {
  renderCombInput,
  renderBankDetails,
  renderBeneficiaryTable,
  renderWitnessSignature,
  renderAddressBlock,
  renderSpacer,
  renderImageAsset,
} from './renderBlockStructured';
import {
  renderRepeater,
  renderSmartClause,
  renderNonBreakingSignature,
} from './renderBlockComposites';

/**
 * Main block renderer function
 * Routes each block type to its specific renderer
 */
export const renderBlock = (
  block: FormBlock,
  data: Record<string, unknown>,
  resolveNestedKey: ResolveFunction,
  options?: RenderOptions,
): React.ReactNode => {
  // The answer given to a question, by the key the fill renderers save it under.
  const answer = (key: string) => resolveNestedKey(data ?? {}, key);
  switch (block.type) {
    case 'section_header':
      return renderSectionHeader(block.data as SectionHeaderData);

    case 'text':
      return renderText(block.data as TextData, options?.rows);

    case 'field_grid':
      return renderFieldGrid(
        block.id,
        block.data as FieldGridData,
        data,
        resolveNestedKey,
        options,
      );

    case 'signature': {
      const signature = block.data as SignatureData;
      return renderSignature(signature, (index) =>
        answer(signatureAnswerKey(block.id, signature.signatories?.[index] ?? {}, index)),
      );
    }

    case 'table':
      return renderTable(block.data as TableData, data, resolveNestedKey, options);

    case 'checkbox_table':
      return renderCheckboxTable(
        block.data as CheckboxTableData,
        (row, column) => answer(tickAnswerKey(block.id, row, column)) === true,
        options?.rows,
      );

    case 'radio_options':
      return renderRadioOptions(block.data as RadioOptionsData, answer(choiceAnswerKey(block)));

    case 'client_summary':
      return renderClientSummary(block.data as ClientSummaryData, data, resolveNestedKey);

    case 'financial_table':
      return renderFinancialTable(block.data as FinancialTableData);

    case 'compliance_question':
      return renderComplianceQuestion(
        block.data as ComplianceQuestionData,
        answer(yesNoAnswerKey(block)),
        answer(yesNoDetailsKey(block)),
      );

    case 'risk_profile':
      return renderRiskProfile(block.data as RiskProfileData);

    case 'fine_print':
      return renderFinePrint(block.data as FinePrintData);

    case 'office_use':
      return renderOfficeUse(block.data as OfficeUseData);

    case 'clause_initial':
      return renderClauseInitial(block.data as ClauseInitialData);

    case 'attachment_placeholder':
      return renderAttachmentPlaceholder(block.data as AttachmentPlaceholderData);

    case 'instructional_callout':
      return renderInstructionalCallout(block.data as InstructionalCalloutData);

    case 'comb_input':
      return renderCombInput(block.data as CombInputData, data, resolveNestedKey, options);

    case 'bank_details':
      return renderBankDetails(block.data as BankDetailsData, data, resolveNestedKey);

    case 'beneficiary_table':
      return renderBeneficiaryTable(block.data as BeneficiaryTableData);

    case 'witness_signature':
      return renderWitnessSignature(block.data as WitnessSignatureData);

    case 'address_block':
      return renderAddressBlock(block.data as AddressBlockData, data, resolveNestedKey);

    case 'spacer':
      return renderSpacer(block.data as SpacerData);

    // Block type is 'image_asset' in the registry, not 'image'
    case 'image_asset':
      return renderImageAsset(block.data as ImageData);

    case 'repeater':
      return renderRepeater(block.data as RepeaterData, data, resolveNestedKey, options?.rows);

    case 'smart_clause':
      return renderSmartClause(block.data as SmartClauseData, data, resolveNestedKey);

    case 'container':
      return renderContainer(block.data as ContainerData, data, resolveNestedKey, options);

    case 'non_breaking_signature':
      return renderNonBreakingSignature(block.data as NonBreakingSignatureData);

    case 'page_break':
      // Page breaks are handled structurally by DynamicFormRenderer (page splitting).
      // If a page_break block reaches renderBlock, it should produce no output.
      return null;

    default:
      console.warn(
        '[renderBlock] Unknown block type:',
        (block as unknown as Record<string, unknown>).type,
      );
      return null;
  }
};

// renderContainer stays beside the dispatcher: it recursively calls
// renderBlock for its children, and living here keeps the module graph
// acyclic (the slices never import this file).
function renderContainer(
  data: ContainerData,
  formData: Record<string, unknown>,
  resolveNestedKey: ResolveFunction,
  options?: RenderOptions,
) {
  const children = (data.blocks ?? []).filter(
    (child) => !options?.answered || isBlockVisible(child, formData),
  );
  const drawChildren = () =>
    children.map((nestedBlock) => (
      <div key={nestedBlock.id}>
        {renderBlock(nestedBlock, formData, resolveNestedKey, options)}
      </div>
    ));

  // The builder's page shows the whole section and when it applies, whatever
  // the answers: its author has to see what they are designing.
  if (options?.design) {
    return (
      <div className="nwf-conditional">
        <div className="nwf-condition">{conditionText(data)}</div>
        {drawChildren()}
      </div>
    );
  }

  if (
    !options?.blank &&
    data.conditionVariable &&
    formData &&
    !conditionMet(data, formData, resolveNestedKey)
  ) {
    return null;
  }

  // Render nested blocks only (no visual wrapper in PDF output)
  if (children.length > 0) {
    return <div className="w-full">{drawChildren()}</div>;
  }

  return null; // Empty container — nothing to render in PDF
}

function conditionMet(
  data: ContainerData,
  formData: Record<string, unknown>,
  resolveNestedKey: ResolveFunction,
): boolean {
  const actualValue = resolveNestedKey(formData, data.conditionVariable ?? '');
  switch (data.conditionOperator || 'equals') {
    case 'equals':
      return String(actualValue) === String(data.conditionValue || '');
    case 'not_equals':
      return String(actualValue) !== String(data.conditionValue || '');
    case 'exists':
      return actualValue !== undefined && actualValue !== null && actualValue !== '';
    case 'not_exists':
      return actualValue === undefined || actualValue === null || actualValue === '';
    default:
      return true;
  }
}

const OPERATOR_TEXT: Record<string, string> = {
  equals: 'is',
  not_equals: 'is not',
  exists: 'is answered',
  not_exists: 'is not answered',
};

/** "Shown when hasChildren is “true”", in words, for the builder's page. */
function conditionText(data: ContainerData): string {
  if (!data.conditionVariable) return 'Always shown';
  const operator = data.conditionOperator || 'equals';
  const value =
    operator === 'equals' || operator === 'not_equals' ? ` “${data.conditionValue ?? ''}”` : '';
  return `Shown when ${data.conditionVariable} ${OPERATOR_TEXT[operator] ?? operator}${value}`;
}
