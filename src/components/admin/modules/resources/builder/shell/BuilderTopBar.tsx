/**
 * The form builder's top bar: back, the form's name, save status, undo and
 * redo, how many checks are open, the Design / Fill / Print switch, the shortcuts
 * list and Save. On a phone it wraps to two rows; nothing in it is clipped
 * at 360px.
 */
import type { ReactNode } from 'react';
import { AlertTriangle, ArrowLeft, Keyboard, Loader2, Redo2, Save, Undo2 } from 'lucide-react';
import { DsButton, DsSegmented } from '../../../../layout/page';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../../../ui/tooltip';

export type BuilderView = 'design' | 'fill' | 'print';

interface BuilderTopBarProps {
  onBack: () => void;
  title: string;
  onTitleChange: (title: string) => void;
  /** "Letter" or "Form", for the name field's label. */
  kind: string;
  status: ReactNode;
  view: BuilderView;
  onViewChange: (view: BuilderView) => void;
  /** Offer the Print view. A letter's page is already how it prints. */
  printable: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoSteps: number;
  redoSteps: number;
  onUndo: () => void;
  onRedo: () => void;
  onShowShortcuts: () => void;
  /** How many form checks are open; none hides the button. */
  checkCount: number;
  onShowChecks: () => void;
  onSave: () => void;
  saving: boolean;
  /** Send to fill in, beside Save; absent for a letter. */
  send?: ReactNode;
}

const VIEWS = [
  { value: 'design' as const, label: 'Design' },
  { value: 'fill' as const, label: 'Fill' },
  { value: 'print' as const, label: 'Print' },
];

function steps(n: number): string {
  return `${n} step${n === 1 ? '' : 's'}`;
}

export function BuilderTopBar(props: BuilderTopBarProps) {
  const { canUndo, canRedo, undoSteps, redoSteps, saving } = props;
  return (
    <header className="z-10 border-b border-nw-line bg-white">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 px-3 py-2 lg:flex-nowrap lg:gap-x-3 lg:px-4">
        <DsButton
          variant="ghost"
          size="sm"
          onClick={props.onBack}
          aria-label="Back to the list"
          className="order-1 shrink-0"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Back</span>
        </DsButton>

        <input
          aria-label={`${props.kind} name`}
          value={props.title}
          onChange={(e) => props.onTitleChange(e.target.value)}
          className="order-2 h-9 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 font-serif text-lg font-medium tracking-[-0.01em] text-nw-ink transition-colors hover:border-nw-line focus:border-nw-control-border focus:bg-white focus:outline-none lg:max-w-[420px]"
        />

        {props.send}

        <DsButton
          variant="primary"
          size="sm"
          onClick={props.onSave}
          disabled={saving}
          className="order-3 shrink-0 lg:order-last"
          title="Save now (Ctrl+S)"
        >
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="h-4 w-4" aria-hidden="true" />
          )}
          {saving ? 'Saving' : 'Save'}
        </DsButton>

        <div className="order-4 flex min-w-0 basis-full items-center gap-1.5 lg:order-3 lg:ml-auto lg:basis-auto lg:gap-2">
          <div className="mr-auto min-w-0 lg:mr-1">{props.status}</div>

          {props.checkCount > 0 && (
            <DsButton
              variant="ghost"
              size="sm"
              onClick={props.onShowChecks}
              aria-label={`${props.checkCount} to check`}
              className="shrink-0 text-nw-warn-dark"
            >
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              {props.checkCount}
              <span className="hidden sm:inline">to check</span>
            </DsButton>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <DsButton
                variant="ghost"
                size="sm"
                aria-label="Undo"
                disabled={!canUndo}
                onClick={props.onUndo}
                className="w-8 shrink-0 px-0"
              >
                <Undo2 className="h-4 w-4" aria-hidden="true" />
              </DsButton>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              Undo (Ctrl+Z){canUndo ? `, ${steps(undoSteps)} back` : ''}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <DsButton
                variant="ghost"
                size="sm"
                aria-label="Redo"
                disabled={!canRedo}
                onClick={props.onRedo}
                className="w-8 shrink-0 px-0"
              >
                <Redo2 className="h-4 w-4" aria-hidden="true" />
              </DsButton>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              Redo (Ctrl+Shift+Z){canRedo ? `, ${steps(redoSteps)} forward` : ''}
            </TooltipContent>
          </Tooltip>

          <DsSegmented
            label="View"
            value={props.view}
            onChange={props.onViewChange}
            options={props.printable ? VIEWS : VIEWS.filter((v) => v.value !== 'print')}
            className="shrink-0"
          />

          <DsButton
            variant="ghost"
            size="sm"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            onClick={props.onShowShortcuts}
            className="hidden w-8 shrink-0 px-0 lg:inline-flex"
          >
            <Keyboard className="h-4 w-4" aria-hidden="true" />
          </DsButton>
        </div>
      </div>
    </header>
  );
}
