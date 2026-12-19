/**
 * The form builder's top bar. The builder only builds: filling a form in,
 * printing it and sending it happen on the form's own page.
 *
 * On a desktop it is one row in three parts: back and the form's name on the
 * left, undo and redo in the middle, and the save status, the checks, the
 * shortcuts list and Save on the right. Below that width it is two rows: back,
 * the name and Save; then the save status, the checks, undo and redo.
 *
 * The page's PDF stylesheet styles .flex, .grid and .gap-2 without a layer,
 * so they beat a responsive class (resources README): nothing here changes
 * one of those at a breakpoint.
 */
import type { ReactNode } from 'react';
import { AlertTriangle, ArrowLeft, Keyboard, Loader2, Redo2, Save, Undo2 } from 'lucide-react';
import { DsButton } from '../../../../layout/page';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../../../ui/tooltip';

interface BuilderTopBarProps {
  /** Saves what is not saved, then leaves the builder. */
  onBack: () => void;
  /** Where Back goes: "Back to the form", or "Back to forms" for a new one. */
  backLabel: string;
  /** Back is saving before it leaves. */
  leaving: boolean;
  title: string;
  onTitleChange: (title: string) => void;
  /** "Letter" or "Form", for the name field's label. */
  kind: string;
  status: ReactNode;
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
}

function steps(n: number): string {
  return `${n} step${n === 1 ? '' : 's'}`;
}

/** A square button with its icon in the middle, and its name in a tooltip. */
function IconButton({
  label,
  hint,
  disabled,
  onClick,
  children,
  className,
}: {
  label: string;
  hint: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <DsButton
          variant="ghost"
          size="sm"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
          // Disabled, a ghost icon button stays clear: the grey box the
          // button style gives a disabled button read as a pressed one.
          className={`w-9 shrink-0 px-0 disabled:bg-transparent disabled:shadow-none ${className ?? ''}`}
        >
          {children}
        </DsButton>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="text-xs">
        {hint}
      </TooltipContent>
    </Tooltip>
  );
}

export function BuilderTopBar(props: BuilderTopBarProps) {
  const { canUndo, canRedo, undoSteps, redoSteps, saving, leaving } = props;
  return (
    <header className="z-10 border-b border-nw-line bg-white">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 px-3 py-2 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:gap-x-4 lg:px-4">
        <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-1">
          <DsButton
            variant="ghost"
            size="sm"
            onClick={props.onBack}
            disabled={leaving}
            aria-label={props.backLabel}
            title={props.backLabel}
            className="shrink-0"
          >
            {leaving ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">Back</span>
          </DsButton>
          <span className="hidden h-5 w-px shrink-0 bg-nw-line sm:block" aria-hidden="true" />
          <input
            aria-label={`${props.kind} name`}
            value={props.title}
            onChange={(e) => props.onTitleChange(e.target.value)}
            className="h-9 min-w-0 grow rounded-md border border-transparent bg-transparent px-2 font-serif text-lg font-medium tracking-[-0.01em] text-nw-ink transition-colors hover:border-nw-line focus:border-nw-control-border focus:bg-white focus:outline-none lg:max-w-[440px]"
          />
        </div>

        <div
          role="group"
          aria-label="History"
          className="col-start-2 row-start-2 flex items-center justify-self-end lg:col-start-2 lg:row-start-1 lg:justify-self-center"
        >
          <IconButton
            label="Undo"
            hint={`Undo (Ctrl+Z)${canUndo ? `, ${steps(undoSteps)} back` : ''}`}
            disabled={!canUndo}
            onClick={props.onUndo}
          >
            <Undo2 className="h-4 w-4" aria-hidden="true" />
          </IconButton>
          <IconButton
            label="Redo"
            hint={`Redo (Ctrl+Shift+Z)${canRedo ? `, ${steps(redoSteps)} forward` : ''}`}
            disabled={!canRedo}
            onClick={props.onRedo}
          >
            <Redo2 className="h-4 w-4" aria-hidden="true" />
          </IconButton>
        </div>

        {/* Below the desktop width its parts are placed in the bar's grid one by one. */}
        <div className="contents lg:col-start-3 lg:row-start-1 lg:flex lg:min-w-0 lg:items-center lg:justify-end lg:gap-x-2">
          <div className="col-start-1 row-start-2 flex min-w-0 items-center gap-x-1.5">
            <div className="min-w-0">{props.status}</div>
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
          </div>
          <IconButton
            label="Keyboard shortcuts"
            hint="Keyboard shortcuts (?)"
            onClick={props.onShowShortcuts}
            className="hidden lg:inline-flex"
          >
            <Keyboard className="h-4 w-4" aria-hidden="true" />
          </IconButton>
          <DsButton
            variant="primary"
            size="sm"
            onClick={props.onSave}
            disabled={saving || leaving}
            className="col-start-2 row-start-1 shrink-0 justify-self-end"
            title="Save now (Ctrl+S)"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4" aria-hidden="true" />
            )}
            {saving ? 'Saving' : 'Save'}
          </DsButton>
        </div>
      </div>
    </header>
  );
}
