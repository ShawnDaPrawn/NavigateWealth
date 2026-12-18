/**
 * The profile's sections, grouped (design: `Profile`, `ProfilePhone`). Beside
 * the open section on a desktop; the whole page on a phone until a section is
 * chosen. Sign-in and security is its own page, so it is a link.
 *
 * Guidelines refs: §8.7 (phone and desktop equal), §8.8 (44px targets)
 */
import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { PROFILE_GROUPS, type ProfileSectionId } from './profileSections';
import { LBL } from '../ui/nw';

export interface ProfileNavProps {
  active: ProfileSectionId;
  hints: Partial<Record<ProfileSectionId, string | null>>;
  onSelect: (id: ProfileSectionId) => void;
}

// A card of rows on a phone; on a desktop the design's rail: plain rows on the
// page, the open section white with a violet edge.
const ROW =
  'flex min-h-[44px] w-full items-center gap-3 px-4 py-2 text-left text-[14px] transition-colors lg:rounded lg:px-3';
const LIST =
  'divide-y divide-[#ece7de] overflow-hidden rounded-lg border border-[#e2ddd3] bg-white lg:flex lg:flex-col lg:gap-0.5 lg:divide-y-0 lg:overflow-visible lg:rounded-none lg:border-0 lg:bg-transparent';
const IDLE =
  'text-[#2f3747] hover:bg-[#fbfaf7] lg:text-[#3d4556] lg:hover:bg-[#efebe3] lg:hover:text-[#0d1626]';
const OPEN =
  'text-[#2f3747] lg:bg-white lg:font-semibold lg:text-[#0d1626] lg:shadow-[inset_2px_0_0_#6d28d9]';

export function ProfileNav({ active, hints, onSelect }: ProfileNavProps) {
  return (
    <nav aria-label="Profile sections" className="flex flex-col gap-5 lg:gap-6">
      {PROFILE_GROUPS.map((group) => (
        <div key={group.label} className="flex flex-col gap-1.5">
          <h2 className={`px-1 lg:px-3 ${LBL}`}>{group.label}</h2>
          <ul className={LIST}>
            {group.items.map((item) => {
              if ('href' in item) {
                return (
                  <li key={item.href}>
                    <Link to={item.href} className={`${ROW} ${IDLE}`}>
                      <span className="min-w-0 flex-1">{item.label}</span>
                      <ChevronRight aria-hidden="true" className="size-4 text-[#9aa3b2]" />
                    </Link>
                  </li>
                );
              }
              const current = item.id === active;
              const hint = hints[item.id];
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={current ? 'page' : undefined}
                    onClick={() => onSelect(item.id)}
                    className={`${ROW} ${current ? OPEN : IDLE}`}
                  >
                    <span className="min-w-0 flex-1">{item.label}</span>
                    {hint && <span className="text-[12px] text-[#5e6676]">{hint}</span>}
                    <ChevronRight aria-hidden="true" className="size-4 text-[#9aa3b2] lg:hidden" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
