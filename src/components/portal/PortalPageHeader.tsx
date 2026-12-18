/**
 * PortalPageHeader
 *
 * A page's title in the client portal, as the portal design draws it: the
 * serif title and a line under it in the page's 1264px column, on the paper
 * background, with any actions on the right. (The public site's dark banner
 * is `site/HeroPageHeader.tsx`.)
 *
 * Guidelines refs: §8.1, §8.7 (phone and desktop equal)
 */

import React from 'react';
import { H1, LBL, LEDE } from './ui/nw';

interface PortalPageHeaderProps {
  /** Greeting line, e.g. "Good morning, Chris" */
  greeting?: string;
  /** Main title */
  title: string;
  /** Subtitle / description */
  subtitle?: string;
  /** Accepted for older callers; the portal design draws no icon by a title. */
  icon?: React.ElementType;
  /** Optional right-side content (actions, badges, etc.) */
  actions?: React.ReactNode;
  /** Accepted for older callers; every portal header is the same height. */
  compact?: boolean;
  children?: React.ReactNode;
}

export function PortalPageHeader({
  greeting,
  title,
  subtitle,
  actions,
  children,
}: PortalPageHeaderProps) {
  return (
    <div className="mx-auto w-full max-w-[1264px] px-4 pt-5 sm:px-8 sm:pt-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1.5">
          {greeting && <p className={LBL}>{greeting}</p>}
          <h1 className={H1}>{title}</h1>
          {subtitle && <p className={LEDE}>{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
      </div>
      {children}
    </div>
  );
}
