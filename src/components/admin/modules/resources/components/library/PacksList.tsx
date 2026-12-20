/**
 * The packs on the forms page, above the forms: each a named set of forms
 * that opens in one step, to fill from one client and download as one PDF.
 * Its row names the forms in the order they print, and says when one of them
 * is no longer on the forms page.
 */
import { MoreHorizontal } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../../ui/dropdown-menu';
import { DsButton } from '../../../../layout/page';
import type { FormPack } from '../../api';
import type { FormDefinition } from '../../types';
import { packSummary } from './formLibrary';

interface PacksListProps {
  packs: FormPack[];
  /** The server stopped short of every pack: say so, not list part as all. */
  truncated?: boolean;
  /** Every form on the forms page, to name a pack's forms. */
  forms: FormDefinition[];
  /** The forms have loaded, so a pack's form not among them is gone. */
  formsReady: boolean;
  error: string | null;
  onRetry: () => void;
  /** Renames a pack or changes its forms, once the forms have loaded. */
  canEdit: boolean;
  canDelete: boolean;
  /** Opens the pack's forms together, ready to pick a client when `fill`. */
  onOpen: (pack: FormPack, fill: boolean) => void;
  onEdit: (pack: FormPack) => void;
  onDelete: (pack: FormPack) => void;
}

export function PacksList({
  packs,
  truncated = false,
  forms,
  formsReady,
  error,
  onRetry,
  canEdit,
  canDelete,
  onOpen,
  onEdit,
  onDelete,
}: PacksListProps) {
  if (error) {
    return (
      <div role="alert" className="ds-notice attn flex-wrap">
        <span className="grow">The packs could not load.</span>
        <DsButton size="sm" onClick={onRetry}>
          Try again
        </DsButton>
      </div>
    );
  }
  if (packs.length === 0) return null;

  return (
    <section className="ds-card overflow-hidden" aria-labelledby="nw-packs-title">
      <div className="ds-toolbar">
        <h3 id="nw-packs-title" className="text-sm font-semibold text-nw-ink">
          Packs
        </h3>
        <span className="grow" />
        <span className="ds-meta">
          {packs.length} {packs.length === 1 ? 'pack' : 'packs'}
        </span>
      </div>
      {truncated && (
        <p role="status" className="ds-notice attn m-3">
          Only the first {packs.length} packs by name are listed. Delete packs no longer used to see
          the rest.
        </p>
      )}
      <ul className="divide-y divide-nw-line">
        {packs.map((pack) => {
          const { meta, names } = packSummary(pack, forms, formsReady);
          return (
            <li key={pack.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <div className="min-w-0 grow basis-[16rem]">
                <button
                  type="button"
                  onClick={() => onOpen(pack, false)}
                  className="text-left font-medium text-nw-ink hover:text-nw-violet hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
                >
                  {pack.name}
                </button>
                <p className="mt-0.5 text-[13px] text-nw-text-3">{meta}</p>
                {names && <p className="mt-0.5 text-[13px] text-nw-text-2">{names}</p>}
              </div>
              <div className="flex items-center gap-1">
                <DsButton
                  size="sm"
                  className="max-sm:min-h-[44px]"
                  aria-label={`Fill ${pack.name} with a client’s details`}
                  onClick={() => onOpen(pack, true)}
                >
                  Fill with a client’s details
                </DsButton>
                {(canEdit || canDelete) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <DsButton
                        variant="ghost"
                        size="sm"
                        className="max-sm:min-h-[44px]"
                        aria-label={`More actions for ${pack.name}`}
                      >
                        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                      </DsButton>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      {canEdit && (
                        <DropdownMenuItem disabled={!formsReady} onClick={() => onEdit(pack)}>
                          Edit pack
                        </DropdownMenuItem>
                      )}
                      {canDelete && (
                        <DropdownMenuItem variant="destructive" onClick={() => onDelete(pack)}>
                          Delete pack
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
