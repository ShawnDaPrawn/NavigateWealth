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

export interface ProfileNavProps {
  active: ProfileSectionId;
  hints: Partial<Record<ProfileSectionId, string | null>>;
  onSelect: (id: ProfileSectionId) => void;
}

const ROW =
  'flex min-h-[44px] w-full items-center gap-3 px-4 py-2 text-left text-sm transition-colors';

export function ProfileNav({ active, hints, onSelect }: ProfileNavProps) {
  return (
    <nav aria-label="Profile sections" className="flex flex-col gap-5">
      {PROFILE_GROUPS.map((group) => (
        <div key={group.label} className="flex flex-col gap-1.5">
          <h2 className="px-1 text-xs font-medium uppercase tracking-wide text-gray-500">
            {group.label}
          </h2>
          <ul className="divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-200 bg-white">
            {group.items.map((item) => {
              if ('href' in item) {
                return (
                  <li key={item.href}>
                    <Link to={item.href} className={`${ROW} text-gray-800 hover:bg-gray-50`}>
                      <span className="min-w-0 flex-1">{item.label}</span>
                      <ChevronRight aria-hidden="true" className="size-4 text-gray-400" />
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
                    className={`${ROW} ${
                      current
                        ? 'text-gray-800 lg:bg-[#f5f3ff] lg:font-medium lg:text-[#5b21b6]'
                        : 'text-gray-800 hover:bg-gray-50'
                    }`}
                  >
                    <span className="min-w-0 flex-1">{item.label}</span>
                    {hint && <span className="text-xs text-gray-500">{hint}</span>}
                    <ChevronRight aria-hidden="true" className="size-4 text-gray-400 lg:hidden" />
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
