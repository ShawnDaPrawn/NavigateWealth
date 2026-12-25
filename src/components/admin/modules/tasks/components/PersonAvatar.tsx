/**
 * Who has a card, as a round tile: a person's initials, or an agent's icon.
 * The caller says who it is, in text or a label.
 */
import type { HTMLAttributes } from 'react';
import { Bot } from 'lucide-react';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('');

export function PersonAvatar({
  name,
  ...rest
}: { name: string } & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      {...rest}
      className="grid size-6 shrink-0 place-items-center rounded-full bg-nw-ink text-[10px] font-semibold text-white"
    >
      {initials(name)}
    </span>
  );
}

export function AgentAvatar() {
  return (
    <span
      aria-hidden="true"
      className="grid size-6 shrink-0 place-items-center rounded-full border border-nw-ink bg-white text-nw-ink"
    >
      <Bot className="size-3.5" />
    </span>
  );
}
