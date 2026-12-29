import { Copy, type LucideIcon } from 'lucide-react';
import { Button } from '../../ui/button';

/** One fact of an identity document, with a button that copies it. */
export function IdentityFact({
  icon: Icon,
  name,
  value,
  shown = value,
  tone = 'text-gray-900',
  onCopy,
}: {
  icon: LucideIcon;
  name: string;
  value?: string;
  /** How the page writes it, when that is not the value itself. */
  shown?: string;
  tone?: string;
  onCopy: (value: string, name: string) => void;
}) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3">
      <div className="mb-2 flex items-center gap-2">
        <Icon className="h-4 w-4 text-gray-400" />
        <span className="text-xs font-semibold tracking-wide text-gray-500 uppercase">{name}</span>
      </div>
      <div className="flex items-center gap-2">
        <p className={`flex-1 text-sm font-medium [overflow-wrap:anywhere] ${tone}`}>
          {shown || <span className="text-gray-400 italic">Not provided</span>}
        </p>
        {value && (
          <Button
            aria-label={`Copy ${name}`}
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onCopy(value, name)}
            className="h-7 w-7 flex-shrink-0 p-0 hover:bg-gray-50"
          >
            <Copy className="h-3.5 w-3.5 text-gray-500" />
          </Button>
        )}
      </div>
    </div>
  );
}
