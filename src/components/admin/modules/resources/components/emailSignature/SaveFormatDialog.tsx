/**
 * The dialog that names and stores the current branding as a saved format.
 *
 * Presentational — it owns no state; everything it needs arrives as a prop.
 */
import type { Dispatch, SetStateAction } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../ui/dialog';
import { Input } from '../../../../../ui/input';
import { Label } from '../../../../../ui/label';
import { DsButton } from '../../../../layout/page';
import type { SignatureTheme } from './signatureModel';

interface SaveFormatDialogProps {
  theme: SignatureTheme;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  formatName: string;
  setFormatName: Dispatch<SetStateAction<string>>;
  logoPreviewSrc: string;
  onSaveFormat: () => void;
}

export function SaveFormatDialog({
  theme,
  open,
  onOpenChange,
  formatName,
  setFormatName,
  logoPreviewSrc,
  onSaveFormat,
}: SaveFormatDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Save signature format</DialogTitle>
          <DialogDescription>
            Saves the theme, logo, office details, social links and footer in this browser, to use
            again for another person. Personal details are not saved.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="flex items-center gap-3 rounded-[var(--nw-r-md)] border border-nw-line bg-nw-paper-3 p-3">
            <div
              className={`flex h-10 w-32 shrink-0 items-center justify-center rounded-[var(--nw-r-sm)] border border-nw-line px-2 ${theme === 'dark' ? 'bg-nw-ink' : 'bg-white'}`}
            >
              {logoPreviewSrc ? (
                <img src={logoPreviewSrc} alt="" className="max-h-5 max-w-full object-contain" />
              ) : null}
            </div>
            <span className="text-xs font-medium text-nw-ink">
              {theme === 'dark' ? 'Dark' : 'Light'} theme
            </span>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="sig-format-name" className="text-xs">
              Format name
            </Label>
            <Input
              id="sig-format-name"
              value={formatName}
              onChange={(e) => setFormatName(e.target.value)}
              placeholder='e.g. "Adviser standard"'
              className="h-9"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') onSaveFormat();
              }}
            />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <DsButton onClick={() => onOpenChange(false)}>Cancel</DsButton>
          <DsButton variant="primary" onClick={onSaveFormat} disabled={!formatName.trim()}>
            Save format
          </DsButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
