/**
 * PlatformPicker: the row of social networks that a post is written for.
 *
 * One or several can be chosen, as the screen decides. Each button says
 * whether it is chosen, not by its colour and tick alone; the `Label` above
 * the row gives it its name (`ui/label`).
 */
import { Check } from 'lucide-react';
import { AI_PLATFORM_CONFIG } from '../constants';
import type { SocialAIPlatform } from '../types';

const PLATFORMS = Object.keys(AI_PLATFORM_CONFIG) as SocialAIPlatform[];

interface PlatformPickerProps {
  chosen: readonly SocialAIPlatform[];
  onPress: (platform: SocialAIPlatform) => void;
}

export function PlatformPicker({ chosen, onPress }: PlatformPickerProps) {
  return (
    <div role="group" className="flex flex-wrap gap-2">
      {PLATFORMS.map((platform) => {
        const isChosen = chosen.includes(platform);
        return (
          <button
            key={platform}
            type="button"
            aria-pressed={isChosen}
            onClick={() => onPress(platform)}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm font-medium bg-white transition-all duration-150 ${
              isChosen
                ? 'text-gray-900 border-gray-400 shadow-sm'
                : 'text-gray-500 border-gray-200 hover:border-gray-300'
            }`}
          >
            {AI_PLATFORM_CONFIG[platform].icon}
            {AI_PLATFORM_CONFIG[platform].label}
            {isChosen && <Check className="h-3 w-3" />}
          </button>
        );
      })}
    </div>
  );
}
