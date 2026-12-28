/**
 * The phone's field sheet. On a screen 640px wide or less a text or date
 * field is asked here, one at a time, in a box large enough to read, with the
 * keyboard its format needs. It is not typed into a box the size of the field
 * on the page: at a phone's zoom that box is a few points high, and iOS zooms
 * the whole page when a small input takes focus. The owner asked for this on
 * 2026-12-21, after the DocuSign flow (the design canvas's phone board).
 *
 * Next keeps what was typed (when it passes the field's checks) and goes on
 * to the next empty required field; with nothing typed it reads "Skip for now"
 * and leaves the field as it was. Back goes to the required field before this
 * one. Close and Escape keep nothing, as the dialogs' Cancel does.
 */
import * as Dialog from '@radix-ui/react-dialog';
import type { SignerField } from '../../components/esign-signer/types';
import {
  keyboardFor,
  maskSaId,
  placeholderByFormat,
  titleByFormat,
} from '../../components/esign-signer/steps/textFieldFormats';
import { useReturnFocus } from '../../components/ui/useReturnFocus';
import { sastIsoDate } from '../../shared/esign/fieldText';
import { ESignIcon } from './ESignIcons';

interface ESignFieldSheetProps {
  open: boolean;
  field: SignerField | null;
  /** A required field: its chip says so and an empty Next reads "Skip for now". */
  required: boolean;
  value: string;
  onChange: (value: string) => void;
  error: string | null;
  /** There is a required field before this one to go back to. */
  canGoBack: boolean;
  onBack: () => void;
  onNext: () => void;
  onClose: () => void;
}

const INPUT_ID = 'nwes-ask-input';
const HELP_ID = 'nwes-ask-help';

export function ESignFieldSheet(p: ESignFieldSheetProps) {
  const meta = (p.field?.metadata ?? {}) as Record<string, unknown>;
  const isDate = p.field?.type === 'date';
  const format = typeof meta.format === 'string' ? meta.format : 'free_text';
  const label =
    typeof meta.label === 'string' && meta.label.trim()
      ? meta.label.trim()
      : isDate
        ? 'Select date'
        : (titleByFormat[format] ?? 'Enter text');
  const help =
    typeof meta.helpText === 'string' && meta.helpText.trim()
      ? meta.helpText.trim()
      : format === 'sa_id' && !isDate
        ? 'The 13 digits on your ID book or smart ID card.'
        : '';
  const filled = isDate ? !!p.value : !!p.value.trim();
  const nextLabel = filled ? 'Next' : p.required ? 'Skip for now' : 'Skip';
  const keyboard = keyboardFor(format);
  const describedBy = p.error || help ? HELP_ID : undefined;
  const { placeBefore, onCloseAutoFocus } = useReturnFocus();

  return (
    <Dialog.Root open={p.open} onOpenChange={(open) => !open && p.onClose()}>
      <Dialog.Portal>
        <div className="nw-site nwes-portal">
          <Dialog.Overlay className="nwes-overlay nwes-overlay--light">
            <Dialog.Content
              // A fresh sheet for each field, so nothing carries over.
              key={p.field?.id}
              className="nwes-sheet nwes-sheet--padded nwes-ask"
              aria-describedby={describedBy}
              onCloseAutoFocus={onCloseAutoFocus}
            >
              {placeBefore}
              <div className="nwes-ask-head">
                <div className="nwes-ask-heading">
                  <span className={`nwes-ask-chip${p.required ? ' nwes-ask-chip--req' : ''}`}>
                    {p.required ? 'Required' : 'Optional'}
                  </span>
                  <Dialog.Title asChild>
                    <label htmlFor={INPUT_ID} className="nwes-ask-title">
                      {label}
                    </label>
                  </Dialog.Title>
                </div>
                <Dialog.Close className="nwes-ghost nwes-ask-close" aria-label="Close">
                  <ESignIcon name="x" size={18} />
                </Dialog.Close>
              </div>

              <input
                id={INPUT_ID}
                className={`nwes-input nwes-ask-input${format === 'sa_id' ? ' nwes-input--id' : ''}`}
                {...(isDate ? { type: 'date' } : keyboard)}
                enterKeyHint="next"
                value={format === 'sa_id' && !isDate ? maskSaId(p.value) : p.value}
                maxLength={typeof meta.maxLength === 'number' ? meta.maxLength : undefined}
                placeholder={isDate ? undefined : (placeholderByFormat[format] ?? 'Type here')}
                onChange={(e) =>
                  p.onChange(
                    format === 'sa_id' && !isDate
                      ? e.target.value.replace(/\D/g, '').slice(0, 13)
                      : e.target.value,
                  )
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    p.onNext();
                  }
                }}
                autoFocus
                aria-invalid={p.error ? true : undefined}
                aria-describedby={describedBy}
              />
              {p.error ? (
                <p className="nwes-dlg-error" role="alert" id={HELP_ID}>
                  {p.error}
                </p>
              ) : help ? (
                <Dialog.Description className="nwes-ask-help" id={HELP_ID}>
                  {help}
                </Dialog.Description>
              ) : null}
              {isDate && (
                <button
                  type="button"
                  className="nwes-ghost nwes-today"
                  // South African date: the UTC one is yesterday before 02:00 SAST.
                  onClick={() => p.onChange(sastIsoDate())}
                >
                  Use today&apos;s date
                </button>
              )}

              <div className="nwes-ask-actions">
                <button
                  type="button"
                  className="nw-outline nwes-ask-back"
                  aria-label="Previous field"
                  onClick={p.onBack}
                  disabled={!p.canGoBack}
                >
                  <ESignIcon name="arrowLeft" size={20} />
                </button>
                <button type="button" className="nw-btn nwes-ask-next" onClick={p.onNext}>
                  {nextLabel}
                  <ESignIcon name="arrowRight" size={17} />
                </button>
              </div>
            </Dialog.Content>
          </Dialog.Overlay>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
