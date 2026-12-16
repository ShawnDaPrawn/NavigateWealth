import { useState, type ReactNode } from 'react';
import { FormBlock } from './types';
import { Button } from '../../../../ui/button';
import { Input } from '../../../../ui/input';
import { Label } from '../../../../ui/label';
import {
  Trash2,
  ChevronUp,
  ChevronDown,
  Copy,
  User,
  FileText,
  Pen,
  Plus,
  X,
  Type,
} from 'lucide-react';
import { DsButton, DsSegmented } from '../../../layout/page';
import { cn } from '../../../../ui/utils';
import { getBlockDefinition } from './registry';
import type { LetterMeta, Signatory } from '../templates/LetterheadPdfLayout';
import { resolveSignatories } from '../templates/LetterheadPdfLayout';
import type { Recipient } from '../templates/LetterheadPdfLayout';
import { resolveRecipients } from '../templates/LetterheadPdfLayout';
import { ConditionalLogicEditor } from './components/ConditionalLogicEditor';
import { blockName, sectionContext } from './shell/blockCatalogue';
import {
  collectAnswerFields,
  storedRule,
  type VisibilityRule,
} from '@/shared/forms/blockVisibility';

type InspectorTab = 'content' | 'rule' | 'letter';

interface PropertiesPanelProps {
  block: FormBlock | null;
  onUpdate: (id: string, data: Record<string, unknown>) => void;
  onDelete: (id: string) => void;
  onMove?: (id: string, direction: 'up' | 'down') => void;
  onDuplicate?: (id: string) => void;
  isFirst?: boolean;
  isLast?: boolean;
  /** Current resource category — used to show letter settings */
  category?: string;
  /** Letter metadata (only for Letters category) */
  letterMeta?: LetterMeta;
  /** Callback to update letter metadata */
  onLetterMetaChange?: (meta: LetterMeta) => void;
  /** Saves a block's "show when" rule on the block itself. */
  onUpdateRule?: (id: string, rule: VisibilityRule | undefined) => void;
  /** Every block on the form: the questions a rule can read, and where a block sits. */
  blocks?: FormBlock[];
  /** Shown when no block is selected: the form's summary and settings. */
  formPanel?: ReactNode;
  className?: string;
}

const NO_BLOCKS: FormBlock[] = [];

