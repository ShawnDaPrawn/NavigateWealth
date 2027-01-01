/** "More actions" of one article in the list. */
import { Archive, Copy, Mail, MoreHorizontal, Trash2 } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import { DsButton } from '../../../layout/page';
import type { Article } from '../types';

interface ArticleRowMenuProps {
  article: Article;
  disabled: boolean;
  /** Left out for who may not publish: it emails subscribers. */
  onResend?: () => void;
  onDuplicate: () => void;
  onArchive: () => void;
  onDelete: () => void;
}

export function ArticleRowMenu(props: ArticleRowMenuProps) {
  const { article, disabled, onResend, onDuplicate, onArchive, onDelete } = props;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <DsButton
          size="sm"
          variant="ghost"
          aria-label={`More actions for ${article.title}`}
          disabled={disabled}
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </DsButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {article.status === 'published' && onResend && (
          <DropdownMenuItem onSelect={onResend}>
            <Mail className="h-4 w-4" aria-hidden="true" />
            Resend by email
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={onDuplicate}>
          <Copy className="h-4 w-4" aria-hidden="true" />
          Duplicate
        </DropdownMenuItem>
        {article.status !== 'archived' && (
          <DropdownMenuItem onSelect={onArchive}>
            <Archive className="h-4 w-4" aria-hidden="true" />
            Archive
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-red-600 focus:text-red-700" onSelect={onDelete}>
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
