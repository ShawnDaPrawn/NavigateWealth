/**
 * Input/select field wrappers with copy-to-clipboard, used by the admin
 * client profile viewer cards. Moved verbatim from ClientProfileViewerFull.
 */
import { useState } from 'react';
import { Button } from '../../../../../ui/button';
import { Label } from '../../../../../ui/label';
import { CurrencyInputField } from '../../../../../ui/currency-input';
import { toast } from 'sonner';
import { Check, Copy } from 'lucide-react';
import { AnswerSelect } from '../../../../../shared/client-profile';
import { FieldWithCopy } from '../../../../FieldWithCopy';
import { answerLabel, type AnswerOption } from '../../../../../../shared/client-profile';
import { copyToClipboard } from '../../../../../../utils/clipboard';
import { formatCurrencyDisplay } from '../../../../../../utils/currencyFormatter';

// Wrapper component for input with copy button using the reusable FieldWithCopy
export const InputWithCopy = ({
  label,
  value,
  fieldName,
  id,
  ...inputProps
}: {
  label: string;
  value: string | number;
  fieldName: string;
  id?: string;
  [key: string]: unknown;
}) => {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <FieldWithCopy
        id={id ?? fieldName}
        {...inputProps}
        value={value}
        className={inputProps.readOnly ? 'mt-1.5 bg-muted' : 'mt-1.5'}
      />
    </div>
  );
};

// Rand amount with copy button. CurrencyInputField formats as the adviser
// types; the button copies the amount as shown when not editing ("45,000.00").
export const CurrencyInputWithCopy = ({
  label,
  value,
  id,
  onValueChange,
}: {
  label: string;
  value: number | undefined;
  id: string;
  onValueChange: (value: number | undefined) => void;
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      const textToCopy = formatCurrencyDisplay(value);

      if (!textToCopy) {
        toast.error('Nothing to copy');
        return;
      }

      await copyToClipboard(textToCopy);
      setCopied(true);
      toast.success('Copied to clipboard');
      setTimeout(() => setCopied(false), 2000);
    } catch (_err) {
      toast.error('Failed to copy');
    }
  };

  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="relative mt-1.5">
        <CurrencyInputField id={id} value={value} onValueChange={onValueChange} className="pr-10" />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleCopy}
          tabIndex={-1}
          className="absolute right-0 top-0 h-full px-3 hover:bg-transparent"
          title="Copy to clipboard"
        >
          {copied ? (
            <Check className="h-4 w-4 text-green-600" />
          ) : (
            <Copy className="h-4 w-4 text-gray-400 hover:text-gray-600" />
          )}
        </Button>
      </div>
    </div>
  );
};

// Wrapper component for a one-choice answer with copy button; it copies the words on screen
export const SelectWithCopy = ({
  label,
  value,
  options,
  onValueChange,
  placeholder,
  id,
}: {
  label: string;
  value: string;
  options: readonly AnswerOption[];
  onValueChange: (value: string) => void;
  placeholder: string;
  id: string;
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await copyToClipboard(answerLabel(options, value));
      setCopied(true);
      toast.success('Copied to clipboard');
      setTimeout(() => setCopied(false), 2000);
    } catch (_err) {
      toast.error('Failed to copy');
    }
  };

  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="relative mt-1.5">
        <AnswerSelect
          id={id}
          options={options}
          answer={value}
          onChange={onValueChange}
          placeholder={placeholder}
          className="pr-10"
        />
        {value && (
          <Button
            aria-label={`Copy ${label}`}
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleCopy}
            tabIndex={-1}
            className="absolute right-0 top-0 h-full px-3 hover:bg-transparent"
          >
            {copied ? (
              <Check className="h-4 w-4 text-green-600" />
            ) : (
              <Copy className="h-4 w-4 text-gray-400 hover:text-gray-600" />
            )}
          </Button>
        )}
      </div>
    </div>
  );
};
