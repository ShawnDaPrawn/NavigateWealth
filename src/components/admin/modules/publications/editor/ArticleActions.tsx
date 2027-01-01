/** The buttons in the header of the article editor. */
import { Clock, History, MoreHorizontal, Save, Send } from 'lucide-react';
import { Button } from '../../../../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';

interface ArticleActionsProps {
  isLive: boolean;
  busy: boolean;
  canSave: boolean;
  saveLabel: string;
  publishLabel: string;
  /** Who may not publish saves only. The server asks for the right as well. */
  canPublish: boolean;
  /** Left out for an article that has no versions yet. */
  onHistory?: () => void;
  onSave: () => void;
  onPublish: () => void;
  onSchedule: () => void;
}

export function ArticleActions(props: ArticleActionsProps) {
  const { isLive, busy, canSave, saveLabel, publishLabel, canPublish } = props;
  return (
    <>
      {props.onHistory && (
        <Button variant="outline" onClick={props.onHistory}>
          <History className="h-4 w-4" aria-hidden="true" />
          History
        </Button>
      )}
      <Button
        variant={isLive ? 'default' : 'outline'}
        onClick={props.onSave}
        disabled={busy || !canSave}
      >
        <Save className="h-4 w-4" aria-hidden="true" />
        {saveLabel}
      </Button>
      {!isLive && canPublish && (
        <Button onClick={props.onPublish} disabled={busy}>
          <Send className="h-4 w-4" aria-hidden="true" />
          {publishLabel}
        </Button>
      )}
      {canPublish && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" aria-label="More article actions">
              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={props.onSchedule} disabled={busy}>
              <Clock className="h-4 w-4" aria-hidden="true" />
              Schedule
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  );
}
