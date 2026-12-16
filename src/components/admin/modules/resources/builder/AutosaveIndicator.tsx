/**
 * AutosaveIndicator — the save status in the form builder's top bar. The time
 * of the last save is written out, so nothing depends on hovering.
 */
import { Loader2, AlertCircle, Check, CloudOff } from 'lucide-react';
import { type AutosaveStatus } from './hooks/useAutosave';

export function AutosaveIndicator({
  status,
  lastSavedAt,
  isNew,
  manualSaving,
}: {
  status: AutosaveStatus;
  isDirty: boolean;
  lastSavedAt: Date | null;
  isNew: boolean;
  manualSaving: boolean;
}) {
  const base = 'flex items-center gap-1.5 whitespace-nowrap text-xs';
  const at = lastSavedAt ? clockTime(lastSavedAt) : null;

  if (manualSaving || status === 'saving') {
    return (
      <div className={`${base} text-nw-text-2`} role="status">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-nw-violet" aria-hidden="true" />
        <span>Saving</span>
      </div>
    );
  }

  if (isNew) {
    return (
      <div className={`${base} text-nw-text-3`} role="status">
        <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Not saved yet</span>
      </div>
    );
  }

  switch (status) {
    case 'saved':
      return (
        <div className={`${base} text-nw-text-3`} role="status">
          <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
          <span>{at ? `Saved ${at}` : 'Saved'}</span>
        </div>
      );
    case 'unsaved':
      return (
        <div className={`${base} text-nw-text-2`} role="status">
          <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
          <span>Unsaved changes</span>
        </div>
      );
    case 'error':
      return (
        <div className={`${base} text-nw-danger`} role="status">
          <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Not saved, retrying</span>
        </div>
      );
    default:
      return null;
  }
}

/** 14:02, in the 24-hour clock the practice uses. */
function clockTime(date: Date): string {
  return date.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', hour12: false });
}
