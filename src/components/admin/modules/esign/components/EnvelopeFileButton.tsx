import { useState } from 'react';
import { Loader2, type LucideIcon } from 'lucide-react';
import { Button } from '../../../../ui/button';

/** Opens one of an envelope's files, and shows that it is being fetched. */
export function EnvelopeFileButton({
  label,
  icon: Icon,
  open,
}: {
  label: string;
  icon: LucideIcon;
  open: () => Promise<unknown>;
}) {
  const [fetching, setFetching] = useState(false);
  const press = async () => {
    setFetching(true);
    await open();
    setFetching(false);
  };
  return (
    <Button onClick={press} variant="outline" size="sm" className="h-8" disabled={fetching}>
      {fetching ? (
        <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
      ) : (
        <Icon className="h-3.5 w-3.5 mr-1.5" />
      )}
      {label}
    </Button>
  );
}