export const PropertiesPanel = ({
  block,
  onUpdate,
  onDelete,
  onMove,
  onDuplicate,
  isFirst = false,
  isLast = false,
  category,
  letterMeta,
  onLetterMetaChange,
  onUpdateRule,
  blocks = NO_BLOCKS,
  formPanel,
  className,
}: PropertiesPanelProps) => {
  const [tab, setTab] = useState<InspectorTab>('content');
  const isLetterMode = category === 'Letters';
  const letterSettings = isLetterMode && letterMeta && onLetterMetaChange;
  const shell = cn('flex min-h-0 flex-col bg-white', className);

  // -- No block selected: the form itself --
  if (!block) {
    return (
      <aside aria-label="This form" className={shell}>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {formPanel}
          {letterSettings && (
            <section className="border-t border-nw-line">
              <h2 className="px-4 pb-1 pt-4 text-sm font-semibold text-nw-ink">Letter settings</h2>
              <LetterMetaEditor meta={letterMeta} onChange={onLetterMetaChange} />
            </section>
          )}
        </div>
      </aside>
    );
  }

  const handleChange = (keyOrUpdates: string | Record<string, unknown>, value?: unknown) => {
    if (typeof keyOrUpdates === 'object' && keyOrUpdates !== null) {
      onUpdate(block.id, { ...block.data, ...keyOrUpdates });
    } else {
      onUpdate(block.id, { ...block.data, [keyOrUpdates]: value });
    }
  };

  const definition = getBlockDefinition(block.type);
  const Editor = definition?.editor;
  const Icon = definition?.icon;
  const context = sectionContext(blocks, block.id);
  const hasRuleTab = block.type !== 'page_break' && !!onUpdateRule;
  const tabs: { value: InspectorTab; label: string }[] = [
    { value: 'content', label: 'Content' },
    ...(hasRuleTab ? [{ value: 'rule' as const, label: 'Show when' }] : []),
    ...(letterSettings ? [{ value: 'letter' as const, label: 'Letter' }] : []),
  ];
  const shown = tabs.some((t) => t.value === tab) ? tab : 'content';
  const iconButton = 'w-8 shrink-0 px-0';

  return (
    <aside aria-label="Block settings" className={shell}>
      <div className="border-b border-nw-line px-4 py-3">
        <div className="flex items-start gap-2.5">
          {Icon && (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-nw-line bg-nw-paper text-nw-text-2">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold leading-5 text-nw-ink">{blockName(block.type)}</h2>
            {context && <p className="text-xs leading-4 text-nw-text-3">{context}</p>}
          </div>
        </div>
        <div className="mt-2.5 flex items-center gap-1">
          <DsButton
            size="sm"
            variant="ghost"
            className={iconButton}
            disabled={isFirst}
            onClick={() => onMove?.(block.id, 'up')}
            aria-label="Move up"
            title="Move up (Alt+↑)"
          >
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          </DsButton>
          <DsButton
            size="sm"
            variant="ghost"
            className={iconButton}
            disabled={isLast}
            onClick={() => onMove?.(block.id, 'down')}
            aria-label="Move down"
            title="Move down (Alt+↓)"
          >
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </DsButton>
          <DsButton
            size="sm"
            variant="ghost"
            className={iconButton}
            onClick={() => onDuplicate?.(block.id)}
            aria-label="Duplicate"
            title="Duplicate (Ctrl+D)"
          >
            <Copy className="h-4 w-4" aria-hidden="true" />
          </DsButton>
          <DsButton
            size="sm"
            variant="ghost"
            className={cn(iconButton, 'ml-auto text-nw-danger hover:text-nw-danger')}
            onClick={() => onDelete(block.id)}
            aria-label="Delete"
            title="Delete (Del)"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </DsButton>
        </div>
        {tabs.length > 1 && (
          <DsSegmented
            label="Settings"
            value={shown}
            onChange={setTab}
            options={tabs}
            className="mt-3"
          />
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {shown === 'content' && (
          <div className="space-y-6 p-4">
            {Editor ? (
              <Editor key={block.id} block={block} onChange={handleChange} />
            ) : (
              <p className="text-sm text-nw-text-2">This block has no settings.</p>
            )}
          </div>
        )}
        {shown === 'rule' && onUpdateRule && (
          <div className="p-4">
            <ConditionalLogicEditor
              rule={storedRule(block)}
              onChange={(rule) => onUpdateRule(block.id, rule)}
              fields={collectAnswerFields(blocks).filter((f) => f.blockId !== block.id)}
            />
          </div>
        )}
        {shown === 'letter' && letterSettings && (
          <LetterMetaEditor meta={letterMeta} onChange={onLetterMetaChange} />
        )}
      </div>
    </aside>
  );
};

// ============================================================================
// LETTER META EDITOR — Editable fields for letter metadata
// ============================================================================

interface LetterMetaEditorProps {
  meta: LetterMeta;
  onChange: (meta: LetterMeta) => void;
}

function LetterMetaEditor({ meta, onChange }: LetterMetaEditorProps) {
  const update = (key: keyof LetterMeta, value: string | string[] | undefined) => {
    onChange({ ...meta, [key]: value || undefined });
  };

  // Resolve signatories from meta (handles legacy single-signatory fields)
  const signatories = resolveSignatories(meta);

  const updateSignatory = (index: number, field: keyof Signatory, value: string) => {
    const updated = [...signatories];
    updated[index] = { ...updated[index], [field]: value || undefined };
    // Clear legacy fields when using the array
    onChange({
      ...meta,
      signatories: updated,
      signatoryName: undefined,
      signatoryTitle: undefined,
    });
  };

  const addSignatory = () => {
    const updated = [...signatories, { name: '', title: '' }];
    onChange({
      ...meta,
      signatories: updated,
      signatoryName: undefined,
      signatoryTitle: undefined,
    });
  };

  const removeSignatory = (index: number) => {
    const updated = signatories.filter((_, i) => i !== index);
    onChange({
      ...meta,
      signatories: updated.length > 0 ? updated : undefined,
      signatoryName: undefined,
      signatoryTitle: undefined,
    });
  };

  // Resolve recipients from meta (handles legacy single-recipient fields)
  const recipients = resolveRecipients(meta);

  const updateRecipient = (index: number, field: keyof Recipient, value: string) => {
    const updated = [...recipients];
    updated[index] = { ...updated[index], [field]: value || undefined };
    // Clear legacy fields when using the array
    onChange({
      ...meta,
      recipients: updated,
      recipientName: undefined,
      recipientTitle: undefined,
      recipientCompany: undefined,
      recipientAddress: undefined,
    });
  };

  const addRecipient = () => {
    const updated = [...recipients, { name: '', title: '', company: '', address: '' }];
    onChange({
      ...meta,
      recipients: updated,
      recipientName: undefined,
      recipientTitle: undefined,
      recipientCompany: undefined,
      recipientAddress: undefined,
    });
  };

  const removeRecipient = (index: number) => {
    const updated = recipients.filter((_, i) => i !== index);
    onChange({
      ...meta,
      recipients: updated.length > 0 ? updated : undefined,
      recipientName: undefined,
      recipientTitle: undefined,
      recipientCompany: undefined,
      recipientAddress: undefined,
    });
  };

  return (
    <div className="px-4 pb-4 space-y-5">
      {/* ---- Recipient Section ---- */}
      <fieldset className="space-y-3">
        <legend className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-1">
          <User className="h-3 w-3" />
          Recipient
        </legend>

        {/* Recipient list */}
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-gray-600">
              Recipients ({recipients.length})
            </span>
            <Button
              variant="outline"
              size="sm"
              className="h-6 px-2 text-[10px] gap-1"
              onClick={addRecipient}
            >
              <Plus className="h-3 w-3" />
              Add
            </Button>
          </div>

          {recipients.length === 0 && (
            <div className="text-center py-3 text-[10px] text-gray-400 bg-gray-50 rounded-md border border-dashed border-gray-200">
              No recipients added. Click "Add" to include a recipient.
            </div>
          )}

          {recipients.map((recipient, index) => (
            <RecipientCard
              key={index}
              index={index}
              recipient={recipient}
              onUpdate={updateRecipient}
              onRemove={removeRecipient}
              total={recipients.length}
            />
          ))}
        </div>
      </fieldset>

      {/* ---- Letter Details Section ---- */}
      <fieldset className="space-y-3">
        <legend className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-1">
          <FileText className="h-3 w-3" />
          Letter Details
        </legend>

        <div className="space-y-1">
          <Label htmlFor="lm-date" className="text-xs text-gray-600">
            Date
          </Label>
          <Input
            id="lm-date"
            className="h-8 text-xs"
            placeholder="Leave blank for today's date"
            value={meta.date || ''}
            onChange={(e) => update('date', e.target.value)}
          />
          <p className="text-[10px] text-gray-400">Format: dd Month yyyy (e.g. 14 February 2026)</p>
        </div>

        <div className="space-y-1">
          <Label htmlFor="lm-subject" className="text-xs text-gray-600">
            Subject
          </Label>
          <Input
            id="lm-subject"
            className="h-8 text-xs"
            placeholder="e.g. Portfolio Review — Q1 2026"
            value={meta.subject || ''}
            onChange={(e) => update('subject', e.target.value)}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="lm-reference" className="text-xs text-gray-600">
            Reference Number
          </Label>
          <Input
            id="lm-reference"
            className="h-8 text-xs"
            placeholder="e.g. NW/2026/001"
            value={meta.reference || ''}
            onChange={(e) => update('reference', e.target.value)}
          />
        </div>
      </fieldset>

      {/* ---- Closing & Signatories Section ---- */}
      <fieldset className="space-y-3">
        <legend className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-1">
          <Pen className="h-3 w-3" />
          Closing &amp; Signatories
        </legend>

        <div className="space-y-1">
          <Label htmlFor="lm-closing" className="text-xs text-gray-600">
            Closing
          </Label>
          <Input
            id="lm-closing"
            className="h-8 text-xs"
            placeholder="e.g. Yours faithfully"
            value={meta.closing || ''}
            onChange={(e) => update('closing', e.target.value)}
          />
        </div>

        {/* Signatory list */}
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-gray-600">
              Signatories ({signatories.length})
            </span>
            <Button
              variant="outline"
              size="sm"
              className="h-6 px-2 text-[10px] gap-1"
              onClick={addSignatory}
            >
              <Plus className="h-3 w-3" />
              Add
            </Button>
          </div>

          {signatories.length === 0 && (
            <div className="text-center py-3 text-[10px] text-gray-400 bg-gray-50 rounded-md border border-dashed border-gray-200">
              No signatories added. Click "Add" to include a signatory with a signing line.
            </div>
          )}

          {signatories.map((signatory, index) => (
            <SignatoryCard
              key={index}
              index={index}
              signatory={signatory}
              onUpdate={updateSignatory}
              onRemove={removeSignatory}
              total={signatories.length}
            />
          ))}
        </div>

        {signatories.length > 0 && (
          <p className="text-[10px] text-gray-400 leading-relaxed">
            Each signatory gets a signing line on the printed letter for a wet signature.
          </p>
        )}
      </fieldset>

      {/* ---- Typography Section ---- */}
      <fieldset className="space-y-3">
        <legend className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-1">
          <Type className="h-3 w-3" />
          Typography
        </legend>

        <div className="space-y-1">
          <Label className="text-xs text-gray-600">Font Size ({meta.fontSize || 10}px)</Label>
          <input
            type="range"
            min="7"
            max="14"
            step="0.5"
            value={meta.fontSize || 10}
            onChange={(e) => onChange({ ...meta, fontSize: parseFloat(e.target.value) })}
            className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-violet-600"
          />
          <div className="flex justify-between text-[9px] text-gray-400">
            <span>7px</span>
            <span>10px (default)</span>
            <span>14px</span>
          </div>
        </div>

        <div className="space-y-1">
          <Label className="text-xs text-gray-600">Line Spacing ({meta.lineHeight || 1.65}x)</Label>
          <input
            type="range"
            min="1.0"
            max="2.5"
            step="0.05"
            value={meta.lineHeight || 1.65}
            onChange={(e) => onChange({ ...meta, lineHeight: parseFloat(e.target.value) })}
            className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-violet-600"
          />
          <div className="flex justify-between text-[9px] text-gray-400">
            <span>1.0x (tight)</span>
            <span>1.65x (default)</span>
            <span>2.5x (wide)</span>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          className="w-full h-7 text-[10px]"
          onClick={() => onChange({ ...meta, fontSize: undefined, lineHeight: undefined })}
        >
          Reset to Defaults
        </Button>
      </fieldset>
    </div>
  );
}

// ============================================================================
// SIGNATORY CARD — Individual signatory editor within the list
// ============================================================================

interface SignatoryCardProps {
  index: number;
  signatory: Signatory;
  onUpdate: (index: number, field: keyof Signatory, value: string) => void;
  onRemove: (index: number) => void;
  total: number;
}

function SignatoryCard({ index, signatory, onUpdate, onRemove }: SignatoryCardProps) {
  return (
    <div className="relative rounded-md border border-gray-200 bg-gray-50/50 p-3 space-y-2">
      {/* Card header with number and remove button */}
      <div className="flex items-center justify-between mb-1">
        <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">
          Signatory {index + 1}
        </span>
        <button
          onClick={() => onRemove(index)}
          className="h-5 w-5 flex items-center justify-center rounded text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors"
          title="Remove signatory"
        >
          <X className="h-3 w-3" />
        </button>
      </div>

      <div className="space-y-1">
        <Label className="text-[10px] text-gray-500">Name</Label>
        <Input
          className="h-7 text-xs"
          placeholder="e.g. Jane van der Merwe"
          value={signatory.name || ''}
          onChange={(e) => onUpdate(index, 'name', e.target.value)}
        />
      </div>

      <div className="space-y-1">
        <Label className="text-[10px] text-gray-500">Title</Label>
        <Input
          className="h-7 text-xs"
          placeholder="e.g. Senior Financial Adviser"
          value={signatory.title || ''}
          onChange={(e) => onUpdate(index, 'title', e.target.value)}
        />
      </div>
    </div>
  );
}

// ============================================================================
// RECIPIENT CARD — Individual recipient editor within the list
// ============================================================================

interface RecipientCardProps {
  index: number;
  recipient: Recipient;
  onUpdate: (index: number, field: keyof Recipient, value: string) => void;
  onRemove: (index: number) => void;
  total: number;
}

function RecipientCard({ index, recipient, onUpdate, onRemove }: RecipientCardProps) {
  return (
    <div className="relative rounded-md border border-gray-200 bg-gray-50/50 p-3 space-y-2">
      {/* Card header with number and remove button */}
      <div className="flex items-center justify-between mb-1">
        <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">
          Recipient {index + 1}
        </span>
        <button
          onClick={() => onRemove(index)}
          className="h-5 w-5 flex items-center justify-center rounded text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors"
          title="Remove recipient"
        >
          <X className="h-3 w-3" />
        </button>
      </div>

      <div className="space-y-1">
        <Label className="text-[10px] text-gray-500">Name</Label>
        <Input
          className="h-7 text-xs"
          placeholder="e.g. Mr John Smith"
          value={recipient.name || ''}
          onChange={(e) => onUpdate(index, 'name', e.target.value)}
        />
      </div>

      <div className="space-y-1">
        <Label className="text-[10px] text-gray-500">Title / Role</Label>
        <Input
          className="h-7 text-xs"
          placeholder="e.g. Financial Director"
          value={recipient.title || ''}
          onChange={(e) => onUpdate(index, 'title', e.target.value)}
        />
      </div>

      <div className="space-y-1">
        <Label className="text-[10px] text-gray-500">Company</Label>
        <Input
          className="h-7 text-xs"
          placeholder="e.g. ABC Holdings (Pty) Ltd"
          value={recipient.company || ''}
          onChange={(e) => onUpdate(index, 'company', e.target.value)}
        />
      </div>

      <div className="space-y-1">
        <Label className="text-[10px] text-gray-500">Address</Label>
        <textarea
          className="w-full h-16 rounded-md border border-gray-200 px-3 py-2 text-xs resize-none focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent"
          placeholder={'123 Main Street\nSandton, 2196'}
          value={recipient.address || ''}
          onChange={(e) => onUpdate(index, 'address', e.target.value)}
        />
      </div>
    </div>
  );
}
