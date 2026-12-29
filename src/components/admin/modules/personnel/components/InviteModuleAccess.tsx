/**
 * Which modules a new colleague starts with: the role's own set to begin with,
 * folded away until somebody wants to look or change it.
 */
import { useState } from 'react';
import { ChevronDown, ChevronUp, Info, Shield } from 'lucide-react';
import { Badge } from '../../../../ui/badge';
import { Button } from '../../../../ui/button';
import { Label } from '../../../../ui/label';
import { Switch } from '../../../../ui/switch';
import { cn } from '../../../../ui/utils';
import { moduleConfig, moduleGroups } from '../../../layout/config';
import type { AdminModule } from '../../../layout/types';
import { PERMISSIONED_MODULES, ROLE_LABELS, ROLE_MODULE_PRESETS } from '../constants';
import type { UserRole } from '../types';

interface InviteModuleAccessProps {
  role: UserRole;
  selected: AdminModule[];
  onChange: (modules: AdminModule[]) => void;
  disabled: boolean;
}

export function InviteModuleAccess({
  role,
  selected,
  onChange,
  disabled,
}: InviteModuleAccessProps) {
  const [open, setOpen] = useState(false);
  const enabledCount = selected.filter((module) => PERMISSIONED_MODULES.includes(module)).length;
  const toggle = (module: AdminModule) =>
    onChange(
      selected.includes(module)
        ? selected.filter((other) => other !== module)
        : [...selected, module],
    );

  return (
    <>
      <div className="relative">
        <div className="absolute inset-0 flex items-center">
          <span className="w-full border-t border-gray-100" />
        </div>
        <div className="relative flex justify-center">
          <span className="bg-white px-3 text-[11px] font-medium text-gray-400 uppercase tracking-wider">
            Module Access
          </span>
        </div>
      </div>

      <div className="space-y-3">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={cn(
            'w-full flex items-center justify-between px-3.5 py-3 rounded-lg border-2 transition-all text-left',
            'hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-1',
            open
              ? 'border-purple-300 bg-purple-50/50'
              : 'border-gray-200 bg-gray-50/50 hover:border-gray-300',
          )}
          disabled={disabled}
        >
          <div className="flex items-center gap-2.5">
            <Shield className={cn('h-4 w-4', open ? 'text-purple-600' : 'text-gray-400')} />
            <div>
              <span className="text-sm font-medium text-gray-800">
                {enabledCount} of {PERMISSIONED_MODULES.length} modules enabled
              </span>
              <p className="text-[11px] text-gray-500 mt-0.5">
                Pre-configured for the{' '}
                <span className="font-medium text-gray-700">{ROLE_LABELS[role]}</span> role.
                Selected modules start with view-only access. Add actions on the Permissions tab.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge
              variant="outline"
              className="text-[10px] px-1.5 py-0 h-5 bg-purple-50 text-purple-700 border-purple-200"
            >
              {enabledCount} / {PERMISSIONED_MODULES.length}
            </Badge>
            {open ? (
              <ChevronUp className="h-4 w-4 text-gray-400" />
            ) : (
              <ChevronDown className="h-4 w-4 text-gray-400" />
            )}
          </div>
        </button>

        {open && (
          <div className="space-y-4 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-xs h-7"
                onClick={() => onChange([...PERMISSIONED_MODULES])}
                disabled={disabled}
              >
                Grant All
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-xs h-7"
                onClick={() => onChange([])}
                disabled={disabled}
              >
                Revoke All
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-xs h-7 text-purple-700 border-purple-200 hover:bg-purple-50"
                onClick={() => onChange(ROLE_MODULE_PRESETS[role] || [])}
                disabled={disabled}
              >
                Reset to Role Default
              </Button>
            </div>

            {moduleGroups.map((group) => {
              const modules = group.modules.filter((module) =>
                PERMISSIONED_MODULES.includes(module),
              );
              if (modules.length === 0) return null;
              return (
                <div key={group.label} className="space-y-1.5">
                  <h4 className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                    {group.label}
                  </h4>
                  <div className="space-y-1">
                    {modules.map((module) => {
                      const { icon: Icon, label } = moduleConfig[module];
                      const isEnabled = selected.includes(module);
                      return (
                        <div
                          key={module}
                          className={cn(
                            'flex items-center justify-between px-3 py-2 rounded-lg border transition-colors',
                            isEnabled
                              ? 'bg-purple-50/50 border-purple-200'
                              : 'bg-gray-50/30 border-gray-100',
                          )}
                        >
                          <div className="flex items-center gap-2.5">
                            <Icon
                              className={cn(
                                'h-4 w-4 shrink-0',
                                isEnabled ? 'text-purple-600' : 'text-gray-400',
                              )}
                            />
                            <Label
                              htmlFor={`invite-perm-${module}`}
                              className={cn(
                                'text-sm cursor-pointer',
                                isEnabled ? 'text-gray-900 font-medium' : 'text-gray-500',
                              )}
                            >
                              {label}
                            </Label>
                          </div>
                          <Switch
                            id={`invite-perm-${module}`}
                            checked={isEnabled}
                            onCheckedChange={() => toggle(module)}
                            disabled={disabled}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            <div className="flex items-start gap-2 px-3 py-2.5 bg-blue-50 border border-blue-200 rounded-lg">
              <Info className="h-3.5 w-3.5 text-blue-600 mt-0.5 shrink-0" />
              <p className="text-[11px] text-blue-800">
                This sets initial module visibility. Granular capabilities (create, edit, delete,
                etc.) can be configured after the user is created via the Permissions tab.
              </p>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
